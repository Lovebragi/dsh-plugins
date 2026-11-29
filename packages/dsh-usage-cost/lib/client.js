window.__ModuleLoader__.load({
	id: "dsh-usage-cost",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");

		//#region dsh-usage-cost/TurnCost.module.css
		const css = `\
.dshTurnCost{display:inline-flex;align-items:center;gap:4px;align-self:flex-start;margin:0 0 -10px 6px;box-sizing:border-box;max-width:100%;padding:1px 7px;border-radius:var(--dsw-radius-sm);background:rgba(230,178,58,0.10);color:var(--dsw-alias-label-tertiary);font:inherit;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);font-variant-numeric:tabular-nums;line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));white-space:nowrap}\
.dshTurnCostLabel{color:var(--dsw-alias-label-tertiary)}\
.dshTurnCostValue{color:#e6b23a;font-weight:600}\
@media (max-width:700px){.dshTurnCostLabel{display:none}}\
`;
		const tagId = "dsh-usage-cost/TurnCost.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-usage-cost";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		//#endregion

		//#region dsh-usage-cost/balance.js
		/** Find the current session's conversation host. */
		function findHost(sessionId) {
			let best = null;
			let bestArea = -1;
			for (const element of document.querySelectorAll("[data-conversation-session]")) {
				if (sessionId !== undefined && element.getAttribute("data-conversation-session") !== sessionId) continue;
				const rect = element.getBoundingClientRect();
				const area = rect.width * rect.height;
				if (area > bestArea) {
					best = element;
					bestArea = area;
				}
			}
			return best;
		}

		/** Latest finished turn rendered in one conversation, from its turn tails. */
		function latestCompletedTurn(host) {
			if (host === null) return undefined;
			let latest;
			for (const tail of host.querySelectorAll("[data-turn-tail]")) {
				const turn = Number(tail.getAttribute("data-turn-tail"));
				if (Number.isSafeInteger(turn) && turn > 0 && (latest === undefined || turn > latest)) latest = turn;
			}
			return latest;
		}

		/** Total CNY wallet balance, including bonus wallets, from an account result. */
		function walletTotal(balance) {
			if (balance === undefined || balance === null || balance.status !== "ready") return null;
			const wallets = [...(Array.isArray(balance.value) ? balance.value : []), ...(Array.isArray(balance.bonusWallets) ? balance.bonusWallets : [])];
			if (wallets.length === 0) return null;
			const cny = wallets.filter((wallet) => wallet.currency === "CNY");
			const chosen = cny.length > 0 ? cny : wallets;
			const currency = chosen[0]?.currency ?? "CNY";
			if (chosen.some((wallet) => wallet.currency !== currency)) return null;
			let total = 0;
			for (const wallet of chosen) {
				const amount = Number(wallet.balance);
				if (!Number.isFinite(amount)) return null;
				total += amount;
			}
			return { amount: total, currency };
		}

		/** Read the signed-in account's total balance through the Host Remote. */
		async function readBalance(remote, locale) {
			if (remote === undefined || remote.account === undefined) return null;
			try {
				const account = await remote.account.getState();
				if (!account.ok || account.value === null || account.value.status !== "credential-stored") return null;
				const version = globalThis.__DSH_BOOT__?.release?.version;
				const result = await remote.account.getBalance({
					version: typeof version === "string" && version !== "" ? version : "0.0.0",
					locale: locale.getSnapshot().active,
					timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60
				});
				if (!result.ok) return null;
				return walletTotal(result.value);
			} catch {
				return null;
			}
		}
		//#endregion

		//#region dsh-usage-cost/store.js
		const STORE_PREFIX = "dsh-usage-cost:v1:turn:";
		const listeners = new Set();
		const states = new Map();

		function storeKey(sessionId) {
			return STORE_PREFIX + String(sessionId ?? "unknown");
		}

		function emptyState() {
			return { balance: null, currency: "CNY", lastTurn: 0, costs: {}, updatedAt: 0 };
		}

		function normalizeCost(value) {
			if (typeof value === "number" && Number.isFinite(value)) return { cost: value, before: null, after: null };
			if (value !== null && typeof value === "object" && Number.isFinite(value.cost)) {
				return {
					cost: value.cost,
					before: Number.isFinite(value.before) ? value.before : null,
					after: Number.isFinite(value.after) ? value.after : null
				};
			}
			return null;
		}

		function normalizeState(value) {
			const state = emptyState();
			if (value === null || typeof value !== "object") return state;
			if (Number.isFinite(value.balance)) state.balance = value.balance;
			if (typeof value.currency === "string") state.currency = value.currency;
			if (Number.isSafeInteger(value.lastTurn) && value.lastTurn > 0) state.lastTurn = value.lastTurn;
			if (Number.isFinite(value.updatedAt)) state.updatedAt = value.updatedAt;
			if (value.costs !== null && typeof value.costs === "object") {
				for (const [turn, cost] of Object.entries(value.costs)) {
					const normalized = normalizeCost(cost);
					if (normalized !== null && /^[1-9][0-9]*$/.test(turn)) state.costs[turn] = normalized;
				}
			}
			return state;
		}

		function stateFor(sessionId) {
			if (states.has(sessionId)) return states.get(sessionId);
			let state = emptyState();
			try {
				const raw = window.localStorage.getItem(storeKey(sessionId));
				if (raw !== null) state = normalizeState(JSON.parse(raw));
			} catch {
				state = emptyState();
			}
			states.set(sessionId, state);
			return state;
		}

		function notify(sessionId) {
			for (const listener of listeners) {
				try {
					listener(sessionId);
				} catch {
					/* a consumer failure must not break the balance watcher */
				}
			}
		}

		function updateState(sessionId, patch) {
			const current = stateFor(sessionId);
			const next = { ...current, ...patch, updatedAt: Date.now() };
			states.set(sessionId, next);
			try {
				window.localStorage.setItem(storeKey(sessionId), JSON.stringify(next));
			} catch {
				/* private mode / quota: keep the in-memory state */
			}
			notify(sessionId);
			return next;
		}

		function subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		}
		//#endregion

		//#region dsh-usage-cost/format.js
		/** Small, readable CNY amount; the caller supplies the sign. */
		function formatCost(value) {
			const amount = Math.abs(value);
			if (!Number.isFinite(amount) || amount === 0) return "¥0";
			const trim = (text) => text.replace(/0+$/u, "").replace(/\.$/u, "");
			if (amount < 0.01) return `¥${trim(amount.toFixed(6))}`;
			if (amount < 1) return `¥${trim(amount.toFixed(4))}`;
			return `¥${amount.toFixed(2)}`;
		}

		function costText(cost) {
			if (cost >= 0) return `≈${formatCost(cost)}`;
			return `+${formatCost(cost)}`;
		}
		//#endregion

		//#region dsh-usage-cost/locales.js
		const NS = "usageCost";
		const en = {
			label: "Turn cost",
			estimate: "Balance change for this turn",
			before: "Before",
			after: "After",
			up: "Balance increased (top-up or bonus)",
			noBaseline: "Waiting for a balance baseline",
			detail: "This turn's account balance change; other concurrent sessions or account activity are included."
		};
		const zh = {
			label: "本轮费用",
			estimate: "本轮余额变化",
			before: "本轮前",
			after: "本轮后",
			up: "余额增加（充值或赠送）",
			noBaseline: "等待余额基线",
			detail: "本轮账户余额变化；同时进行的其他会话或账户活动也会计入。"
		};
		//#endregion

		//#region dsh-usage-cost/TurnCostWatcher.js
		/**
		 * Headless session watcher: capture a balance baseline at mount, then query
		 * once for each newly finished turn and store the balance difference.
		 * The turn tail only renders the stored result, so historical turns never
		 * trigger a Platform balance request.
		 */
		function TurnCostWatcher({ sessionId, remote, locale }) {
			const rootRef = react.useRef(null);
			react.useEffect(() => {
				let disposed = false;
				let busy = false;
				let timer = 0;
				let pending = null;
				const hostNow = () => {
					const mount = rootRef.current;
					const closest = mount !== null && typeof mount.closest === "function" ? mount.closest("[data-conversation-session]") : null;
					return closest ?? findHost(sessionId);
				};

				const initialize = async () => {
					if (busy || disposed) return;
					busy = true;
					const current = await readBalance(remote, locale);
					busy = false;
					if (disposed) return;
					pending = null;
					const state = stateFor(sessionId);
					const latest = latestCompletedTurn(hostNow());
					updateState(sessionId, {
						balance: current?.amount ?? state.balance,
						currency: current?.currency ?? state.currency,
						// Opening a session must not charge the already-finished turn.
						lastTurn: latest ?? state.lastTurn
					});
				};

				const tick = async () => {
					if (busy || disposed) return;
					const host = hostNow();
					const latest = latestCompletedTurn(host);
					if (latest === undefined) return;
					const state = stateFor(sessionId);
					if (pending === null && latest > state.lastTurn) {
						if (state.balance === null) {
							// No baseline yet: establish one instead of inventing a cost.
							await initialize();
							return;
						}
						pending = { turn: latest, before: state.balance, attempts: 0, retryAt: 0 };
					}
					if (pending === null) return;
					if (latest > pending.turn) pending.turn = latest;
					if (Date.now() < pending.retryAt) return;
					busy = true;
					const current = await readBalance(remote, locale);
					busy = false;
					if (disposed) return;
					if (current === null) {
						pending.attempts += 1;
						pending.retryAt = Date.now() + 2_000 * pending.attempts;
						if (pending.attempts > 6) pending = null;
						return;
					}
					const after = stateFor(sessionId);
					const cost = pending.before - current.amount;
					if (Math.abs(cost) < 1e-9 && pending.attempts < 6) {
						// Platform billing can lag turn end by a few seconds.
						pending.attempts += 1;
						pending.retryAt = Date.now() + 2_000 * pending.attempts;
						return;
					}
					updateState(sessionId, {
						balance: current.amount,
						currency: current.currency,
						lastTurn: pending.turn,
						costs: {
							...after.costs,
							[String(pending.turn)]: { cost, before: pending.before, after: current.amount }
						}
					});
					pending = null;
				};

				void initialize();
				timer = window.setInterval(() => { void tick(); }, 600);
				return () => {
					disposed = true;
					window.clearInterval(timer);
				};
			}, [sessionId, remote, locale]);

			return react.createElement("span", { ref: rootRef, hidden: true, "data-dsh-usage-cost": "watcher" });
		}
		//#endregion

		//#region dsh-usage-cost/TurnCost.js
		/** Read the completed turn number from the turn-tail ancestor of an action. */
		function turnFromTail(node) {
			const tail = node !== null && typeof node.closest === "function" ? node.closest("[data-turn-tail]") : null;
			const turn = Number(tail?.getAttribute("data-turn-tail"));
			return Number.isSafeInteger(turn) && turn > 0 ? turn : undefined;
		}

		/**
		 * One completed turn's balance difference, seated above the assistant
		 * action row. The turn tail is always visible, unlike the hover-revealed
		 * action icons, so the cost never depends on hovering the message.
		 */
		function TurnCost({ turn, sessionId, t }) {
			const [version, setVersion] = react.useState(0);
			react.useEffect(() => subscribe(() => setVersion((value) => value + 1)), []);
			void version;
			const rootRef = react.useRef(null);
			const [sid, setSid] = react.useState(sessionId);
			react.useEffect(() => {
				const root = rootRef.current;
				const host = root !== null && typeof root.closest === "function" ? root.closest("[data-conversation-session]") : null;
				const actual = host?.getAttribute("data-conversation-session");
				if (typeof actual === "string" && actual !== "") setSid(actual);
			}, []);
			const turnNumber = typeof turn === "object" && turn !== null ? Number(turn.turn) : Number(turn);
			const state = stateFor(sid);
			const entry = state.costs[String(turnNumber)];
			if (entry === undefined) {
				return react.createElement("span", { ref: rootRef, hidden: true, "data-dsh-usage-cost": "pending" });
			}
			const title = entry.before !== null && entry.after !== null
				? `${t("estimate")} · ${t("before")} ${formatCost(entry.before)} → ${t("after")} ${formatCost(entry.after)}\n${entry.cost < 0 ? `${t("up")}\n` : ""}${t("detail")}`
				: `${t("estimate")}\n${t("detail")}`;
			return react.createElement("span", {
				ref: rootRef,
				className: "dshTurnCost",
				"data-dsh-usage-cost": `turn-${turnNumber}`,
				title
			}, react.createElement("span", { className: "dshTurnCostLabel" }, t("label")),
				react.createElement("span", { className: "dshTurnCostValue" }, costText(entry.cost)));
		}
		//#endregion

		//#region dsh-usage-cost/index.js
		/** Services required by the per-turn balance reader. */
		const inject = ["slots", "locale", "remote", "remote.account"];

		/**
		 * Register a hidden balance watcher and the per-turn cost tail.
		 * @param ctx - client plugin context.
		 */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { en, zh }), "usage-cost: dictionaries");
			ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
				name: "conversation.composer.dock",
				id: "usage-cost-watcher",
				order: 2,
				locale: NS,
				inject: () => ({ remote: ctx.remote, locale: ctx.locale })
			}, TurnCostWatcher));
			ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
				name: "conversation.chat.turnTail",
				id: "usage-cost",
				order: 20,
				locale: NS
			}, TurnCost));
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		exports.walletTotal = walletTotal;
		exports.latestCompletedTurn = latestCompletedTurn;
		exports.turnFromTail = turnFromTail;
		exports.formatCost = formatCost;
		exports.costText = costText;
		exports.stateFor = stateFor;
		return module.exports;
	}
});
