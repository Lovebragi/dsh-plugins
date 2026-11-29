window.__ModuleLoader__.load({
	id: "dsh-usage-cost",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");

		//#region dsh-usage-cost/UsageCost.module.css
		const css = `\
.dshUsageCost{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;max-width:100%;padding:1px 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);font-variant-numeric:tabular-nums;line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));white-space:nowrap}\
.dshUsageCostLabel{color:var(--dsw-alias-label-tertiary)}\
.dshUsageCostValue{color:var(--dsw-alias-label-secondary);font-weight:500}\
@media (max-width:700px){.dshUsageCostLabel{display:none}}\
`;
		const tagId = "dsh-usage-cost/UsageCost.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-usage-cost";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		//#endregion

		//#region dsh-usage-cost/pricing.js
		/**
		 * Official CNY prices per 1M tokens, from DeepSeek's published table.
		 * Each entry is [off-peak, peak]. Peak is Beijing time Monday-Friday
		 * 09:00-12:00 and 14:00-18:00, excluding Chinese public holidays.
		 */
		const RATES = {
			flash: {
				cacheHit: [0.02, 0.04],
				input: [1, 2],
				output: [4, 8]
			},
			pro: {
				cacheHit: [0.15, 0.30],
				input: [4.5, 9],
				output: [13.5, 27]
			}
		};

		const PEAK_FORMAT = new Intl.DateTimeFormat("en-US", {
			timeZone: "Asia/Shanghai",
			weekday: "short",
			hour: "2-digit",
			hourCycle: "h23"
		});

		/** Whether the current Beijing wall clock falls in DeepSeek's peak window. */
		function isPeakNow(date = new Date()) {
			try {
				const parts = Object.fromEntries(PEAK_FORMAT.formatToParts(date).map((part) => [part.type, part.value]));
				const day = parts.weekday;
				const hour = Number(parts.hour);
				if (!["Mon", "Tue", "Wed", "Thu", "Fri"].includes(day)) return false;
				return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18);
			} catch {
				const day = date.getDay();
				const hour = date.getHours();
				return day >= 1 && day <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
			}
		}

		/** Map one routed model id to a published price family. */
		function familyFor(model) {
			const id = String(model ?? "").toLowerCase();
			if (id.includes("pro")) return "pro";
			if (id.includes("flash")) return "flash";
			// Legacy DeepSeek names are served by Flash in the current catalog.
			if (id === "deepseek-chat" || id === "deepseek-reasoner") return "flash";
			return undefined;
		}

		/** Estimated CNY cost of the token-usage buckets under one price family. */
		function costFor(usage, family, peak) {
			const rates = RATES[family];
			if (rates === undefined || usage === undefined || usage === null) return null;
			const tier = peak ? 1 : 0;
			const input = (Number(usage.uncachedInputTokens) || 0) + (Number(usage.cacheWriteTokens) || 0);
			const cacheRead = Number(usage.cacheReadTokens) || 0;
			const output = Number(usage.outputTokens) || 0;
			return (
				input * rates.input[tier]
				+ cacheRead * rates.cacheHit[tier]
				+ output * rates.output[tier]
			) / 1_000_000;
		}

		/** Small, readable CNY amount without pretending to bill-level precision. */
		function formatCost(value) {
			if (!Number.isFinite(value) || value <= 0) return "¥0";
			if (value < 0.01) return `¥${value.toFixed(6)}`;
			if (value < 1) return `¥${value.toFixed(4)}`;
			return `¥${value.toFixed(2)}`;
		}

		/** Session-cumulative billed input is the three prompt-side buckets. */
		function billedTokens(usage) {
			if (usage === undefined) return 0;
			return (Number(usage.uncachedInputTokens) || 0)
				+ (Number(usage.cacheReadTokens) || 0)
				+ (Number(usage.cacheWriteTokens) || 0)
				+ (Number(usage.outputTokens) || 0);
		}
		//#endregion

		//#region dsh-usage-cost/locales.js
		const NS = "usageCost";
		const en = {
			label: "Cost",
			estimate: "Estimated cost",
			model: "Model",
			peak: "Peak",
			offPeak: "Off-peak",
			unknown: "No price configured for {model}",
			detail: "Estimated from this Session's token usage at {model} {tier} rates; actual billing may differ."
		};
		const zh = {
			label: "费用",
			estimate: "估算费用",
			model: "模型",
			peak: "高峰",
			offPeak: "空闲",
			unknown: "未配置 {model} 的价格",
			detail: "按本会话 token 用量与 {model} {tier}价估算，实际以账单为准。"
		};
		//#endregion

		//#region dsh-usage-cost/UsageCost.js
		/**
		 * A compact cost reading seated beside the host's UsagePill. The session
		 * token projection is cumulative, so the value is an estimate for the
		 * whole Session under the currently selected model and time-of-day tier.
		 */
		function UsageCost({ useProjection, t }) {
			const usage = useProjection("tokenUsage");
			const selection = useProjection("modelSelection");
			const [peak, setPeak] = react.useState(() => isPeakNow());
			react.useEffect(() => {
				const timer = window.setInterval(() => setPeak(isPeakNow()), 60_000);
				return () => window.clearInterval(timer);
			}, []);

			if (usage === undefined || billedTokens(usage) === 0) return null;
			const model = String(selection?.lastUsed?.model ?? selection?.next?.model ?? "");
			const family = familyFor(model);
			const value = costFor(usage, family, peak);
			const tier = t(peak ? "peak" : "offPeak");
			const title = family === undefined
				? t("unknown", { model: model || "unknown" })
				: `${t("estimate")} · ${model} · ${tier}\n${t("detail", { model, tier })}`;
			return react.createElement("span", {
				className: "dshUsageCost",
				"data-dsh-usage-cost": "",
				title
			}, react.createElement("span", { className: "dshUsageCostLabel" }, t("label")),
				react.createElement("span", { className: "dshUsageCostValue" }, value === null ? "--" : `≈${formatCost(value)}`));
		}
		//#endregion

		//#region dsh-usage-cost/index.js
		/** Services required by the cost pill. */
		const inject = ["slots", "locale"];

		/**
		 * Register the cost pill after the host's usage pill.
		 * @param ctx - client plugin context.
		 */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { en, zh }), "usage-cost: dictionaries");
			ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
				name: "conversation.composer.dock",
				id: "usage-cost",
				order: 2,
				locale: NS
			}, UsageCost));
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		exports.familyFor = familyFor;
		exports.costFor = costFor;
		exports.formatCost = formatCost;
		exports.isPeakNow = isPeakNow;
		exports.billedTokens = billedTokens;
		return module.exports;
	}
});
