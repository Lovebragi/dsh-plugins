// Offline harness for the hand-written browser bundle.
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function loadBundle() {
  let row;
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children };
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}];
    },
    useEffect() {},
  };
  const window = {
    __ModuleLoader__: {
      load(value) {
        row = value;
      },
    },
    setInterval: () => 1,
    clearInterval: () => {},
  };
  const document = {
    querySelector: () => null,
    createElement: () => ({ dataset: {}, textContent: '', style: {} }),
    head: { appendChild: () => {} },
  };
  const context = createContext({
    window,
    document,
    console,
    Date,
    Intl,
    Math,
    Number,
    Object,
    String,
    Array,
    Infinity,
    setTimeout,
    clearTimeout,
  });
  runInContext(source, context, { filename: 'lib/client.js' });
  assert.equal(row.id, 'dsh-usage-cost', 'bundle registers the package id');
  return row.factory((specifier) => {
    if (specifier === 'react') return React;
    throw new Error(`unexpected require: ${specifier}`);
  });
}

const module = loadBundle();

// Model families from current and legacy model ids.
assert.equal(module.familyFor('deepseek-flash'), 'flash');
assert.equal(module.familyFor('DeepSeek-V4.1-Flash'), 'flash');
assert.equal(module.familyFor('deepseek-v4-pro'), 'pro');
assert.equal(module.familyFor('deepseek-chat'), 'flash');
assert.equal(module.familyFor('deepseek-reasoner'), 'flash');
assert.equal(module.familyFor('unknown-model'), undefined);

// Official CNY rates: Flash off-peak 1 / 0.02 / 4, peak 2 / 0.04 / 8.
const million = { uncachedInputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 0, outputTokens: 1_000_000 };
assert.equal(module.costFor(million, 'flash', false), 5.02);
assert.equal(module.costFor(million, 'flash', true), 10.04);
assert.equal(module.costFor({ ...million, cacheWriteTokens: 1_000_000, cacheReadTokens: 0 }, 'flash', false), 6);
assert.equal(module.costFor(million, 'pro', false), 18.15);
assert.equal(module.costFor(million, 'unknown', false), null);
assert.equal(module.costFor(undefined, 'flash', false), null);

// Formatting keeps small amounts legible and avoids fake precision.
assert.equal(module.formatCost(0), '¥0');
assert.equal(module.formatCost(0.000123), '¥0.000123');
assert.equal(module.formatCost(0.0123), '¥0.0123');
assert.equal(module.formatCost(12.344), '¥12.34');

// Beijing peak: Mon 10:00 is peak, Mon 13:00 off-peak, Saturday off-peak.
assert.equal(module.isPeakNow(new Date('2026-11-30T02:00:00Z')), true);
assert.equal(module.isPeakNow(new Date('2026-11-30T05:00:00Z')), false);
assert.equal(module.isPeakNow(new Date('2026-11-28T02:00:00Z')), false);

// Billing total is all prompt buckets plus output.
assert.equal(module.billedTokens(million), 3_000_000);
assert.equal(module.billedTokens({ uncachedInputTokens: 1, cacheReadTokens: 2, cacheWriteTokens: 3, outputTokens: 4 }), 10);
assert.equal(module.billedTokens(undefined), 0);

// Registration: one composer-dock pill after the host's usage pill.
{
  const registrations = [];
  const injections = [];
  const ctx = {
    effect(fn) {
      fn();
    },
    locale: {
      register() {},
      bind() {
        return (key) => key;
      },
    },
    slots: {
      inject(name, register) {
        injections.push(name);
        register();
      },
      register(options, component) {
        registrations.push({ options, component });
      },
    },
  };
  module.apply(ctx);
  assert.deepEqual([...injections], ['conversation.composer.dock']);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].options.name, 'conversation.composer.dock');
  assert.equal(registrations[0].options.id, 'usage-cost');
  assert.equal(registrations[0].options.order, 2);
  assert.equal(registrations[0].options.locale, 'usageCost');
  assert.deepEqual([...module.inject], ['slots', 'locale']);
}

// Render with a fake projection seat: Flash, off-peak values.
{
  const registrations = [];
  module.apply({
    effect(fn) { fn(); },
    locale: { register() {} },
    slots: {
      inject(_name, register) { register(); },
      register(options, component) { registrations.push({ options, component }); },
    },
  });
  const component = registrations[0].component;
  const usage = { uncachedInputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1_000_000 };
  const rendered = component({
    useProjection: (key) => (key === 'tokenUsage' ? usage : { lastUsed: { model: 'deepseek-flash' }, next: null }),
    t: (key) => key,
  });
  assert.equal(rendered.props.className, 'dshUsageCost');
  assert.equal(rendered.children[1].children[0], '≈¥5.00');
}

console.log('usage-cost bundle checks passed');
