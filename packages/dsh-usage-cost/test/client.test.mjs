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
    useRef(value) {
      return { current: value };
    },
  };
  const localStorage = new Map();
  const window = {
    __ModuleLoader__: {
      load(value) {
        row = value;
      },
    },
    localStorage: {
      getItem: (key) => (localStorage.has(key) ? localStorage.get(key) : null),
      setItem: (key, value) => localStorage.set(key, value),
      removeItem: (key) => localStorage.delete(key),
    },
    setInterval: () => 1,
    clearInterval: () => {},
  };
  const hosts = [];
  const document = {
    querySelector: () => null,
    querySelectorAll: () => hosts,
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
  const loaded = row.factory((specifier) => {
    if (specifier === 'react') return React;
    throw new Error(`unexpected require: ${specifier}`);
  });
  return { module: loaded, hosts };
}

const { module, hosts } = loadBundle();

// Wallet totals: usable recharge + bonus, one currency only.
assert.deepEqual(JSON.parse(JSON.stringify(module.walletTotal({
  status: 'ready',
  value: [{ currency: 'CNY', balance: '10.00' }],
  bonusWallets: [{ currency: 'CNY', balance: '2.50' }],
}))), { amount: 12.5, currency: 'CNY' });
assert.deepEqual(JSON.parse(JSON.stringify(module.walletTotal({
  status: 'ready',
  value: [{ currency: 'USD', balance: '1.00' }],
  bonusWallets: [],
}))), { amount: 1, currency: 'USD' });
assert.equal(module.walletTotal({ status: 'ready', value: [], bonusWallets: [] }), null);
assert.equal(module.walletTotal({ status: 'failed' }), null);
assert.deepEqual(JSON.parse(JSON.stringify(module.walletTotal({
  status: 'ready',
  value: [{ currency: 'CNY', balance: '1.00' }, { currency: 'USD', balance: '1.00' }],
  bonusWallets: [],
}))), { amount: 1, currency: 'CNY' });
assert.equal(module.walletTotal({
  status: 'ready',
  value: [{ currency: 'USD', balance: '1.00' }, { currency: 'EUR', balance: '1.00' }],
  bonusWallets: [],
}), null);
assert.equal(module.walletTotal({
  status: 'ready',
  value: [{ currency: 'CNY', balance: 'not-a-number' }],
  bonusWallets: [],
}), null);

// Formatting: positive spend uses ≈, a balance increase uses +.
assert.equal(module.formatCost(0), '¥0');
assert.equal(module.formatCost(0.000123), '¥0.000123');
assert.equal(module.formatCost(0.0123), '¥0.0123');
assert.equal(module.formatCost(12.344), '¥12.34');
assert.equal(module.costText(0.0123), '≈¥0.0123');
assert.equal(module.costText(-12.3), '+¥12.30');

// Latest completed turn from turn tails, not the current running turn.
{
  const host = {
    querySelectorAll: () => [
      { getAttribute: (name) => (name === 'data-turn-tail' ? '2' : null) },
      { getAttribute: (name) => (name === 'data-turn-tail' ? '7' : null) },
      { getAttribute: (name) => (name === 'data-turn-tail' ? 'bad' : null) },
    ],
  };
  assert.equal(module.latestCompletedTurn(host), 7);
  assert.equal(module.latestCompletedTurn(null), undefined);
}

// Per-turn stored cost renders in the turn tail.
{
  const state = module.stateFor('test-session');
  assert.equal(Object.keys(state.costs).length, 0);
  state.costs['3'] = { cost: 0.02, before: 10, after: 9.98 };
}

// The action-row node finds its completed turn from the turn-tail ancestor.
{
  const node = {
    closest: (selector) => (selector === '[data-turn-tail]'
      ? { getAttribute: (name) => (name === 'data-turn-tail' ? '12' : null) }
      : null),
  };
  assert.equal(module.turnFromTail(node), 12);
  assert.equal(module.turnFromTail({ closest: () => null }), undefined);
}

// Registration: hidden watcher in the dock, visible cost in the action row.
{
  const registrations = [];
  const injections = [];
  const ctx = {
    effect(fn) {
      fn();
    },
    locale: {
      register() {},
      getSnapshot: () => ({ active: 'zh' }),
      bind: () => (key) => key,
    },
    remote: {
      account: {
        getState: async () => ({ ok: true, value: { status: 'credential-stored' } }),
        getBalance: async () => ({ ok: true, value: { status: 'ready', value: [], bonusWallets: [] } }),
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
  assert.deepEqual([...injections], ['conversation.composer.dock', 'conversation.chat.turnTail']);
  assert.equal(registrations.length, 2);
  assert.equal(registrations[0].options.id, 'usage-cost-watcher');
  assert.equal(registrations[0].options.order, 2);
  assert.equal(registrations[0].options.locale, 'usageCost');
  assert.equal(registrations[1].options.name, 'conversation.chat.turnTail');
  assert.equal(registrations[1].options.id, 'usage-cost');
  assert.equal(registrations[1].options.order, 20);
  assert.deepEqual([...module.inject], ['slots', 'locale', 'remote', 'remote.account']);
}

// A stored turn cost renders above the action row.
{
  const registrations = [];
  module.apply({
    effect(fn) { fn(); },
    locale: { register() {}, getSnapshot: () => ({ active: 'zh' }) },
    remote: { account: { getState: async () => ({ ok: false }) } },
    slots: {
      inject(_name, register) { register(); },
      register(options, component) { registrations.push({ options, component }); },
    },
  });
  const component = registrations[1].component;
  module.stateFor('test-session').costs['3'] = { cost: 0.02, before: 10, after: 9.98 };
  const rendered = component({ turn: { turn: 3 }, sessionId: 'test-session', t: (key) => key });
  assert.equal(rendered.props.className, 'dshTurnCost');
  assert.equal(rendered.children[1].children[0], '≈¥0.02');
  assert.equal(rendered.props.title, 'estimate · before ¥10.00 → after ¥9.98\ndetail');
}

console.log('usage-cost bundle checks passed');
