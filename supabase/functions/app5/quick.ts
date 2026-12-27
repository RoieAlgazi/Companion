// Quick entry: the closed list of what may be done from outside the app, and the rules around it.
// It adds an expense, money that came in (only the shortcut, never Claude), an event or a task, marks a task as done, reads, and takes back the last thing it did. It can not delete, edit or change anything else.
// Nothing here knows who is asking: siri.ts and ../claude use it. Every caller has its own `source`,
// so the hourly limit, the repeated request and the undo of one never touch another.
// The results are data and not sentences. Something is `added` only after it was read back from the database.
// deno-lint-ignore-file no-explicit-any
import { sb } from "./config.ts";
import type { Recur, Task, Tasks } from "./tasks.ts";
import { KINDS } from "./money.js";
import { clip } from "./tools.ts";

type Helpers = {
	r2: (n: number) => number;
	plain: (v: any) => string;
	local: (ms: number) => { date: string; hhmm: string };
	toMs: (v: any) => number; // local time as the tools get it -> ms
	money: (S: any, today: string) => { kind: string; amount: number };
	state: () => Promise<any>; // throws when it cannot be read
	open: (state: any, now: number) => any; // a copy with this month open. Never saved
	charge: () => Promise<any>; // recurring expenses that are due
	tool: (name: string, args: any, id?: string) => Promise<any>; // the same tools as the chat
	takeBack: (id: string) => Promise<any>; // removes one expense, or money that came in, by its id
	tasks: Tasks;
};
type Kind = "expense" | "money" | "event" | "task" | "tick"; // tick: an open task that was marked as done
export type Action = { type: Kind; id: string; ok?: boolean };
export type Write = { type: Kind; args: any }; // the args of a tick are the id and the title of the task
export type Added = { type: "expense"; name: string; amount: number; account?: string; note?: string } | { type: "money"; name: string; amount: number; account: string; date: string } | { type: "event"; title: string; start_at: string; recur: any }
	| { type: "task"; title: string; due: string | null; remind_at: string | null; recur: Recur | null } | { type: "tick"; title: string; next: string | null };
export type Result = {
	actions: Action[]; // to keep with the request, for the undo
	added: Added[];
	missing: string[]; // what was asked and is not there
	unsure: boolean; // nobody knows about the missing ones: they may still be on their way
	state: any; // the expenses after it, when there was an expense
	why?: string; // what the tool said when it refused
};
export type Undone = { undone: Added } | { refused: "nothing" | "already" | "kind" | "gone"; last?: Kind } | { failed: "still_there" | "unsure" };
export type Claim = { state: "limit" } | { state: "again"; id: string } | { state: "new"; id: string; ask: any };

// what may be read, by the names of the chat tools. Writing is only through `write`, and everything else is closed
export const READS = ["get_calendar_events", "find_free_slots", "get_budget_summary", "get_period_summary", "check_purchase", "list_tasks", "search"];
const FIND = ["event", "task", "expense"]; // from outside the app the chats are never searched
const TOOL = { expense: "add_expense", money: "manage_money_in", event: "create_calendar_event", task: "add_task" } as const;
const FIELDS = { expense: ["category", "amount", "account", "note"], money: ["action", "kind", "name", "amount", "date", "account"], event: ["title", "start_at", "end_at", "location", "icon", "color", "recurrence", "reminder_minutes"], task: ["title", "due", "remind_at", "icon", "repeat", "repeat_weekdays", "repeat_month_day"] };
const USER = "me", UNDO_MS = 30 * 60000;
export const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
export function within<T>(p: PromiseLike<T>, ms: number): Promise<T> {
	let id: ReturnType<typeof setTimeout>;
	return Promise.race([Promise.resolve(p), new Promise<never>((_, no) => { id = setTimeout(() => no(new Error("timeout")), Math.max(ms, 1)); })]).finally(() => clearTimeout(id));
}

export function quick(h: Helpers, source: string) {
	const mine = () => sb.from("quick_requests").select("id,at,done_at,actions,undone_at").eq("user_id", USER).eq("source", source);
	const charge = () => within(h.charge(), 3000).catch((e) => console.error("quick charge", (e as Error).message)); // the answer does not wait for it forever

	// ---------- a request ----------
	// The limit and the repeated request, in one step in the database. `said` is what makes two requests the same; null is a request that does nothing
	async function begin(said: string | null, limit: number): Promise<Claim> {
		const { data, error } = await within(sb.rpc("quick_begin", { p_source: source, p_said: said, p_limit: limit }), 6000);
		fail(error);
		return data;
	}
	async function finish(id: string, reply: string, ask: any, actions?: Action[]) {
		fail((await within(sb.from("quick_requests").update({ status: "done", reply, ask: ask ?? null, done_at: new Date().toISOString(), ...(actions ? { actions } : {}) }).eq("id", id), 4000)).error);
	}
	async function request(id: string): Promise<{ reply: string | null; actions: Action[] }> {
		const { data, error } = await sb.from("quick_requests").select("reply,actions").eq("id", id).maybeSingle();
		fail(error);
		return data ?? { reply: null, actions: [] };
	}

	// ---------- reading ----------
	async function read(name: string, args: any): Promise<any> {
		if (name === "search") {
			const all = !Array.isArray(args?.kinds) || !args.kinds.length, kinds = all ? FIND : FIND.filter((k) => args.kinds.includes(k));
			return kinds.length ? await h.tool(name, { ...args, kinds }) : { error: "בשיחות אפשר לחפש רק בתוך האפליקציה" };
		}
		return READS.includes(name) ? await h.tool(name, args) : { error: "הפעולה הזאת לא זמינה מכאן" };
	}
	const today = (state: any) => h.money(h.open(state, Date.now()), h.local(Date.now()).date);

	// ---------- writing ----------
	// the rules that do not depend on who is asking. Returns an error text, or nothing
	function bad(w: Write, cats: string[], now = Date.now()): string | undefined {
		if (w.type === "expense") {
			const n = Number(w.args.amount);
			if (!(h.r2(n) > 0) || n >= 1e7) return "הסכום לא תקין"; // a negative one would take money out of a category, and that is an edit
			if (!cats.some((c) => h.plain(c) === h.plain(w.args.category))) return "הקטגוריה לא קיימת"; // the exact name only: the tool itself also accepts a similar one
		} else if (w.type === "money") {
			const n = Number(w.args.amount);
			if (source !== "siri" || w.args.action !== "add") return "הפעולה הזאת לא זמינה מכאן";
			if (!(h.r2(n) > 0) || n >= 1e7) return "הסכום לא תקין";
		} else if (w.type === "task") {
			if (!clip(w.args.title, 120)) return "חסר שם למשימה";
			if (w.args.due && w.args.due < h.local(now).date || w.args.remind_at && !(h.toMs(w.args.remind_at) >= now - 60000)) return "הזמן כבר עבר";
		} else if (w.type === "tick") {
			if (!w.args.id) return "המשימה לא נמצאה";
		} else {
			const start = h.toMs(w.args.start_at);
			if (!clip(w.args.title, 120) || isNaN(start)) return "חסר שם או זמן";
			if (start < now - 60000 && h.local(start).date < h.local(now).date) return "הזמן כבר עבר";
		}
	}
	async function write(id: string, l: Write[]): Promise<Result> {
		const cats = l.some((w) => w.type === "expense") ? categories(await within(h.state(), 5000)) : [];
		for (const w of l) { const e = w.type in TOOL || w.type === "tick" ? bad(w, cats) : "הפעולה הזאת לא זמינה מכאן"; if (e) throw new Error(e); } // all or nothing
		const actions: Action[] = l.map((w) => ({ type: w.type, id: w.type === "tick" ? w.args.id : w.type !== "expense" && w.type !== "money" ? crypto.randomUUID() : "q" + crypto.randomUUID().replaceAll("-", "").slice(0, 16) }));
		// the ids are saved first, so it is always possible to know later what was written
		fail((await within(sb.from("quick_requests").update({ actions }).eq("id", id), 5000)).error);
		if (cats.length || l.some((w) => w.type === "money")) await charge();
		let unsure = false, why: string | undefined;
		for (let i = 0; i < l.length && !unsure; i++) {
			const { type, args: a } = l[i], args = type === "tick" ? {} : Object.fromEntries(FIELDS[type].filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
			try {
				const r = await within(type === "tick" ? h.tasks.done(actions[i].id) : h.tool(TOOL[type], args, actions[i].id), 6000) as any;
				if (r?.error) { why = r.error; console.error("quick write", l[i].type); }
			}
			catch { unsure = true; } // nobody knows if it arrived
		}
		const r = await outcome(actions, unsure, l.map((w) => clip(w.args.note || w.args.title || w.args.name || w.args.category, 40)));
		return why ? { ...r, why } : r;
	}
	const categories = (state: any): string[] => h.open(state, Date.now()).months[h.local(Date.now()).date.slice(0, 7)].cats.map((c: any) => c.name);
	const expense = (e: any): Added => ({ type: "expense", name: e.name, amount: +e.amount, ...(e.acc ? { account: e.acc } : {}), ...(e.note ? { note: e.note } : {}) });
	const money = (e: any): Added => ({ type: "money", name: e.name || KINDS[e.kind][0], amount: +e.amount, account: e.acc, date: e.date });
	const event = (e: any): Added => ({ type: "event", title: e.title, start_at: e.start_at, recur: e.recur });
	const task = (t: Task): Added => ({ type: "task", title: t.title, due: t.due, remind_at: t.remind_at, recur: t.recur });
	const tick = async (t: Task): Promise<Added> => ({ type: "tick", title: t.title, next: t.next_id ? (await h.tasks.get(t.next_id))?.due ?? null : null });
	const isTask = (a: Action) => a.type === "task" || a.type === "tick";
	// Reads back what is really there. `unsure`: something may still be on its way, so "not there" is not certain
	async function outcome(actions: Action[], unsure: boolean, names: string[] = []): Promise<Result> {
		const none: Result = { actions, added: [], missing: names, unsure: true, state: null };
		if (!actions.length) return { ...none, unsure: false };
		try {
			const ids = actions.filter((a) => a.type === "event").map((a) => a.id);
			const [state, evs, todo] = await within(Promise.all([
				actions.some((a) => a.type === "expense" || a.type === "money") ? h.state() : null,
				ids.length ? sb.from("events").select("id,title,start_at,recur").eq("user_id", USER).in("id", ids).then((r: any) => { fail(r.error); return r.data as any[]; }) : [] as any[],
				Promise.all(actions.map(async (a) => {
					const t = isTask(a) ? await h.tasks.get(a.id) : null;
					return !t ? undefined : a.type === "task" ? task(t) : t.done_at ? await tick(t) : undefined; // a tick is there only when the task is marked
				})),
			]), 5000);
			const log = Object.values(state?.months ?? {}).flatMap((m: any) => m.log ?? []) as any[], came = Object.values(state?.months ?? {}).flatMap((m: any) => m.in ?? []) as any[];
			const found = actions.map((a, i) => isTask(a) ? todo[i] : a.type === "expense" ? log.find((e) => e.id === a.id) : a.type === "money" ? came.find((e) => e.id === a.id) : evs.find((e: any) => e.id === a.id));
			return {
				actions: actions.map(({ type, id }, i) => found[i] ? { type, id, ok: true } : unsure ? { type, id } : { type, id, ok: false }),
				added: found.flatMap((x, i) => x ? [isTask(actions[i]) ? x : actions[i].type === "expense" ? expense(x) : actions[i].type === "money" ? money(x) : event(x)] : []),
				missing: names.filter((_, i) => !found[i]), unsure, state,
			};
		} catch (e) {
			console.error("quick check", (e as Error).message);
			return none;
		}
	}

	// ---------- undo: only the last thing that this source added, up to 30 minutes back, and only once ----------
	async function undo(id: string, kind?: any): Promise<Undone> {
		const { data, error } = await within(mine().neq("id", id).neq("actions", "[]").order("at", { ascending: false }).limit(20), 5000);
		fail(error);
		const real = (r: any) => r.actions.filter((x: Action) => x.ok !== false) as Action[];
		const row = (data ?? []).find((r: any) => real(r).length), a = row && real(row).at(-1);
		if (!row || !a || Date.now() - Date.parse(row.done_at ?? row.at) > UNDO_MS) return { refused: "nothing" };
		if (row.undone_at) return { refused: "already" };
		if ((kind === "expense" || kind === "event" || kind === "task" || kind === "money") && kind !== (a.type === "tick" ? "task" : a.type)) return { refused: "kind", last: a.type };
		const claim = await within(sb.from("quick_requests").update({ undone_at: new Date().toISOString() }).eq("id", row.id).is("undone_at", null).select("id"), 5000);
		fail(claim.error);
		if (!claim.data?.length) return { refused: "already" };
		try {
			if (a.type === "task") { // one that was marked as done meanwhile stays
				const r = await within(sb.from("tasks").delete().eq("id", a.id).eq("user_id", USER).is("done_at", null).select("*"), 6000);
				fail(r.error);
				return r.data?.length ? { undone: task(r.data[0] as Task) } : { refused: "gone" };
			}
			if (a.type === "tick") {
				const t = await within(h.tasks.get(a.id), 4000);
				if (!t?.done_at) return { refused: "gone" };
				const r = await within(h.tasks.reopen(a.id), 6000);
				if ("error" in r) throw new Error(r.error);
				return { undone: { type: "tick", title: r.task.title, next: null } };
			}
			if (a.type === "event") {
				const r = await within(sb.from("events").delete().eq("id", a.id).eq("user_id", USER).select("id,title,start_at,recur"), 6000);
				fail(r.error);
				return r.data?.length ? { undone: event(r.data[0]) } : { refused: "gone" };
			}
			const r = await within(h.takeBack(a.id), 6000);
			if (r.gone) return { refused: "gone" };
			if (r.error) throw new Error(r.error);
			return { undone: r.money ? money(r.money) : expense(r.entry) };
		} catch (e) { // is it still there?
			console.error("quick undo", (e as Error).message);
			if (!(await outcome([a], true)).added.length) return { failed: "unsure" };
			await sb.from("quick_requests").update({ undone_at: null }).eq("id", row.id); // it may be tried again
			return { failed: "still_there" };
		}
	}
	// when something was last added or undone from here, so an open app knows to load again
	async function changed(): Promise<string | null> {
		const { data, error } = await mine().neq("actions", "[]").order("at", { ascending: false }).limit(1);
		fail(error);
		return data?.[0]?.undone_at ?? data?.[0]?.done_at ?? null;
	}

	const last = async () => (await within(mine().neq("actions", "[]").order("at", { ascending: false }).limit(1), 5000)).data?.[0]?.id ?? "";

	return { tasks: h.tasks, last, begin, finish, request, read, charge, state: h.state, categories, today, write, outcome, undo, changed };
}
export type Quick = ReturnType<typeof quick>;
