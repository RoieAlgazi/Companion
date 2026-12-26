// Notifications: decides what to send now. The texts are written here, without the model. All the hours are Israel hours.
// push.ts only encrypts and sends. index.ts gives this file the same calendar and money code that the app uses.
// deno-lint-ignore-file no-explicit-any
import { sb } from "./config.ts";
import { clip } from "./tools.ts";
import { monthName } from "./summary.ts";
import type { Task } from "./tasks.ts";
import type { LogRow } from "./claude.ts";
import { publicKey, readSub, send, type Sub } from "./push.ts";

type Helpers = {
	r2: (n: number) => number;
	plain: (v: any) => string;
	local: (ms: number) => { date: string; hhmm: string };
	at: (date: string, hhmm: string) => number; // Israel wall time -> ms, also when the clock changes
	addDays: (date: string, n: number) => string;
	allDay: (e: any) => boolean;
	events: (from: number, to: number) => Promise<any[]>; // repeating events are already spread into single ones
	money: (S: any, today: string) => { kind: string; amount: number };
	load: () => Promise<{ state: any; version: number } | null>;
	version: () => Promise<number>;
	open: (state: any, now: number) => any; // a copy of the expenses with this month open and what is due charged. Never saved
	recurring: (S: any, now: number) => { id: string; name: string; amount: number; category: string; next_charge: string | null }[];
	tasks: {
		forToday: (now: number) => Promise<{ today: Task[]; late: Task[] } | null>;
		reminders: (now: number, since: number) => Promise<Task[]>; // open tasks whose reminder is due now
		still: (t: Task) => Promise<boolean>;
	};
	claude: { news: (now: number, since: number) => Promise<LogRow[]>; told: (ids: string[], now: number) => Promise<void> }; // what Claude wrote
	summary: (kind: "week" | "month", period: string, now: number) => Promise<any>; // the same numbers as the summary screen, and it is saved
};
type Note = {
	keys: string[]; // written to push_sent before sending
	also?: string[]; // written after it was sent: what this one makes needless
	title: string; body: string; go: "cal" | "exp" | "home" | "week" | "month" | "task";
	date?: string; // for a task it is the id of the task: sw.js passes only go and date
	ttl: number; urgent?: boolean;
};

const USER = "me", MIN = 60000, DAY = 1440;
const DEF = { events: true, near: true, over: true, pct: 80, rec: true, morning: true, tasks: true, lead: 30, morningAt: "08:00", weekly: true, weeklyDay: 6, weeklyAt: "20:00", monthly: true, monthlyAt: "09:00", qFrom: "23:00", qTo: "07:00", show: true, cur: "₪", h24: true };
type Settings = typeof DEF;
// the names of the settings in the bot's tool
const BOT: Record<string, keyof Settings> = {
	event_reminders: "events", default_reminder_minutes: "lead", budget_percent_alert: "near", budget_percent: "pct", budget_over_alert: "over",
	recurring_expenses: "rec", morning_summary: "morning", morning_time: "morningAt", morning_tasks: "tasks", weekly_summary: "weekly", weekly_day: "weeklyDay", weekly_time: "weeklyAt",
	monthly_summary: "monthly", monthly_time: "monthlyAt", quiet_from: "qFrom", quiet_to: "qTo", show_amounts: "show",
};
const REC_AT = "10:00", LATE = 120; // the morning summary may be up to two hours late
const KINDS = ["events", "rec", "morning", "weekly", "monthly"] as const; // each one remembers since when it is on
const ASKED = "2026-12"; // this month is sent also if it ended before the summaries were turned on
const name = (v: any, n = 80) => `\u2068${clip(v, n)}\u2069`; // keeps an English name in its place inside a Hebrew sentence
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

// ---------- the reminder of one event: null = the default, -1 = none, otherwise minutes before ----------
export const reminderOf = (v: any): number | null => v !== null && v !== "" && Number.isInteger(+v) && +v >= -1 && +v <= DAY ? +v : null;
export function leadText(m: number) {
	return m < 0 ? "בלי תזכורת" : m === 0 ? "בזמן האירוע" : m === 1 ? "דקה לפני" : m === 60 ? "שעה לפני" : m === 120 ? "שעתיים לפני" : m === DAY ? "יום לפני" : `${m} דקות לפני`;
}

export function clean(raw: any, base: Settings = DEF): Settings {
	const o: any = { ...base }, r = raw && typeof raw === "object" ? raw : {};
	for (const k of ["events", "near", "over", "rec", "morning", "tasks", "weekly", "monthly", "show", "h24"]) if (typeof r[k] === "boolean") o[k] = r[k];
	for (const k of ["morningAt", "weeklyAt", "monthlyAt", "qFrom", "qTo"]) if (/^([01]\d|2[0-3]):[0-5]\d$/.test(r[k])) o[k] = r[k];
	const l = reminderOf(r.lead ?? null);
	if (l !== null && l >= 0) o.lead = l;
	if (Number.isInteger(r.pct) && r.pct >= 1 && r.pct <= 99) o.pct = r.pct;
	if (Number.isInteger(r.weeklyDay) && r.weeklyDay >= 0 && r.weeklyDay <= 6) o.weeklyDay = r.weeklyDay;
	if (["₪", "$", "€", "£"].includes(r.cur)) o.cur = r.cur;
	return o;
}
const isQuiet = (s: Settings, t: string) => s.qFrom <= s.qTo ? t >= s.qFrom && t < s.qTo : t >= s.qFrom || t < s.qTo;
// an hour inside the quiet hours moves to their end
const awake = (s: Settings, t: string) => isQuiet(s, t) ? s.qTo : t;

export function notify(h: Helpers) {
	const sum = (s: Settings, n: number) => `${h.r2(n).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${s.cur}`;
	const clock = (s: Settings, t: string) => s.h24 ? t : `${+t.slice(0, 2) % 12 || 12}:${t.slice(3)} ${+t.slice(0, 2) < 12 ? "AM" : "PM"}`;

	// ---------- 1. events ----------
	// "a day before" is the same hour on the day before, also when the clock changes in between
	const dueOf = (start: number, lead: number) => {
		if (lead !== DAY) return start - lead * MIN;
		const p = h.local(start);
		return h.at(h.addDays(p.date, -1), p.hhmm);
	};
	function when(s: Settings, start: number, now: number) {
		const m = Math.ceil((start - now) / MIN), p = h.local(start), today = h.local(now).date;
		if (m <= 0) return "עכשיו";
		if (m === 1) return "בעוד דקה";
		if (m === 60) return "בעוד שעה";
		if (m === 120) return "בעוד שעתיים";
		if (m < 60) return `בעוד ${m} דקות`;
		if (m < 120) return `בעוד שעה ו-${m - 60} דקות`;
		return `${p.date === today ? "היום" : "מחר"} ב-${clock(s, p.hhmm)}`;
	}
	function eventNotes(s: Settings, meta: any, list: any[], now: number) {
		const out: (Note & { due: number; prefix: string })[] = [];
		for (const e of list) {
			const start = Date.parse(e.start_at), own = reminderOf(e.reminder ?? null);
			if (own === -1 || h.allDay(e)) continue;
			let lead = own ?? s.lead, due = dueOf(start, lead);
			// the default was changed after the new time had passed: the old default still counts for this event
			if (own === null && meta.def && due < meta.def.at) { lead = meta.def.prev; due = dueOf(start, lead); if (due < meta.def.at) continue; }
			const end = lead === 0 ? start + 5 * MIN : start;
			if (now < due || now >= end) continue;
			if (due < (meta.since?.events ?? 0)) continue; // from before the notifications were turned on
			if (e.created_at && Date.parse(e.created_at) > due + 2 * MIN) continue; // it was added after its reminder time
			const p = h.local(start), prefix = `ev:${e.id}:${new Date(start).toISOString()}:`;
			out.push({
				keys: [prefix + lead], prefix, due, title: `${when(s, start, now)}: ${name(e.title)}`,
				body: clock(s, p.hhmm) + (e.location ? ` · ${name(e.location)}` : ""), go: "cal", date: p.date,
				ttl: Math.max(end - now, 0) / 1000, urgent: true,
			});
		}
		return out;
	}

	// ---------- 2. budget ----------
	// one mark for the chosen percent and one for the cap. The percent is part of its mark, so a new percent is a new notification
	function budgetMarks(s: Settings, state: any, now: number) {
		const month = h.local(now).date.slice(0, 7), saved = !!state?.months?.[month];
		if (!Object.keys(state?.months ?? {}).length) return [];
		return h.open(state, now).months[month].cats.filter((c: any) => c.cap > 0).map((c: any) => {
			// by name and by id: a new name in the middle of the month, or a month that is not opened yet, do not send again
			const key = (l: string) => [`cap:${month}:${h.plain(c.name)}:${l}`, ...(saved ? [`cap:${month}:#${c.id}:${l}`] : [])];
			return { c, near: c.amount >= h.r2(c.cap * s.pct / 100) ? key("p" + s.pct) : null, over: c.amount > c.cap ? key("over") : null };
		});
	}
	function budgetNotes(s: Settings, state: any, now: number): Note[] {
		const out: Note[] = [];
		for (const { c, near, over } of budgetMarks(s, state, now)) {
			// straight over the cap is one notification: about the cap, or about the percent when the other one is off
			const cap = s.over && over, keys = cap || (s.near && near);
			if (!keys) continue;
			const n = name(c.name, 40), left = h.r2(c.cap - c.amount), of = `${sum(s, c.amount)} מתוך ${sum(s, c.cap)}`;
			out.push({
				keys, ...(cap && s.near && near ? { also: near } : {}), go: "exp", ttl: 6 * 3600,
				...(s.show ? {
					title: cap ? `עברת את התקרה של ${n}` : `ניצלת ${Math.max(s.pct, Math.floor(c.amount / c.cap * 100))}% מהתקרה של ${n}`,
					body: left < 0 ? `${of}, ${sum(s, -left)} מעל התקרה.` : `${of}. ${left ? `נשארו ${sum(s, left)} החודש.` : "הגעת לתקרה."}`,
				} : { title: `כדאי לבדוק את התקציב של ${n}`, body: over ? "הוא עבר את התקרה החודשית." : "הוא הגיע לסף שבחרת." }),
			});
		}
		return out;
	}
	// what is already true now is marked as sent, so turning a notification on never tells about the past
	async function baseline(s: Settings, now = Date.now(), which = { near: true, over: true }) {
		const keys = budgetMarks(s, (await h.load())?.state, now).flatMap((m: any) => [...(which.near && m.near || []), ...(which.over && m.over || [])]);
		if (keys.length) fail((await sb.rpc("push_claim", { p_keys: keys, p_at: new Date(now).toISOString() })).error);
	}

	// ---------- 3. a recurring expense, the day before ----------
	function recNotes(s: Settings, state: any, now: number): Note[] {
		const today = h.local(now).date, tomorrow = h.addDays(today, 1);
		return h.recurring(state, now).filter((x) => x.next_charge === tomorrow).map((x) => ({
			keys: [`rec:${x.id}:${tomorrow}`], title: `מחר יורד ${name(x.name, 40)}${s.show ? `, ${sum(s, x.amount)}` : ""}`,
			body: `הוצאה קבועה · ${name(x.category, 40)}`, go: "exp", ttl: (h.at(tomorrow, "00:00") - now) / 1000,
		}));
	}

	// ---------- 4. the morning summary ----------
	async function morningNote(s: Settings, state: any, now: number): Promise<Note[]> {
		const { date: today, hhmm } = h.local(now), dayEnd = h.at(h.addDays(today, 1), "00:00");
		const list = await h.events(h.at(h.addDays(today, -31), "00:00"), dayEnd - 1); // from a month back, for an all-day event of several days
		const timed: string[] = [], whole: string[] = [];
		for (const e of list) {
			const start = Date.parse(e.start_at), p = h.local(start);
			if (h.allDay(e)) {
				const last = e.end_at ? h.local(Math.max(start, Date.parse(e.end_at) - 1)).date : p.date;
				if (p.date <= today && today <= last) whole.push(`${name(e.title, 40)} (כל היום)`);
			} else if (p.date === today && start >= now) timed.push(`${clock(s, p.hhmm)} ${name(e.title, 40)}`);
		}
		const all = [...timed, ...whole], n = all.length;
		const lines = [!n ? "אין אירועים היום." : `${n === 1 ? "אירוע אחד היום" : `${n} אירועים היום`}: ${all.slice(0, 5).join(", ")}${n > 5 ? ` ועוד ${n - 5}` : ""}.`];
		const todo = s.tasks ? await h.tasks.forToday(now) : null;
		for (const [l, one, many] of todo ? [[todo.today, "משימה אחת להיום", "משימות להיום"], [todo.late, "משימה אחת באיחור", "משימות באיחור"]] as const : [])
			if (l.length) lines.push(`${l.length === 1 ? one : `${l.length} ${many}`}: ${l.slice(0, 3).map((t) => name(t.title, 40)).join(", ")}${l.length > 3 ? ` ועוד ${l.length - 3}` : ""}.`);
		if (Object.keys(state?.months ?? {}).length) {
			const m = h.money(h.open(state, now), today);
			if (!s.show) { if (m.kind === "over") lines.push("כדאי לבדוק את התקציב החודשי."); }
			else if (m.kind === "over") lines.push(`החודש עברת את התקציב ב-${sum(s, m.amount)}.`);
			else if (m.kind === "left") lines.push(`אפשר להוציא היום ${sum(s, m.amount)}.`);
			else if (m.amount) lines.push(`הוצאת ${sum(s, m.amount)} החודש.`);
		}
		return [{ keys: [`morning:${today}`], title: hhmm < "12:00" ? "בוקר טוב" : "התקציר להיום", body: lines.join("\n"), go: "home", ttl: 3 * 3600 }];
	}

	// ---------- 5. the weekly and the monthly summary. The numbers come from summary.ts ----------
	const weekday = (date: string) => new Date(date + "T12:00:00Z").getUTCDay();
	// `day` is the day it was meant for: on a Saturday the week that ends now, on another day the last one that ended
	const weekOf = (day: string) => h.addDays(day, weekday(day) === 6 ? -6 : -weekday(day) - 7);
	const monthBefore = (day: string) => h.addDays(day.slice(0, 7) + "-01", -1).slice(0, 7);
	// a period that ended before this notification was turned on is not news
	const ended = (day: string, since = 0) => h.at(day, "00:00") >= since;
	async function weekNote(s: Settings, _state: any, now: number, day: string, since?: number): Promise<Note[]> {
		const period = weekOf(day);
		if (!ended(h.addDays(period, 7), since)) return [];
		const d = await h.summary("week", period, now);
		if (d.error) return [];
		const p = d.pace, lines = [!d.spent ? "לא נרשמו הוצאות השבוע." : `הוצאת ${sum(s, d.spent)}${d.top ? `, הכי הרבה על ${name(d.top.name, 40)}` : ""}.`];
		if (p.kind === "ok") lines.push(p.days ? `הקצב מתאים לתקציב: בערך ${sum(s, p.per_day)} ליום עד סוף החודש.` : "החודש נגמר בתוך התקציב.");
		else if (p.kind === "fast") lines.push(`הקצב קצת מהיר: נשארו בערך ${sum(s, p.per_day)} ליום עד סוף החודש.`);
		else if (p.kind === "over") lines.push(`החודש עברת את התקציב ב-${sum(s, p.amount)}.`);
		if (d.tasks_done) lines.push(d.tasks_done === 1 ? "בוצעה משימה אחת." : `בוצעו ${d.tasks_done} משימות.`);
		return [{ keys: [`week:${period}`], title: "הסיכום השבועי מוכן", body: s.show ? lines.join("\n") : "אפשר לפתוח ולראות איך עבר השבוע.", go: "week", date: period, ttl: 12 * 3600 }];
	}
	async function monthNote(s: Settings, _state: any, now: number, day: string, since?: number): Promise<Note[]> {
		const period = monthBefore(day);
		if (period !== ASKED && !ended(day.slice(0, 7) + "-01", since)) return [];
		const d = await h.summary("month", period, now);
		if (d.error) return [];
		const lines = [`${d.in ? `נכנסו ${sum(s, d.in)}, יצאו` : "יצאו"} ${sum(s, d.out)}${d.saved > 0 ? `, נחסכו ${sum(s, d.saved)}` : ""}.`];
		if (d.left !== null) lines.push(d.left < 0 ? `יצאו ${sum(s, -d.left)} יותר ממה שנכנס.` : `נשארו ${sum(s, d.left)}.`);
		return [{ keys: [`month:${period}`], title: `הסיכום של ${monthName(period)} מוכן`, body: s.show ? lines.join("\n") : "אפשר לפתוח ולראות איך עבר החודש.", go: "month", date: period, ttl: 24 * 3600 }];
	}

	// ---------- 6. what Claude wrote. It has no switch: this is how a write that nobody asked for is noticed ----------
	function claudeNote(s: Settings, l: LogRow[], now: number): Note {
		const say = (r: LogRow) => { const w = r.what as any; return name(w.name ?? w.title, 40) + (w.type === "expense" && s.show ? `, ${sum(s, w.amount)}` : ""); };
		const verb = (r: LogRow) => r.ok === null ? "Claude ניסה להוסיף" : r.kind === "undo" ? "Claude ביטל" : r.kind === "tick" ? "Claude סימן כבוצע" : "Claude הוסיף";
		const base = { keys: l.map((r) => `claude:${r.id}`), ttl: 12 * 3600 }, r = l[0];
		if (l.length > 1) return { ...base, title: `Claude עשה ${l.length} פעולות`, body: l.slice(0, 5).map((r) => `${verb(r).slice(7)}: ${say(r)}`).join("\n") + (l.length > 5 ? `\nועוד ${l.length - 5}` : ""), go: "home" };
		const w = r.what as any, p = w.type === "event" ? h.local(Date.parse(w.start_at)) : null, today = h.local(now).date;
		const day = (d: string) => d === today ? "היום" : `${d.slice(8)}.${d.slice(5, 7)}`;
		return {
			...base, title: `${verb(r)}: ${say(r)}`, go: r.kind === "expense" ? "exp" : r.kind === "event" || r.kind === "task" ? "cal" : "home", ...(r.kind === "event" && p ? { date: p.date } : {}),
			body: r.ok === null ? "לא הצלחתי לוודא אם זה נשמר. כדאי לבדוק." : r.kind === "undo" ? "הדבר האחרון ש-Claude עשה בוטל." : p ? `אירוע · ${day(p.date)}${p.hhmm === "00:00" ? "" : ` ${clock(s, p.hhmm)}`}` : w.type === "expense" ? "הוצאה" : `משימה${w.type === "task" && w.due ? ` · ${day(w.due)}` : ""}`,
		};
	}

	// Notifications that have an hour. `on` picks the day. Each one is built only while its hour is open, and `keys` makes sure it is sent once.
	// With `on`, an hour late in the evening that falls in the quiet hours moves to the next morning and not back to the morning of the same day
	type Timed = {
		type: "rec" | "morning" | "weekly" | "monthly"; at: (s: Settings) => string; late: number; on?: (s: Settings, date: string) => boolean;
		make: (s: Settings, state: any, now: number, day: string, since?: number) => Note[] | Promise<Note[]>;
	};
	const TIMED: Timed[] = [
		{ type: "rec", at: () => REC_AT, late: DAY, make: recNotes },
		{ type: "morning", at: (s) => s.morningAt, late: LATE, make: morningNote },
		{ type: "weekly", at: (s) => s.weeklyAt, late: 12 * 60, on: (s, d) => weekday(d) === s.weeklyDay, make: weekNote },
		{ type: "monthly", at: (s) => s.monthlyAt, late: DAY, on: (_s, d) => d.endsWith("-01"), make: monthNote },
	];

	// the day whose hour is open now, or nothing
	function openDay(t: Timed, s: Settings, now: number, since: number): string | undefined {
		const today = h.local(now).date, want = t.at(s);
		return (t.on ? [today, h.addDays(today, -1)] : [today]).filter((d) => !t.on || t.on(s, d)).find((d) => {
			const next = !!t.on && isQuiet(s, want) && want >= s.qTo, due = h.at(next ? h.addDays(d, 1) : d, awake(s, want));
			return now >= due && now < due + t.late * MIN && (due >= since || t.type === "monthly" && monthBefore(d) === ASKED);
		});
	}

	// ---------- settings ----------
	async function row() {
		const { data, error } = await sb.from("notify_settings").select("settings,meta,seen,updated_at").eq("user_id", USER).maybeSingle();
		fail(error);
		return { s: clean(data?.settings), meta: (data?.meta ?? {}) as any, seen: data?.seen as string | null, updated: data?.updated_at as string | undefined };
	}
	async function store(s: Settings, meta: any) {
		fail((await sb.from("notify_settings").upsert({ user_id: USER, settings: s, meta, seen: null, updated_at: new Date().toISOString() })).error);
	}
	async function getSub() {
		const { data, error } = await sb.from("push_subscriptions").select("device,endpoint,p256dh,auth").eq("user_id", USER).maybeSingle();
		fail(error);
		return data as (Sub & { device: string }) | null;
	}
	async function save(raw: any, now = Date.now()) {
		const r = await row(), s = clean(raw, r.s), meta = { ...r.meta, since: { ...r.meta.since } };
		// only the mark that changed: a crossing that still waits for the end of the quiet hours is not lost
		const which = { near: s.near && (!r.s.near || s.pct !== r.s.pct), over: s.over && !r.s.over };
		if (which.near || which.over) await baseline(s, now, which);
		for (const k of KINDS) if (s[k] && !r.s[k]) meta.since[k] = now;
		if (s.lead !== r.s.lead) meta.def = { prev: r.s.lead, at: now };
		await store(s, meta);
		return s;
	}
	async function info(device: any) {
		const [r, sub, key] = await Promise.all([row(), getSub(), publicKey()]);
		return { settings: r.s, key, active: !!sub && sub.device === device, other: !!sub && sub.device !== device };
	}

	// ---------- actions of the app ----------
	async function action(b: any): Promise<any> {
		const device = clip(b.device, 60), now = Date.now();
		switch (b.action) {
			case "notify_info": break;
			case "notify_save": await save(b.settings, now); break;
			case "notify_enable": {
				const sub = readSub(b.sub);
				if (!sub || !device) return { error: "הרישום להתראות לא תקין" };
				const s = clean(b.settings, (await row()).s);
				await baseline(s, now);
				await store(s, { since: { ...Object.fromEntries(KINDS.map((k) => [k, now])), on: now } });
				fail((await sb.from("push_subscriptions").upsert({ user_id: USER, device, ...sub, created_at: new Date(now).toISOString() })).error);
				break;
			}
			// on every open: puts back a subscription that was dropped. It never takes over from another device
			case "notify_sync": {
				const sub = readSub(b.sub), cur = await getSub();
				if (sub && device && (!cur || cur.device === device && cur.endpoint !== sub.endpoint)) fail((await sb.from("push_subscriptions").upsert({ user_id: USER, device, ...sub })).error);
				const r = await row(), s = clean(b.settings, r.s);
				if (s.cur !== r.s.cur || s.h24 !== r.s.h24) await store({ ...r.s, cur: s.cur, h24: s.h24 }, r.meta);
				break;
			}
			case "notify_disable":
				fail((await sb.from("push_subscriptions").delete().eq("user_id", USER).eq("device", device)).error);
				break;
			case "notify_test": {
				const sub = await getSub();
				if (!sub || sub.device !== device) return { error: "ההתראות לא פעילות במכשיר הזה" };
				return await test(sub);
			}
			default: return { error: "פעולה לא מוכרת" };
		}
		return await info(device);
	}
	// the button in the profile and the bot. "sent" only when the push service accepted the message
	async function test(sub: Sub): Promise<{ sent: true } | { error: string }> {
		const r = await send(sub, { title: "ההתראות עובדות", body: "ככה תיראה התראה מ-Orion.", go: "home", tag: "test" }, 300, true);
		if (r === "gone") { await drop(sub); return { error: "הרישום פג. סגור ופתח את האפליקציה ונסה שוב" }; }
		return r === "ok" ? { sent: true } : { error: "שירות ההתראות של אפל לא קיבל את ההודעה. נסה שוב בעוד דקה" };
	}
	const drop = (sub: Sub) => sb.from("push_subscriptions").delete().eq("user_id", USER).eq("endpoint", sub.endpoint);

	// ---------- the bot ----------
	// The bot does not know which phone it talks to, so a test goes to the registered one. Turning a phone on or off stays in the profile
	async function bot(a: any): Promise<any> {
		const sub = await getSub(), off = "ההתראות לא פעילות באף מכשיר. מפעילים אותן רק באפליקציה: פרופיל ← כרטיס \"התראות\" ← הפעל התראות";
		const view = (s: Settings) => ({
			active_on_a_phone: !!sub, ...(sub ? {} : { note: off }),
			settings: { ...Object.fromEntries(Object.entries(BOT).map(([k, f]) => [k, s[f]])), default_reminder: leadText(s.lead) },
		});
		if (a.action === "test") return sub ? await test(sub) : { error: off };
		if (a.action === "get") return view((await row()).s);
		if (a.action !== "update") return { error: "action צריך להיות get, update או test" };
		const want: any = {};
		for (const [k, f] of Object.entries(BOT)) if (a[k] != null) want[f] = /At$|^q/.test(f) ? String(a[k]).trim().replace(/^\d:/, "0$&") : a[k] === "true" ? true : a[k] === "false" ? false : a[k]; // the model sometimes sends a switch as a word
		if (!Object.keys(want).length) return { error: "לא נשלחה אף הגדרה לשינוי" };
		// all or nothing: a value that the profile would not accept changes nothing
		const s: any = clean(want), bad = Object.keys(BOT).filter((k) => BOT[k] in want && s[BOT[k]] !== want[BOT[k]]);
		if (bad.length) return { error: `ערך לא תקין: ${bad.join(", ")}. שום הגדרה לא השתנתה. אחוז: מספר שלם מ-1 עד 99. זמן לפני אירוע: 0 עד 1440 דקות. יום בשבוע: 0 (ראשון) עד 6 (שבת). שעה: HH:MM. מתג: true או false` };
		return { updated: Object.keys(BOT).filter((k) => BOT[k] in want), ...view(await save(want)) };
	}

	// ---------- the check of every minute ----------
	async function tick(now = Date.now()) {
		const sub = await getSub();
		if (!sub) return { sent: 0 };
		const r = await row(), s = r.s, { date: today, hhmm } = h.local(now);
		let sent = 0, open = true, again = false;

		async function deliver(n: Note) {
			if (!open) return;
			const at = new Date(now).toISOString(), claim = await sb.rpc("push_claim", { p_keys: n.keys, p_at: at });
			fail(claim.error);
			if (claim.data !== true) return; // it was sent already, or another check is sending it right now
			const res = await send(sub!, { title: n.title, body: n.body, go: n.go, date: n.date, tag: n.keys[0] }, n.ttl, !!n.urgent);
			if (res === "gone" || res === "retry") { // surely not delivered: a later check may send it
				again = true;
				fail((await sb.from("push_sent").delete().in("key", n.keys)).error);
				if (res === "gone") { open = false; await drop(sub!); }
				return;
			}
			if (res === "ok") sent++;
			if (n.also) fail((await sb.rpc("push_claim", { p_keys: n.also, p_at: at })).error);
		}

		if (s.events) {
			// up to 25 hours and a bit ahead: "a day before" on the day the clock changes
			for (const n of eventNotes(s, r.meta, await h.events(now - 6 * MIN, now + 25 * 60 * MIN + 2 * MIN), now)) {
				const { data, error } = await sb.from("push_sent").select("key").like("key", n.prefix + "%").gte("sent_at", new Date(n.due).toISOString()).limit(1);
				fail(error);
				if (!data!.length) await deliver(n); // otherwise this occurrence had a reminder already, with another lead time
			}
		}
		// an hour that was asked for a task: also in the quiet hours, and it has no switch of its own
		for (const t of await h.tasks.reminders(now, r.meta.since?.on ?? 0)) {
			const at = Date.parse(t.remind_at!), day = t.due && t.due < today ? "המשימה באיחור" : t.due && t.due > today ? `לביצוע עד ${t.due.slice(8)}.${t.due.slice(5, 7)}` : "משימה להיום";
			if (await h.tasks.still(t)) await deliver({ keys: [`task:${t.id}:${new Date(at).toISOString()}`], title: `תזכורת: ${name(t.title)}`, body: t.notes ? name(t.notes, 120) : day, go: "task", date: t.id, ttl: 6 * 3600, urgent: true });
		}
		if (isQuiet(s, hhmm)) return { sent };

		try { // a problem here does not stop the other notifications
			const l = await h.claude.news(now, r.meta.since?.on ?? 0);
			if (l.length) {
				const before = again;
				await deliver(claudeNote(s, l, now));
				if (again === before) await h.claude.told(l.map((x) => x.id), now); // otherwise a later check sends it
			}
		} catch (e) { console.error("claude notes", (e as Error).message); }

		// money: the expenses are read again only when something changed, a new day started or an hour opened
		const since = (t: Timed) => r.meta.since?.[t.type] ?? 0;
		const hours = TIMED.filter((t) => s[t.type]).map((t) => ({ ...t, day: openDay(t, s, now, since(t))! })).filter((t) => t.day);
		if (!s.near && !s.over && !hours.length) return { sent };
		const sig = (v: number) => [today, v, ...hours.map((t) => t.type)].join("|");
		if (sig(await h.version()) === r.seen) return { sent };
		const data = await h.load(), state = data?.state;
		for (const t of hours) for (const n of await t.make(s, state, now, t.day, since(t))) await deliver(n);
		for (const n of budgetNotes(s, state, now)) await deliver(n);
		if (!again && r.updated) fail((await sb.from("notify_settings").update({ seen: sig(data?.version ?? 0) }).eq("user_id", USER).eq("updated_at", r.updated)).error);
		return { sent };
	}

	// after a restore or an import: the settings come back, and budgets that came back over their mark are not news
	async function restored(settings: any) {
		if (settings) await save(settings);
		await baseline((await row()).s);
	}

	return { action, bot, tick, restored };
}
