// Search: events, tasks, expenses and chats. It only reads: nothing here writes, opens a new month or charges what is due.
// The words that were searched never go into a database query or a log. The rows are read, and the matching is done here.
// index.ts gives this file the Israel clock and the rule of the repeating events. A date range is by days in Israel, with its first and last day.
// deno-lint-ignore-file no-explicit-any
import { sb } from "./config.ts";
import { KINDS as MONEY_KINDS, listIn } from "./money.js";
import { wipedAt } from "./store.ts";
import type { Task, Tasks } from "./tasks.ts";
import { taskRows } from "./tasks.ts";
import { clip } from "./tools.ts";

type Helpers = {
	r2: (n: number) => number;
	local: (ms: number) => { date: string; hhmm: string };
	at: (date: string, hhmm: string) => number; // Israel wall time -> ms, also when the clock changes
	addDays: (date: string, n: number) => string;
	onDay: (row: any, first: string) => (date: string) => boolean; // does a repeating event happen on this day
	expand: (series: any[], fromMs: number, toMs: number) => any[]; // the times of repeating events, like the calendar gets them
	allDay: (e: any) => boolean;
	state: () => Promise<any>; // the expenses. Throws when they can not be read
	tasks: Tasks;
};
export type Kind = "event" | "task" | "expense" | "chat";
type Marks = [number, number][];
type Text = { t: string; m: Marks }; // a text and the places in it that matched
type Hit = { score: number; ms: number; item: any };
type Range = { from: string; to: string; lo: number; hi: number }; // hi is not included. An open side is "" and infinite

const USER = "me";
const KINDS: Kind[] = ["event", "task", "expense", "chat"];
const TIMES = 31; // of one repeating event in a range: a whole month of a daily one
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACC: Record<string, string> = { bank: "בנק", bit: "ביט", cash: "מזומן" };
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
const isDate = (v: any) => typeof v === "string" && /^[12]\d{3}-\d{2}-\d{2}$/.test(v) && new Date(v + "T12:00:00Z").toJSON()?.slice(0, 10) === v;
const weekday = (date: string) => new Date(date + "T12:00:00Z").getUTCDay();
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

// ---------- words ----------
// A word may hold quotes inside it (בית"ר), and a number may hold a dot, a comma or a colon (14.90, 1,250, 17:00)
const TOKEN = /\d+(?:[.,:\/]\d+)*|[\p{L}\p{M}][\p{L}\p{M}\p{N}]*(?:["'״׳“”„‟’‘`´]+[\p{L}\p{M}\p{N}]+)*['׳’]?/gu;
const FINAL: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
// no quotes, vowel points or capital letters, and a final letter is like the usual one: "חשבונ" is on the way to "חשבונות"
const fold = (s: string) => s.normalize("NFKD").replace(/[\p{M}"'״׳“”„‟’‘`´]/gu, "").toLowerCase().replace(/[ךםןףץ]/g, (c) => FINAL[c]);
const word = (s: string) => /^\d/.test(s) ? s.replace(/,(?=\d{3}(?!\d))/g, "") : fold(s);
// the word without the letters that join to its beginning: "לספר" -> "ספר", "ובספר" -> "בספר", "ספר"
function cut(w: string): { rest: string; by: string }[] {
	const out: { rest: string; by: string }[] = [];
	if (/^[והלבמשכ]/.test(w) && w.length > 3) out.push({ rest: w.slice(1), by: w[0] });
	if (/^(ו[הלבמשכ]|ש[הלבמ]|כש|מה)/.test(w) && w.length > 4) out.push({ rest: w.slice(2), by: w.slice(0, 2) });
	return out;
}
// how close two words are: 4 the same word, 3 the same without the joined letters, 2 and 1 the beginning of it, 0 not at all
export function level(q: string, t: string, begins: boolean): number {
	if (q === t) return 4;
	if (/^\d/.test(q)) return t.split(/[.,:\/]/).includes(q) ? 3 : 0;
	const a = cut(q), b = cut(t);
	if (b.some((x) => x.rest === q) || a.some((x) => x.rest === t)) return 3;
	// both were cut: "לספר" and "הספר". A root that only looks like it ("מלון" and "בלון") is not the same word
	if (a.some((x) => b.some((y) => x.rest === y.rest && (/[הלו]/.test(x.by) || /[הלו]/.test(y.by))))) return 3;
	if (!begins) return 0;
	if (q.length >= 2 && t.startsWith(q)) return 2;
	if (q.length >= 3 && b.some((x) => x.rest.startsWith(q))) return 1;
	return a.some((x) => x.rest.length >= 4 && t.startsWith(x.rest)) ? 1 : 0;
}
type Query = { words: string[]; begins: boolean; near: string[][] };
export function parse(q: any, begins = true): Query {
	const s = String(q ?? "").slice(0, 200).replace(/(\d)\s*(?:₪|ש["'״׳”]*ח(?!\p{L})|שקלים|שקל)/gu, "$1 ").replace(/₪/g, " ");
	const words = [...new Set([...s.matchAll(TOKEN)].map((m) => word(m[0])))].filter(Boolean).slice(0, 8);
	return { words, begins, near: words.map((w) => [w, ...cut(w).map((x) => x.rest)]) };
}
const tokens = (t: string) => [...t.matchAll(TOKEN)].map((m) => ({ w: word(m[0]), s: m.index!, e: m.index! + m[0].length }));

// ---------- matching ----------
type Field = { name: string; text: string; weight: number };
type Match = { score: number; marks: Record<string, Marks> };
// Every word has to be found, in any order and in any of the fields. `amount` also answers to a number
function match(q: Query, fields: Field[], amount?: number): Match | null {
	const best = q.words.map(() => 0), marks: Record<string, Marks> = {};
	for (const f of fields) {
		const l = f.text ? tokens(f.text) : [];
		for (const x of l) {
			let hit = false;
			q.words.forEach((w, i) => { const v = level(w, x.w, q.begins); if (v) { hit = true; best[i] = Math.max(best[i], v * 10 + f.weight); } });
			if (hit) (marks[f.name] ??= []).push([x.s, x.e]);
		}
		if (l.length && f.weight > 1 && l.length === q.words.length && l.every((x, i) => x.w === q.words[i])) best[0] += 15; // the whole name
	}
	if (amount !== undefined) q.words.forEach((w, i) => { const v = amountLevel(w, amount); if (v) { (marks.amount ??= []).push([0, 0]); best[i] = Math.max(best[i], v); } });
	return best.every((x) => x) ? { score: best.reduce((a, b) => a + b, 0), marks } : null;
}
// "150" is 150, and also 150.90, but not 1500
function amountLevel(w: string, amount: number): number {
	if (!/^\d+([.,]\d{1,2})?$/.test(w)) return 0;
	const n = +w.replace(",", "."), a = Math.abs(amount);
	return Math.abs(a - n) < .005 ? 45 : Number.isInteger(n) && !/[.,]/.test(w) && Math.trunc(a) === n ? 25 : 0;
}
const text = (t: any, m?: Marks): Text => ({ t: String(t ?? ""), m: m ?? [] });
// a long text: only the part around the first match
function piece(t: string, m: Marks | undefined, n = 150): Text {
	const s = t.replace(/\s/g, " "); // the same length, so the places stay
	if (s.length <= n) return { t: s, m: m ?? [] };
	const first = m?.[0]?.[0] ?? 0;
	let a = first > n * .5 ? s.indexOf(" ", first - 45) + 1 : 0;
	if (a > first || a < 0) a = first;
	let b = Math.min(s.length, a + n);
	if (b < s.length) { const x = s.lastIndexOf(" ", b); if (x > a + n * .6) b = x; }
	const end = m?.[0]?.[1] ?? 0;
	b = Math.max(b, Math.min(end, a + 2 * n));
	if (/[\udc00-\udfff]/.test(s[a] ?? "")) a++;
	if (/[\udc00-\udfff]/.test(s[b] ?? "")) b--;
	const pre = a ? "…" : "", d = pre.length - a;
	return { t: pre + s.slice(a, b) + (b < s.length ? "…" : ""), m: (m ?? []).filter(([x, y]) => x >= a && y <= b).map(([x, y]) => [x + d, y + d]) };
}

// ---------- the chats, kept in memory while nothing was added or deleted ----------
type Msg = { id: string; ms: number; role: string; text: string; flat: string };
let chats: { key: string; l: Msg[] } | null = null;
async function messages(alsoWiped?: any): Promise<Msg[]> {
	const [n, wiped] = await Promise.all([sb.from("chat_messages").select("id", { count: "exact", head: true }).eq("user_id", USER).neq("role", "wipe"), wipedAt()]);
	fail(n.error);
	const key = `${n.count}|${wiped}`;
	if (chats?.key !== key) {
		const l: Msg[] = [];
		for (let i = 0;; i += 1000) {
			const { data, error } = await sb.from("chat_messages").select("id,t,role,text").eq("user_id", USER).neq("role", "wipe").order("t").order("id").range(i, i + 999);
			fail(error);
			l.push(...(data ?? []).map((m) => ({ id: m.id, ms: Date.parse(m.t), role: m.role, text: m.text, flat: fold(m.text) })));
			if ((data ?? []).length < 1000) break;
		}
		chats = { key, l };
	}
	// a phone that deleted the history without internet sends its own mark
	const cut = Math.max(wiped ? Date.parse(wiped) : -Infinity, Date.parse(alsoWiped) || -Infinity);
	return chats!.l.filter((m) => m.ms > cut);
}

export function search(h: Helpers) {
	const today = (now: number) => h.local(now).date;
	const dateOf = (ms: number) => h.local(ms).date;
	function range(a: any): Range | { error: string } {
		const from = a.from || "", to = a.to || "";
		if (from && !isDate(from) || to && !isDate(to)) return { error: "התאריך לא תקין. צריך YYYY-MM-DD" };
		if (from && to && to < from) return { error: "תאריך הסיום מוקדם מתאריך ההתחלה" };
		return { from, to, lo: from ? h.at(from, "00:00") : -Infinity, hi: to ? h.at(h.addDays(to, 1), "00:00") : Infinity };
	}
	const wide = (r: Range) => !r.from && !r.to;

	// ---------- events ----------
	async function eventRows(): Promise<any[]> {
		const out: any[] = [];
		for (let i = 0;; i += 1000) {
			const { data, error } = await sb.from("events").select("*").eq("user_id", USER).order("start_at").order("id").range(i, i + 999);
			fail(error);
			out.push(...(data ?? []));
			if ((data ?? []).length < 1000) return out;
		}
	}
	// the last day of an event. One that ends at midnight belongs to the day before
	const lastDay = (e: any, first: string) => { const s = Date.parse(e.start_at), x = e.end_at ? Date.parse(e.end_at) : s; return x > s ? dateOf(x - 1) : first; };
	// all the days of a repeating event from one day to another, by their first day
	function daysOf(row: any, from: string, to: string): string[] {
		const first = dateOf(Date.parse(row.start_at)), ok = h.onDay(row, first), out: string[] = [];
		const end = row.recur.until && row.recur.until < to ? row.recur.until : to;
		for (let d = from > first ? from : first; d <= end; d = h.addDays(d, 1)) if (ok(d)) out.push(d);
		return out;
	}
	function occurrence(row: any, date: string): any | null {
		const lo = h.at(date, "00:00");
		return h.expand([row], lo - 1, h.at(h.addDays(date, 1), "00:00")).find((e) => e.occ_date === date) ?? null;
	}
	// the next time, and when there is none any more, the last one that was
	function nearest(row: any, now: number): { e: any; ended: boolean } | null {
		const day = today(now), first = dateOf(Date.parse(row.start_at)), ok = h.onDay(row, first), until = row.recur.until || "9";
		let seen = 0;
		for (let d = day > first ? day : first, i = 0; i < 4000 && d <= until; i++, d = h.addDays(d, 1)) if (ok(d)) {
			const e = occurrence(row, d);
			if (e && Date.parse(e.end_at ?? e.start_at) >= now) return { e, ended: false };
			if (++seen > 3) break;
		}
		for (let d = until < day ? until : day; d >= first; d = h.addDays(d, -1)) if (ok(d)) { const e = occurrence(row, d); if (e) return { e, ended: true }; }
		return null;
	}
	const eventMatch = (q: Query, row: any) => match(q, [{ name: "title", text: row.title ?? "", weight: 5 }, { name: "place", text: row.location ?? "", weight: 1 }, { name: "note", text: row.notes ?? "", weight: 0 }]);
	const eventItem = (e: any, m: Match, extra: any = {}) => ({
		id: e.id, occ: e.occ_date ?? null, title: text(e.title, m.marks.title), place: e.location ? piece(e.location, m.marks.place, 80) : null, note: m.marks.note ? piece(e.notes, m.marks.note) : null,
		date: e.occ_date ?? dateOf(Date.parse(e.start_at)), last: lastDay(e, e.occ_date ?? dateOf(Date.parse(e.start_at))), start_at: e.start_at, end_at: e.end_at ?? null, all_day: h.allDay(e), icon: e.icon ?? null, color: e.color ?? null,
		recur: e.recur ?? null, ...extra,
	});
	async function events(q: Query, r: Range, now: number) {
		const hits: Hit[] = [], many: { title: string; total: number; shown: number }[] = [];
		for (const row of await eventRows()) {
			const m = eventMatch(q, row);
			if (!m) continue;
			const add = (e: any, extra?: any) => hits.push({ score: m.score, ms: Date.parse(e.start_at), item: eventItem(e, m, extra) });
			if (!row.recur) {
				const first = dateOf(Date.parse(row.start_at));
				if ((!r.to || first <= r.to) && (!r.from || lastDay(row, first) >= r.from)) add(row);
			} else if (wide(r)) {
				const n = nearest(row, now);
				if (n) add(n.e, n.ended ? { ended: true } : {});
			} else {
				const first = dateOf(Date.parse(row.start_at)), span = dayDiff(lastDay(row, first), first), day = today(now);
				// a range with no end: a year ahead is enough
				const l = daysOf(row, r.from ? h.addDays(r.from, -span) : first, r.to || h.addDays(r.from > day ? r.from : day, 366));
				const near = l.length > TIMES ? [...l].sort((a, b) => Math.abs(dayDiff(a, day)) - Math.abs(dayDiff(b, day))).slice(0, TIMES) : l;
				if (near.length < l.length) many.push({ title: clip(row.title, 60), total: l.length, shown: near.length });
				for (const d of near) { const e = occurrence(row, d); if (e) add(e); }
			}
		}
		return { hits, many };
	}

	// ---------- tasks ----------
	async function tasks(q: Query, r: Range): Promise<Hit[]> {
		const out: Hit[] = [];
		for (const t of await taskRows()) {
			const m = match(q, [{ name: "title", text: t.title, weight: 5 }, { name: "note", text: t.notes ?? "", weight: 0 }]);
			if (!m) continue;
			const doneMs = t.done_at ? Date.parse(t.done_at) : NaN, dueMs = t.due ? h.at(t.due, "12:00") : NaN;
			const inside = (ms: number) => ms >= r.lo && ms < r.hi;
			if (!wide(r) && !inside(doneMs) && !inside(dueMs)) continue;
			out.push({ score: m.score, ms: t.done_at ? doneMs : t.due ? dueMs : Infinity, item: taskItem(t, m) });
		}
		return out;
	}
	const taskItem = (t: Task, m: Match) => ({
		id: t.id, title: text(t.title, m.marks.title), note: m.marks.note ? piece(t.notes!, m.marks.note) : null, icon: t.icon, due: t.due, done_at: t.done_at, late: h.tasks.isLate(t), repeats: !!t.recur,
	});

	// ---------- expenses ----------
	async function log(): Promise<{ month: string; e: any }[]> {
		const S = await h.state();
		return (Object.entries(S?.months ?? {}) as [string, any][]).flatMap(([month, m]) => (m.log ?? []).map((e: any) => ({ month, e })));
	}
	const expenseItem = (month: string, e: any, m?: Match) => ({
		id: String(e.id ?? ""), month, name: e.note ? text(e.note, m?.marks.note) : text(e.name, m?.marks.cat), cat: text(e.name, m?.marks.cat), amount: h.r2(+e.amount || 0), hit: !!m?.marks.amount,
		ts: +e.ts || 0, date: dateOf(+e.ts || 0), account: ACC[e.acc] ?? null, icon: e.icon ?? null, separate: e.type === "sep", recurring: !!e.rec,
	});
	async function expenses(q: Query, r: Range): Promise<Hit[]> {
		const out: Hit[] = [];
		for (const { month, e } of await log()) {
			const ts = +e.ts || 0;
			if (ts < r.lo || ts >= r.hi) continue;
			const m = match(q, [{ name: "note", text: String(e.note ?? ""), weight: 5 }, { name: "cat", text: String(e.name ?? ""), weight: 3 }], +e.amount || 0);
			if (m) out.push({ score: m.score, ms: ts, item: expenseItem(month, e, m) });
		}
		return out;
	}
	// money that came in is found together with the expenses, and is never added to what was spent.
	// A salary from before has no date: it is shown with its month, and a search by dates does not find it
	const incomeItem = (month: string, e: any, m?: Match) => ({
		id: e.id, month, name: text(e.name, m?.marks.note), cat: text(MONEY_KINDS[e.kind][0], m?.marks.cat), amount: e.amount, hit: !!m?.marks.amount,
		ts: e.date ? h.at(e.date, "12:00") : 0, date: e.date, account: ACC[e.acc] ?? null, icon: MONEY_KINDS[e.kind][1], separate: false, recurring: false, income: true,
	});
	const cameIn = async () => (Object.entries((await h.state())?.months ?? {}) as [string, any][]).flatMap(([month, m]) => listIn(m).filter((e: any) => e.came).map((e: any) => ({ month, e })));
	async function income(q: Query, r: Range): Promise<Hit[]> {
		const out: Hit[] = [];
		for (const { month, e } of await cameIn()) {
			if (e.date ? r.from && e.date < r.from || r.to && e.date > r.to : !wide(r)) continue;
			const m = match(q, [{ name: "note", text: e.name, weight: 5 }, { name: "cat", text: MONEY_KINDS[e.kind][0], weight: 3 }], e.amount);
			if (m) out.push({ score: m.score, ms: h.at(e.date ?? month + "-01", "12:00"), item: incomeItem(month, e, m) });
		}
		return out;
	}
	// topics that are apart from the budget (poker) are found, but never added to the money that was spent
	const sum = (l: any[]) => h.r2(l.filter((x) => !x.separate && !x.income).reduce((a, x) => a + x.amount, 0));

	// ---------- chats ----------
	async function chat(q: Query, r: Range, wiped?: any, before = Infinity): Promise<Hit[]> {
		const out: Hit[] = [];
		for (const m of await messages(wiped)) {
			if (m.ms < r.lo || m.ms >= r.hi || m.ms >= before) continue;
			if (!q.near.every((w) => w.some((x) => m.flat.includes(/^\d/.test(x) ? x.slice(0, 1) : x)))) continue; // a quick look before the exact one
			const x = match(q, [{ name: "text", text: m.text, weight: 0 }]);
			if (x) out.push({ score: x.score, ms: m.ms, item: { id: m.id, ms: m.ms, date: null, role: m.role, text: piece(m.text, x.marks.text) } });
		}
		return out;
	}

	// ---------- the search screen ----------
	// the best match first, and then what is nearest to now
	const sort = (l: Hit[], now: number) => l.sort((a, b) => b.score - a.score || (Math.abs(a.ms - now) || 0) - (Math.abs(b.ms - now) || 0) || (a.ms === b.ms ? 0 : b.ms - a.ms) || String(a.item.id).localeCompare(String(b.item.id)));
	async function run(b: any, now = Date.now()): Promise<any> {
		const r = range(b), said = String(b.q ?? "").trim(), q = parse(said);
		if ("error" in r) return r;
		const kinds = Array.isArray(b.kinds) && b.kinds.length ? KINDS.filter((k) => b.kinds.includes(k)) : KINDS, groups: any = {};
		// nothing was asked, or only signs that are not words
		const none = !q.words.length && (!!said || wide(r));
		const top = (k: Kind, l: Hit[]) => ({ count: l.length, items: sort(l, now).slice(0, Math.min(Math.max(Math.trunc(+b.show?.[k]) || 5, 1), 2000)).map((x) => x.item) });
		await Promise.all(kinds.map(async (k) => {
			if (none) groups[k] = { count: 0, items: [] };
			else if (k === "event") { const x = await events(q, r, now); groups.event = { ...top(k, x.hits), many: x.many }; }
			else if (k === "task") groups.task = top(k, await tasks(q, r));
			else if (k === "expense") { const inn = await income(q, r), l = [...await expenses(q, r), ...inn]; groups.expense = { ...top(k, l), total: sum(l.map((x) => x.item)), separate: l.filter((x) => x.item.separate).length, income: inn.length, income_total: h.r2(inn.reduce((a, x) => a + x.item.amount, 0)) }; }
			else { const x = top(k, await chat(q, r, b.wiped)); groups.chat = { ...x, items: x.items.map((i) => ({ ...i, date: dateOf(i.ms) })) }; }
		}));
		return { today: today(now), groups };
	}
	// one result, as it is now. `gone`: it was deleted since the search
	async function open(b: any): Promise<any> {
		if (b.kind === "event") {
			if (!UUID.test(String(b.id))) return { gone: true };
			const { data: row, error } = await sb.from("events").select("*").eq("user_id", USER).eq("id", b.id).maybeSingle();
			fail(error);
			if (!row) return { gone: true };
			if (!row.recur) return { event: row };
			const e = occurrence(row, isDate(b.occ) ? b.occ : dateOf(Date.parse(row.start_at)));
			return e ? { event: e } : { gone: true, series: true };
		}
		if (b.kind === "task") {
			const t = await h.tasks.get(b.id);
			return t ? { task: h.tasks.view(t) } : { gone: true };
		}
		if (b.kind === "expense" && b.income === true) {
			const x = (await cameIn()).find((x) => x.month === b.month && x.e.id === b.id);
			return x ? { expense: incomeItem(x.month, x.e) } : { gone: true };
		}
		if (b.kind === "expense") {
			const x = (await log()).find((x) => x.month === b.month && String(x.e.id) === String(b.id));
			return x ? { expense: expenseItem(x.month, x.e) } : { gone: true };
		}
		if (b.kind === "chat") { // the talk around the message, from old to new
			const l = await messages(b.wiped), i = l.findIndex((m) => m.id === b.id);
			if (i < 0) return { gone: true };
			const n = (v: any) => Math.min(Math.max(Math.trunc(+v) || 30, 1), 1000), a = Math.max(0, i - n(b.older)), z = Math.min(l.length, i + 1 + n(b.newer));
			return { messages: l.slice(a, z).map((m) => ({ id: m.id, t: new Date(m.ms).toISOString(), role: m.role, text: m.text })), older: a > 0, newer: z < l.length };
		}
		return { error: "פעולה לא מוכרת" };
	}
	const action = (b: any): Promise<any> => b.action === "search" ? run(b) : b.action === "search_open" ? open(b) : Promise.resolve({ error: "פעולה לא מוכרת" });

	// ---------- the bot and the shortcut: every count and sum is worked out here, on all the results ----------
	function dayText(date: string) { return `יום ${DAYS[weekday(date)]} ${+date.slice(8)} ב${MONTHS[+date.slice(5, 7) - 1]} ${date.slice(0, 4)}`; }
	async function bot(a: any, now = Date.now()): Promise<any> {
		const r = range({ from: a.from_date, to: a.to_date });
		if ("error" in r) return r;
		const said = [a.query, ...(Array.isArray(a.also) ? a.also.slice(0, 6) : [])].map((x) => clip(x, 100)).filter(Boolean);
		const kinds = Array.isArray(a.kinds) && a.kinds.length ? KINDS.filter((k) => a.kinds.includes(k)) : KINDS;
		if (!said.length && wide(r)) return { error: "חסר מה לחפש: query או תאריכים" };
		const strict = said.map((s) => parse(s, false)).filter((q) => q.words.length), begins = strict.map((q) => ({ ...q, begins: true }));
		if (said.length && !strict.length) return { found: false, note: "לא נמצא כלום" };
		// one of the phrases is enough. Whole words first, and only when there is none, words that begin the same
		async function any<T>(read: (q: Query) => Promise<T[]>, id: (x: T) => string): Promise<{ l: T[]; similar?: true }> {
			const all = async (qs: Query[]) => { const m = new Map<string, T>(); for (const q of qs) for (const x of await read(q)) if (!m.has(id(x))) m.set(id(x), x); return [...m.values()]; };
			const l = await all(strict.length ? strict : [parse("")]);
			if (l.length || !strict.length) return { l };
			const s = await all(begins);
			return s.length ? { l: s, similar: true } : { l: s };
		}
		const out: any = {}, similar = "אין תוצאה במילה הזאת בדיוק, רק מילים שמתחילות אותו דבר. בדוק שזה מה שהמשתמש התכוון אליו, ואם לא, אמור שלא נמצא";
		const day = today(now), when = (ms: number, all = false) => { const p = h.local(ms); return dayText(p.date) + (all ? "" : ` בשעה ${p.hhmm}`); };
		await Promise.all(kinds.map(async (k) => {
			if (k === "event") {
				const rows = await eventRows(), x = await any(async (q) => rows.filter((e) => eventMatch(q, e)), (e) => e.id);
				let past = 0, ahead = 0;
				const near: any[] = [];
				for (const e of x.l) {
					if (!e.recur) {
						const first = dateOf(Date.parse(e.start_at));
						if (r.to && first > r.to || r.from && lastDay(e, first) < r.from) continue;
						if (Date.parse(e.start_at) <= now) past++; else ahead++;
						near.push(e);
						continue;
					}
					const first = dateOf(Date.parse(e.start_at)), l = daysOf(e, r.from || first, r.to || h.addDays(r.from > day ? r.from : day, 366));
					const before = l.filter((d) => d < day || d === day && (occurrence(e, d) ? Date.parse(occurrence(e, d).start_at) <= now : false)), after = l.slice(before.length);
					past += before.length; ahead += after.length;
					for (const d of [before.at(-1), after[0]]) { const o = d && occurrence(e, d); if (o) near.push(o); }
				}
				if (!near.length) return;
				near.sort((p, q) => Date.parse(p.start_at) - Date.parse(q.start_at));
				const view = (e: any) => ({ title: clip(e.title, 100), when: when(Date.parse(e.start_at), h.allDay(e)), ...(e.location ? { location: clip(e.location, 100) } : {}), ...(e.notes ? { notes: clip(e.notes, 200) } : {}), ...(e.recur ? { repeats: true } : {}) });
				const was = near.filter((e) => Date.parse(e.start_at) <= now), will = near.filter((e) => Date.parse(e.start_at) > now);
				const list = [...was.slice(-9, -1).reverse(), ...will.slice(1, 5)];
				out.events = {
					past_count: past, upcoming_count: ahead, ...(was.length ? { last: view(was.at(-1)) } : {}), ...(will.length ? { next: view(will[0]) } : {}),
					...(list.length ? { more: list.map(view) } : {}), ...(near.some((e) => e.recur) && !r.to ? { note: "אירוע חוזר נספר קדימה עד שנה" } : {}), ...(x.similar ? { similar } : {}),
				};
			} else if (k === "task") {
				const x = await any((q) => tasks(q, r), (t) => t.item.id);
				if (!x.l.length) return;
				const l = sort(x.l, now).map((t) => t.item);
				out.tasks = {
					open_count: l.filter((t) => !t.done_at).length, done_count: l.filter((t) => t.done_at).length,
					items: l.slice(0, 10).map((t) => ({ title: clip(t.title.t, 100), ...(t.done_at ? { done: when(Date.parse(t.done_at)) } : { open: true, due: t.due ? dayText(t.due) : "בלי תאריך", ...(t.late ? { late: true } : {}) }) })), ...(x.similar ? { similar } : {}),
				};
			} else if (k === "expense") {
				const x = await any((q) => expenses(q, r), (e) => e.item.month + e.item.id);
				const all = x.l.map((e) => e.item).sort((p, q) => q.ts - p.ts), l = all.filter((e) => !e.separate), apart = all.filter((e) => e.separate);
				const view = (e: any) => ({ name: clip(e.name.t, 80), category: clip(e.cat.t, 40), amount: e.amount, recorded: dayText(e.date), ...(e.account ? { account: e.account } : {}) });
				const group = (key: (e: any) => string) => { const m = new Map<string, any[]>(); for (const e of l) m.set(key(e), [...(m.get(key(e)) ?? []), e]); return [...m].map(([name, g]) => ({ name, count: g.length, total: sum(g) })); };
				if (l.length) out.expenses = {
					count: l.length, total: sum(l), last: view(l[0]), largest: view(l.reduce((p, q) => q.amount > p.amount ? q : p)), by_month: group((e) => `${MONTHS[+e.date.slice(5, 7) - 1]} ${e.date.slice(0, 4)}`).slice(0, 24),
					by_category: group((e) => clip(e.cat.t, 40)).slice(0, 12), ...(l.length > 1 ? { items: l.slice(0, 12).map(view) } : {}), ...(x.similar ? { similar } : {}),
				};
				if (apart.length) out.separate_topics = { note: "נושא נפרד מהתקציב, לא נכלל ב-total של ההוצאות", count: apart.length, balance: h.r2(apart.reduce((p, e) => p + e.amount, 0)), last: view(apart[0]) };
				const y = await any((q) => income(q, r), (e) => e.item.month + e.item.id), came = sort(y.l, now).map((e) => e.item).sort((p, q) => (q.date ?? "").localeCompare(p.date ?? ""));
				if (came.length) out.money_that_came_in = {
					note: "כסף שנכנס, לא הוצאה. לא נכלל ב-total של ההוצאות", count: came.length, total: h.r2(came.reduce((p, e) => p + e.amount, 0)),
					items: came.slice(0, 12).map((e) => ({ name: clip(e.name.t, 80), kind: e.cat.t, amount: e.amount, date: e.date ? dayText(e.date) : `לא ידוע, בחודש ${MONTHS[+e.month.slice(5) - 1]} ${e.month.slice(0, 4)}`, ...(e.account ? { account: e.account } : {}) })), ...(y.similar ? { similar } : {}),
				};
			} else {
				const x = await any((q) => chat(q, r, undefined, now - 3 * 60000), (m) => m.item.id); // without the question itself
				if (!x.l.length) return;
				const l = sort(x.l, now).map((m) => m.item);
				out.chats = { count: l.length, items: l.slice(0, 8).map((m) => ({ who: m.role === "user" ? "המשתמש" : "הבוט", when: when(m.ms), text: clip(m.text.t, 200) })), ...(x.similar ? { similar } : {}) };
			}
		}));
		const found = Object.keys(out).length > 0;
		return { found, searched: said, ...(r.from || r.to ? { dates: [r.from && "מ" + dayText(r.from), r.to && "עד " + dayText(r.to)].filter(Boolean).join(" ") } : {}), ...(found ? out : { note: "לא נמצא כלום. אמור שלא נמצא ואל תנחש" }) };
	}

	return { action, bot };
}
