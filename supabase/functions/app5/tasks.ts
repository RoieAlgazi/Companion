// Tasks: things to do that have no fixed hour. What happens at an hour is an event in the calendar.
// A repeating task has only one open row, the nearest time. Marking it as done makes the next one (in the database, in one step).
// index.ts gives this file the Israel clock. `due` is a day in Israel, and "late" is only worked out: the date itself never moves.
// deno-lint-ignore-file no-explicit-any
import { sb } from "./config.ts";
import { clip } from "./tools.ts";

type Helpers = {
	plain: (v: any) => string;
	local: (ms: number) => { date: string; hhmm: string };
	at: (date: string, hhmm: string) => number; // Israel wall time -> ms, also when the clock changes
	addDays: (date: string, n: number) => string;
	toMs: (v: any) => number; // local time as the tools get it -> ms
};
export type Recur = { unit: "day" } | { unit: "week"; weekdays: number[] } | { unit: "month"; day: number };
export type Task = {
	id: string; title: string; due: string | null; notes: string | null; icon: string | null; remind_at: string | null; armed_at: string;
	recur: Recur | null; done_at: string | null; next_id: string | null; created_at: string; updated_at: string;
};
type Change = { row: any } | { error: string };

const USER = "me", COLS = "id,title,due,notes,icon,remind_at,armed_at,recur,done_at,next_id,created_at,updated_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LATE_MIN = 120; // a reminder that could not be sent on time may still be sent up to two hours later
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
const isDate = (v: any) => typeof v === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(v) && new Date(v + "T12:00:00Z").toJSON()?.slice(0, 10) === v;
const isTime = (v: any) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const weekday = (date: string) => new Date(date + "T12:00:00Z").getUTCDay();
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const add = (date: string, n: number) => new Date(Date.parse(date + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
// notes keep their lines
const long = (v: any) => String(v ?? "").replaceAll("\u0000", "").toWellFormed().trim().slice(0, 2000) || null;

// ---------- reading ----------
async function all(q: (from: number) => any): Promise<Task[]> {
	const out: Task[] = [];
	for (let i = 0;; i += 1000) {
		const { data, error } = await q(i);
		fail(error);
		out.push(...(data ?? []));
		if ((data ?? []).length < 1000) return out;
	}
}
const from = () => sb.from("tasks").select(COLS).eq("user_id", USER);
// every task, for the backup
export const taskRows = () => all((i) => from().order("created_at").order("id").range(i, i + 999));

// ---------- repeating ----------
const monthDay = (y: number, m: number, day: number) => { // m may be over 11
	const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
};
// the first day after `after` that fits
export function nextDue(r: Recur, after: string): string {
	if (r.unit === "day") return add(after, 1);
	if (r.unit === "week") {
		for (let i = 1; i <= 7; i++) if (r.weekdays.includes(weekday(add(after, i)))) return add(after, i);
		return add(after, 7);
	}
	const y = +after.slice(0, 4), m = +after.slice(5, 7) - 1, d = monthDay(y, m, r.day);
	return d > after ? d : monthDay(y, m + 1, r.day);
}
// undefined: not valid
export function readRecur(v: any, due: string | null): Recur | null | undefined {
	if (v === null || v === "" || v?.unit === "none") return null;
	if (typeof v !== "object" || v.every !== undefined && +v.every !== 1) return undefined;
	if (v.unit === "day") return { unit: "day" };
	if (v.unit === "week") {
		if (v.weekdays !== undefined && !Array.isArray(v.weekdays)) return undefined;
		const l = [...new Set((v.weekdays ?? []).map(Number))].sort() as number[];
		if (l.some((n) => !Number.isInteger(n) || n < 0 || n > 6)) return undefined;
		return l.length || due ? { unit: "week", weekdays: l.length ? l : [weekday(due!)] } : undefined;
	}
	if (v.unit !== "month") return undefined;
	const day = v.day ?? (due ? +due.slice(8) : undefined);
	return Number.isInteger(day) && day >= 1 && day <= 31 ? { unit: "month", day } : undefined;
}
export function recurText(r: Recur | null): string {
	if (!r) return "";
	if (r.unit === "day") return "כל יום";
	if (r.unit === "month") return `כל חודש ב-${r.day}`;
	return r.weekdays.length === 7 ? "כל יום" : r.weekdays.length === 1 ? `כל יום ${DAYS[r.weekdays[0]]}` : `כל שבוע בימים ${r.weekdays.map((d) => DAYS[d]).join(", ")}`;
}

export function tasks(h: Helpers) {
	const today = (now = Date.now()) => h.local(now).date;
	const isLate = (t: Pick<Task, "due" | "done_at">, day = today()) => !t.done_at && !!t.due && t.due < day;
	// late, today, later, without a date
	const order = (a: Task, b: Task) => (a.due ?? "9").localeCompare(b.due ?? "9") || (a.remind_at ?? "9").localeCompare(b.remind_at ?? "9") || a.created_at.localeCompare(b.created_at);

	// ---------- reading ----------
	const open = async () => (await all((i) => from().is("done_at", null).order("id").range(i, i + 999))).sort(order);
	const doneSince = (ms: number) => all((i) => from().gte("done_at", new Date(ms).toISOString()).order("done_at", { ascending: false }).order("id").range(i, i + 999));
	async function get(id: any): Promise<Task | null> {
		if (!UUID.test(String(id))) return null;
		const { data, error } = await from().eq("id", id).maybeSingle();
		fail(error);
		return data as Task | null;
	}
	const view = (t: Task) => ({ id: t.id, title: t.title, due: t.due, notes: t.notes, icon: t.icon, remind_at: t.remind_at, recur: t.recur, done_at: t.done_at, late: isLate(t) });
	async function list() {
		const [o, d] = await Promise.all([open(), doneSince(h.at(h.addDays(today(), -30), "00:00"))]);
		return { today: today(), open: o.map(view), done: d.map(view) };
	}
	// for the home screen and the morning summary
	async function forToday(now = Date.now()) {
		const day = today(now), l = (await open()).filter((t) => t.due && t.due <= day);
		return { today: l.filter((t) => t.due === day), late: l.filter((t) => t.due! < day) };
	}
	async function countDone(fromMs: number, toMs: number): Promise<number> {
		const { count, error } = await sb.from("tasks").select("id", { count: "exact", head: true }).eq("user_id", USER).gte("done_at", new Date(fromMs).toISOString()).lt("done_at", new Date(toMs).toISOString());
		fail(error);
		return count ?? 0;
	}

	// ---------- writing ----------
	// what the row should be after the change. `cur` is null for a new task. A field that was not sent stays as it is
	function build(a: any, cur: Task | null, now = Date.now()): Change {
		const has = (k: string) => a[k] !== undefined, day = today(now), row: any = {};
		if (!cur || has("title")) { row.title = clip(a.title, 200); if (!row.title) return { error: "חסר שם למשימה" }; }
		if (has("notes")) row.notes = long(a.notes);
		if (has("icon")) row.icon = clip(a.icon, 16) || null;

		let due = cur?.due ?? null;
		if (has("due")) { if (a.due && !isDate(a.due)) return { error: "התאריך לא תקין. צריך YYYY-MM-DD" }; due = a.due || null; }
		// ---------- the reminder: a day and an hour ----------
		let remind = cur?.remind_at ? Date.parse(cur.remind_at) : null;
		if (has("remind_at")) {
			if (!a.remind_at) remind = null;
			else {
				remind = h.toMs(a.remind_at);
				if (isNaN(remind)) return { error: "שעת התזכורת לא תקינה. צריך YYYY-MM-DDTHH:MM:00" };
				if (remind !== (cur?.remind_at ? Date.parse(cur.remind_at) : null) && remind < now - 60000) return { error: "שעת התזכורת כבר עברה" };
			}
		} else if (remind !== null && has("due") && due && cur?.due && due !== cur.due) {
			// another day: the reminder moves with it, at the same hour
			const p = h.local(remind), moved = h.at(h.addDays(p.date, dayDiff(due, cur.due)), p.hhmm);
			if (moved < now - 60000 && remind >= now) return { error: "שעת התזכורת ביום החדש כבר עברה. צריך לבחור שעה אחרת או לבטל את התזכורת" };
			remind = moved;
		}
		if (remind !== null && !due) due = h.local(remind).date; // a reminder belongs to a day

		// ---------- repeating ----------
		let recur = cur?.recur ?? null;
		if (has("recur")) {
			const r = readRecur(a.recur, due ?? day);
			if (r === undefined) return { error: "חזרה אפשר לקבוע רק כל יום, כל שבוע (בימים שנבחרו) או כל חודש" };
			recur = r;
		} else if (recur && has("due") && due && due !== cur?.due) { // a new day of the week or of the month is the new rule
			if (recur.unit === "month") recur = { unit: "month", day: +due.slice(8) };
			else if (recur.unit === "week" && recur.weekdays.length === 1) recur = { unit: "week", weekdays: [weekday(due)] };
		}
		if (recur && has("due") && !due) return { error: "למשימה חוזרת צריך תאריך" };
		if (recur && (has("recur") || has("due"))) {
			const was = due, start = due ?? day;
			due = nextDue(recur, add(start, -1)); // the day itself when it fits the rule
			if (remind !== null && was && due !== was) { const p = h.local(remind); remind = h.at(h.addDays(p.date, dayDiff(due, was)), p.hhmm); }
		}
		row.due = due; row.recur = recur;
		const iso = remind === null ? null : new Date(remind).toISOString();
		if ((iso ? Date.parse(iso) : null) !== (cur?.remind_at ? Date.parse(cur.remind_at) : null)) { row.remind_at = iso; row.armed_at = new Date(now).toISOString(); }
		return { row };
	}
	async function create(a: any, id?: string): Promise<{ task: Task } | { error: string }> {
		const b = build(a, null);
		if ("error" in b) return b;
		const { data, error } = await sb.from("tasks").insert({ ...b.row, ...(id ? { id } : {}), user_id: USER }).select(COLS).single();
		fail(error);
		return { task: data as Task };
	}
	async function update(id: any, a: any): Promise<{ task: Task } | { error: string }> {
		for (let i = 0; i < 3; i++) {
			const cur = await get(id);
			if (!cur) return { error: "המשימה לא נמצאה" };
			if (cur.done_at) return { error: "המשימה כבר סומנה כבוצעה. צריך קודם להחזיר אותה" };
			const b = build(a, cur);
			if ("error" in b) return b;
			const { data, error } = await sb.from("tasks").update({ ...b.row, updated_at: new Date().toISOString() }).eq("id", cur.id).eq("user_id", USER).eq("updated_at", cur.updated_at).is("done_at", null).select(COLS);
			fail(error);
			if (data?.length) return { task: data[0] as Task };
		}
		return { error: "המשימה השתנתה באותו רגע. נסה שוב" };
	}
	// one next time only, after today, also when several were missed
	function next(t: Task, now = Date.now()): { due: string; remind_at: string | null } | null {
		if (!t.recur) return null;
		const day = today(now), old = t.due ?? day, due = nextDue(t.recur, old > day ? old : day);
		if (!t.remind_at) return { due, remind_at: null };
		const p = h.local(Date.parse(t.remind_at)); // the same hour on the clock, also when the clock changed
		return { due, remind_at: new Date(h.at(h.addDays(p.date, dayDiff(due, old)), p.hhmm)).toISOString() };
	}
	async function done(id: any): Promise<{ task: Task; next: Task | null; already?: true } | { error: string }> {
		for (let i = 0; i < 3; i++) {
			const cur = await get(id);
			if (!cur) return { error: "המשימה לא נמצאה" };
			if (cur.done_at) return { task: cur, next: await get(cur.next_id), already: true };
			const { data, error } = await sb.rpc("task_done", { p_id: cur.id, p_seen: cur.updated_at, p_next: next(cur) });
			fail(error);
			if (data !== true) continue; // it was changed or marked at the same moment
			const t = await get(cur.id);
			if (t?.done_at) return { task: t, next: await get(t.next_id) };
		}
		return { error: "המשימה השתנתה באותו רגע. נסה שוב" };
	}
	async function reopen(id: any): Promise<{ task: Task; already?: true } | { error: string }> {
		const cur = await get(id);
		if (!cur) return { error: "המשימה לא נמצאה" };
		if (!cur.done_at) return { task: cur, already: true };
		fail((await sb.rpc("task_reopen", { p_id: cur.id })).error);
		const t = await get(cur.id);
		return t && !t.done_at ? { task: t } : { error: "ההחזרה לא הצליחה. נסה שוב" };
	}
	async function remove(id: any, confirmed: any): Promise<{ deleted: Task } | { error: string }> {
		if (confirmed !== true) return { error: "נדרש אישור מפורש של המשתמש למחיקה. שאל אותו קודם." };
		if (!UUID.test(String(id))) return { error: "המשימה לא נמצאה" };
		const { data, error } = await sb.from("tasks").delete().eq("id", id).eq("user_id", USER).select(COLS);
		fail(error);
		return data?.length ? { deleted: data[0] as Task } : { error: "המשימה לא נמצאה, ושום דבר לא נמחק" };
	}

	// ---------- the actions of the app ----------
	async function action(b: any): Promise<any> {
		const r: any = b.action === "task_list" ? {} : b.action === "task_save" ? b.task?.id ? await update(b.task.id, b.task) : await create(b.task ?? {})
			: b.action === "task_done" ? await done(b.id) : b.action === "task_reopen" ? await reopen(b.id) : b.action === "task_delete" ? await remove(b.id, b.confirmed) : { error: "פעולה לא מוכרת" };
		if (r.error) return r;
		return { ...await list(), ...(r.task ? { task: view(r.task) } : {}), ...(r.next ? { next: view(r.next) } : {}), ...(r.deleted ? { deleted: true } : {}) };
	}

	// ---------- finding a task by the words that were said ----------
	const words = (v: any) => h.plain(v).replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
	const same = (a: string, b: string) => { // "למוסך" and "המוסך" are the same word
		const bare = (w: string) => w.length > 3 ? [w, w.replace(/^[והלבמשכ]/, ""), w.replace(/^ו?[הלבמשכ]/, "")] : [w];
		return bare(a).some((x) => bare(b).includes(x));
	};
	// `sure`: the whole name was said, or everything that was said is in the name. Otherwise it is only similar
	function match<T extends Pick<Task, "title">>(l: T[], name: any): { sure: boolean; list: T[] } {
		const q = words(name);
		if (!q.length) return { sure: false, list: [] };
		const exact = l.filter((t) => words(t.title).join(" ") === q.join(" "));
		if (exact.length) return { sure: true, list: exact };
		const inside = (a: string[], b: string[]) => a.length > 0 && a.every((x) => b.some((y) => same(x, y)));
		const full = l.filter((t) => inside(q, words(t.title)) || inside(words(t.title), q));
		if (full.length) return { sure: true, list: full };
		const score = (t: T) => q.filter((x) => x.length > 2 && words(t.title).some((y) => same(x, y))).length, best = Math.max(0, ...l.map(score));
		return { sure: false, list: best ? l.filter((t) => score(t) === best) : [] };
	}

	// ---------- the bot ----------
	function dayName(d: string, day = today()) {
		const n = dayDiff(d, day), t = `יום ${DAYS[weekday(d)]} ${+d.slice(8)}.${+d.slice(5, 7)}`;
		return n === 0 ? "היום" : n === 1 ? "מחר" : n === -1 ? "אתמול" : t + (d.slice(0, 4) !== day.slice(0, 4) ? "." + d.slice(0, 4) : "");
	}
	const remindText = (t: Task) => { const p = h.local(Date.parse(t.remind_at!)); return p.date + " " + p.hhmm; };
	const brief = (t: Task) => ({
		id: t.id, title: t.title, due: t.due ? `${t.due} (${dayName(t.due)})` : "בלי תאריך", ...(isLate(t) ? { late: true } : {}),
		...(t.remind_at ? { reminder_local: remindText(t) } : {}), ...(t.recur ? { repeats: recurText(t.recur) } : {}), ...(t.icon ? { icon: t.icon } : {}), ...(t.notes ? { notes: clip(t.notes, 300) } : {}),
		...(t.done_at ? { done_local: h.local(Date.parse(t.done_at)).date + " " + h.local(Date.parse(t.done_at)).hhmm } : {}),
	});
	const fields = (a: any) => {
		const o: any = {};
		for (const k of ["title", "due", "notes", "icon", "remind_at"]) if (a[k] !== undefined && a[k] !== null) o[k] = a[k];
		if (a.new_title) o.title = a.new_title;
		if (typeof o.due === "string") o.due = o.due.slice(0, 10);
		if (a.repeat !== undefined && a.repeat !== null) o.recur = { unit: a.repeat, ...(a.repeat_weekdays?.length ? { weekdays: a.repeat_weekdays } : {}), ...(a.repeat === "month" && a.repeat_month_day ? { day: a.repeat_month_day } : {}) };
		if (a.remove_due === true) o.due = null;
		if (a.remove_reminder === true) o.remind_at = null;
		return o;
	};
	// `mayPick` is false when nobody asked the user which one: an id that the model picked from several by itself is not accepted.
	// `newest`: of several with the same name, the first one
	async function find(l: Task[], a: any, mayPick: boolean, newest = false): Promise<{ task: Task } | { error: string; choices?: any[] }> {
		const id = l.find((t) => t.id === a.id);
		if (!a.name && !(id && mayPick)) return { error: "חסר name: שם המשימה במילים של המשתמש" };
		let m = a.name ? match(l, a.name) : { sure: true, list: [id!] };
		if (id && (mayPick || m.sure && m.list.length === 1 && m.list[0] === id)) return { task: id };
		if (m.list.length > 1 && isDate(a.due_said)) { const d = m.list.filter((t) => t.due === a.due_said); if (d.length) m = { sure: m.sure, list: d }; }
		if (newest && m.sure && new Set(m.list.map((t) => h.plain(t.title))).size === 1) m.list = m.list.slice(0, 1);
		const choices = m.list.slice(0, 8).map(brief);
		if (!m.list.length) return { error: `אין משימה ${newest ? "שבוצעה" : "פתוחה"} בשם "${clip(a.name, 60)}". שום דבר לא השתנה. אפשר לבדוק עם list_tasks ולשאול את המשתמש` };
		if (m.list.length > 1) return { error: "כמה משימות מתאימות ושום דבר לא השתנה. שאל את המשתמש איזו מהן, ורק אחרי שיענה קרא שוב עם ה-id שלה", choices };
		if (!m.sure) return { error: "אין משימה בדיוק בשם הזה, רק אחת דומה. שום דבר לא השתנה. שאל את המשתמש אם לזאת הוא התכוון", choices };
		return { task: m.list[0] };
	}
	async function bot(name: string, a: any, asked: { any: boolean; delete: boolean }, id?: string): Promise<any> {
		if (name === "add_task") { const r = await create(fields(a), id); return "task" in r ? { added: brief(r.task) } : r; }
		if (name === "list_tasks") return await read(a.when);
		if (name === "delete_task" && a.confirmed !== true) return { error: "נדרש אישור מפורש של המשתמש למחיקה. שאל אותו קודם." };
		if (name === "delete_task" && !asked.delete) return { error: "המשתמש עוד לא אישר. שאל אותו עכשיו אם למחוק, בשאלה שמסתיימת בסימן שאלה, וחכה לתשובה." };
		const old = () => doneSince(Date.now() - 31 * 864e5);
		let f = name === "reopen_task" ? await find(await old(), a, asked.any, true) : await find(await open(), a, asked.any);
		if (name === "delete_task" && "error" in f && !f.choices) f = await find(await old(), a, asked.any, true);
		if ("error" in f) return f;
		if (name === "update_task") { const r = await update(f.task.id, fields({ ...a, title: undefined })); return "task" in r ? { updated: brief(r.task) } : r; }
		if (name === "complete_task") { const r = await done(f.task.id); return "task" in r ? { completed: brief(r.task), ...(r.next ? { next_time: brief(r.next) } : {}) } : r; }
		if (name === "reopen_task") { const r = await reopen(f.task.id); return "task" in r ? { reopened: brief(r.task) } : r; }
		if (name === "delete_task") { const r = await remove(f.task.id, true); return "deleted" in r ? { deleted: brief(r.deleted) } : r; }
		return { error: "כלי לא מוכר: " + name };
	}
	// which tasks belong to what was asked. What is late always comes with today and with the week
	async function pick(when: any): Promise<Task[]> {
		const day = today(), o = await open(), until = (d: string) => o.filter((t) => t.due && t.due <= d);
		return when === "done" ? await doneSince(h.at(h.addDays(day, -30), "00:00")) : when === "today" ? until(day) : when === "tomorrow" ? o.filter((t) => t.due === h.addDays(day, 1))
			: when === "week" ? until(h.addDays(day, 6 - weekday(day))) : when === "late" ? o.filter((t) => isLate(t, day)) : o;
	}
	async function read(when: any) {
		const l = await pick(when), rest = when === "done" || when === "all" ? 0 : (await open()).length - l.length;
		return { count: l.length, ...(rest ? { other_open_tasks: rest } : {}), late: l.filter((t) => isLate(t)).length, tasks: l.slice(0, 60).map(brief), ...(l.length > 60 ? { note: "אלה 60 הראשונות" } : {}) };
	}

	// ---------- the reminders that should be sent now ----------
	async function reminders(now: number, since: number): Promise<Task[]> {
		const { data, error } = await from().is("done_at", null).lte("remind_at", new Date(now).toISOString()).gt("remind_at", new Date(now - LATE_MIN * 60000).toISOString()).order("remind_at").limit(50);
		fail(error);
		return ((data ?? []) as Task[]).filter((t) => Date.parse(t.remind_at!) >= Math.max(Date.parse(t.armed_at) - 60000, since));
	}
	// right before sending: was it marked, deleted or moved meanwhile?
	const still = async (t: Task) => { const x = await get(t.id); return !!x && !x.done_at && x.remind_at === t.remind_at; };

	// ---------- backup, restore, import ----------
	// Comes back as it was. Tasks that were added since then stay, and a backup from before the tasks changes nothing
	async function restore(list: any): Promise<number> {
		if (!Array.isArray(list)) return 0;
		const time = (v: any) => typeof v === "string" && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : null, now = new Date().toISOString();
		const good = new Map<string, any>();
		for (const x of list.slice(0, 20000)) {
			const title = clip(x?.title, 200), id = UUID.test(x?.id) ? String(x.id).toLowerCase() : crypto.randomUUID(), due = isDate(x?.due) ? x.due : null;
			if (!title) continue;
			good.set(id, {
				id, user_id: USER, title, due, notes: long(x.notes), icon: clip(x.icon, 16) || null, remind_at: time(x.remind_at), armed_at: now, recur: due ? readRecur(x.recur ?? null, due) ?? null : null,
				done_at: time(x.done_at), next_id: UUID.test(x.next_id) ? x.next_id : null, created_at: time(x.created_at) ?? now, updated_at: time(x.updated_at) ?? time(x.created_at) ?? now,
			});
		}
		if (!good.size) return 0;
		// a repeating task that comes back as open replaces the next times that were made from it since then
		const cur = new Map((await taskRows()).map((t) => [t.id, t])), extra = new Set<string>();
		for (const t of good.values()) if (!t.done_at) {
			const seen = new Set<string>();
			for (let n = cur.get(t.id)?.next_id; n && !seen.has(n); n = cur.get(n)?.next_id ?? null) { seen.add(n); if (cur.get(n) && !cur.get(n)!.done_at && !good.has(n)) extra.add(n); }
		}
		const l = [...good.values()];
		for (let i = 0; i < l.length; i += 200) fail((await sb.from("tasks").upsert(l.slice(i, i + 200), { onConflict: "id" })).error);
		if (extra.size) fail((await sb.from("tasks").delete().eq("user_id", USER).is("done_at", null).in("id", [...extra])).error);
		return l.length;
	}

	return { action, bot, list, open, get, view, create, done, reopen, match, pick, forToday, countDone, reminders, still, restore, isLate, today, dayName };
}
export type Tasks = ReturnType<typeof tasks>;
