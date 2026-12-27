// The calendar, the expenses and everything that works on them. Nothing here answers a request by itself:
// index.ts is the server of the app and of the shortcut, and ../claude is the separate server of Claude.
import { sb } from "./config.ts";
import { clip } from "./tools.ts";
import { recurring } from "./recurring.ts";
import { leadText, notify, reminderOf } from "./notify.ts";
import { potSnap, potTrack, summaries } from "./summary.ts";
import { quick } from "./quick.ts";
import { claudeNews, claudeTold } from "./claude.ts";
import { search } from "./search.ts";
import { tasks } from "./tasks.ts";
import { backup } from "./store.ts";
import * as MON from "./money.js";

export const USER = "me";

// ---------- expenses state (same JSON the expenses tab uses) ----------
export const r2 = MON.r2;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const defCats = () => ["מזון|🛒", "תחבורה|🚗", "חשבונות|💡", "בילויים|🎉", "בריאות|💊"].map((x) => {
	const [name, icon] = x.split("|");
	return { id: uid(), name, icon, amount: 0 };
});
const newMonth = () => ({ salaryName: "משכורת", salary: 0, cats: defCats(), seps: [{ id: "poker", name: "פוקר", icon: "♠️", amount: 0 }], log: [] as any[] });
// total money = bank + bit + cash. If only the total changed, the difference goes to the bank
const ACC: Record<string, string> = { bank: "בנק", bit: "ביט", cash: "מזומן" };
function fixWallet(w: any) {
	const p = w.parts = { bank: 0, bit: 0, cash: 0, ...(w.parts ?? {}) };
	p.bank = r2(p.bank + (w.amount || 0) - (p.bank + p.bit + p.cash));
}
function accOf(v: any): string | null {
	const q = String(v ?? "").trim().toLowerCase();
	if (!q) return "bank";
	return ACC[q] ? q : Object.keys(ACC).find((k) => ACC[k] === q) ?? null;
}
const badAcc = { error: "מקום הכסף צריך להיות bank, bit או cash" };
const pay = MON.pay;
const moneyNow = (S: any) => S.wallet.on ? { total_money: S.wallet.amount, money_by_place: S.wallet.parts } : {};
// deno-lint-ignore no-explicit-any
export function norm(s: any) {
	s.wallet = s.wallet ?? { on: false, amount: 0 };
	s.months = s.months ?? {};
	for (const m of Object.values(s.months) as any[]) {
		if (!m.seps) {
			m.seps = [{ id: "poker", name: "פוקר", icon: "♠️", amount: m.poker || 0 }];
			delete m.poker;
			(m.log ?? []).forEach((e: any) => { if (e.type === "poker") { e.type = "sep"; e.sepId = "poker"; } });
		}
		m.log = m.log ?? [];
		m.cats = m.cats ?? [];
	}
	fixWallet(s.wallet);
	return MON.normIn(s, monthKey(HOME_TZ));
}
export const monthKey = (tz: string) => new Date().toLocaleDateString("en-CA", { timeZone: tz }).slice(0, 7);
function getMonth(S: any, key: string, past = false) {
	if (!S.months[key]) {
		const ks = Object.keys(S.months).sort();
		const prev = S.months[((past && ks.filter((k) => k < key).pop()) || ks.pop()) as string];
		const n = newMonth();
		if (prev) {
			n.cats = prev.cats.map((c: any) => ({ id: uid(), name: c.name, icon: c.icon, amount: 0, cap: c.cap, wk: c.wk }));
			n.seps = prev.seps.map((x: any) => ({ id: x.id, name: x.name, icon: x.icon, amount: 0, hidden: x.hidden }));
			n.salary = prev.salary; n.salaryName = prev.salaryName;
			(n as any).salIn = 0; // it is expected, and counts only when it comes in
		}
		S.months[key] = n;
		if (!past) S.cur = key;
	}
	return S.months[key];
}
// ---------- money that came in, savings and what is left: money.js, the same file the expenses screen uses ----------
const waitOf = (S: any, k: string) => k >= monthKey(HOME_TZ) ? REC.pending(S, k).total : 0; // in a month that is over nothing is waiting any more
const leftOf = (S: any, k: string, wait = waitOf(S, k)) => MON.monthLeft(S, k, wait);
const cameIn = (m: any) => MON.listIn(m).map((e: any) => ({
	id: e.id, name: e.name, kind: MON.KINDS[e.kind][0], amount: e.amount, ...(e.came ? { date: e.date ?? "לא ידוע", ...(e.acc ? { account: ACC[e.acc] } : {}) } : { note: "עוד לא נכנסה, ולכן לא נספרת" }),
}));
const potsNow = (S: any) => (S.pots ?? []).map((x: any) => ({ name: x.name, saved: x.saved }));
function week(S: any, tz: string) {
	const m = S.months[monthKey(tz)];
	const cs = (m?.cats ?? []).filter((c: any) => c.wk && c.cap > 0);
	if (!cs.length) return undefined;
	const today = localParts(Date.now(), tz).date;
	const from = zoned(addDays(today, -new Date(today + "T12:00:00Z").getUTCDay()), "00:00", tz);
	const names = cs.map((c: any) => c.name);
	let sp = 0;
	for (const x of Object.values(S.months) as any[]) for (const e of x.log) if (e.type === "cat" && e.ts >= from && names.includes(e.name)) sp += e.amount;
	const cap = cs.reduce((a: number, c: any) => a + c.cap, 0), wk = Math.round(cap * 7 / 30.4 / 5) * 5;
	const mo = r2(cap - cs.reduce((a: number, c: any) => a + c.amount, 0));
	return { categories: names, weekly_allowance: wk, spent_this_week: r2(sp), left_in_monthly_caps: mo, left_this_week: r2(Math.min(wk - sp, mo)) };
}
const capInfo = (c: any) => c.cap > 0 ? { cap: c.cap, left_to_cap: r2(c.cap - c.amount), status: c.amount > c.cap ? "over" : c.amount >= c.cap * 0.8 ? "near" : "ok" } : {};
export async function getRow(id = USER) {
	const { data } = await sb.from("app_state").select("state,version").eq("user_id", id).maybeSingle();
	return data as { state: any; version: number } | null;
}
// load -> change -> save with version check (retries on conflict)
async function mutate(tz: string, fn: (S: any) => any) {
	for (let i = 0; i < 4; i++) {
		const row = await getRow();
		const S = norm(row?.state ?? { cur: monthKey(tz), theme: "auto", months: {} }), pots = potSnap(S);
		const out = fn(S);
		if (out?.error || out?.unchanged) return out;
		potTrack(pots, S, monthKey(HOME_TZ)); // a deposit by hand has no other record
		if (!row) {
			const { error } = await sb.from("app_state").insert({ user_id: USER, state: S, version: 1 });
			if (!error) return out;
			continue;
		}
		const { data, error } = await sb.from("app_state")
			.update({ state: S, version: row.version + 1, updated_at: new Date().toISOString() })
			.eq("user_id", USER).eq("version", row.version).select("version");
		if (!error && data && data.length) return out;
	}
	return { error: "השמירה נכשלה בגלל התנגשות, נסה שוב." };
}
export const plain = (v: any) => String(v ?? "").replace(/["'״׳“”’]/g, "").trim().toLowerCase(); // בית"ר = בית״ר = ביתר
const find = (arr: any[], name: string) => {
	const q = plain(name);
	if (!q) return undefined;
	return arr.find((x) => plain(x.name) === q) ??
		arr.find((x) => plain(x.name).includes(q) || q.includes(plain(x.name)));
};
const summary = (S: any, key: string, tz: string) => {
	const m = S.months[key];
	if (!m) return { month: key, note: "אין נתונים לחודש הזה" };
	const wait = key >= monthKey(HOME_TZ) ? REC.pending(S, key) : null, x = leftOf(S, key, wait?.total ?? 0), sw = MON.flags(S, key);
	return {
		month: key, total_spent: x.out,
		...(x.left === null ? { no_money_came_in_yet: true } : { left_this_month: x.left }),
		how_left_is_counted: { came_in: x.in, spent: x.out, savings: x.save, recurring_not_charged_yet: x.wait },
		money_that_came_in: { total: x.all, list: cameIn(m), ...(x.apart ? { not_counted_in_budget: x.apart } : {}), settings: { other_money_in_budget: sw.budget, other_money_to_savings: sw.save } },
		...(wait?.total ? { recurring_not_charged_yet: { total: wait.total, list: wait.list } } : {}),
		categories: m.cats.map((c: any) => ({ name: c.name, amount: c.amount, ...capInfo(c) })),
		separate_from_budget: m.seps.map((x: any) => ({ name: x.name, balance: x.amount, shown: !x.hidden })),
		total_money: S.wallet.on ? S.wallet.amount : "לא מוגדר (לא מוצג באפליקציה)",
		...(S.wallet.on ? { money_by_place: S.wallet.parts } : {}),
		...(key === monthKey(tz) ? { this_week: week(S, tz) } : {}),
		...(S.plan && S.pots ? {
			savings: {
				rule: `${S.plan.base} בסיס + ${S.plan.pct}% מכל שקל מעל ${S.plan.thr}, החל מחודש ${S.plan.start}`,
				...(MON.planOn(S, key) ? { savings_this_month: x.save } : {}),
				pots: S.pots.map((x: any) => ({ name: x.name, saved: x.saved, goal: x.goal || undefined, due: x.due || undefined, share_percent: x.share })),
			},
		} : {}),
	};
};



// ---------- should I buy it? all the numbers are worked out here, the model only explains them ----------
function checkPurchase(S: any, a: any, tz: string, nowMs = Date.now()) {
	const today = localParts(nowMs, tz).date, key = today.slice(0, 7), day = +today.slice(8);
	const dim = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate(), rest = dim - day; // full days after today
	const m = S.months[key];
	if (!m) return { error: "אין עדיין נתונים לחודש הזה" };
	const c = find(m.cats, a.category);
	if (!c) return { error: `קטגוריה "${a.category}" לא קיימת. הקיימות: ${m.cats.map((x: any) => x.name).join(", ")}. בחר את המתאימה ביותר, ואם אין כזאת שאל את המשתמש.` };
	const price = typeof a.price === "number" && a.price > 0 ? r2(a.price) : null;
	const alt = typeof a.alternative_price === "number" && a.alternative_price > 0 ? r2(a.alternative_price) : 0;
	const cap = c.cap > 0 ? c.cap : 0, total = r2(m.cats.reduce((x: number, y: any) => x + y.amount, 0));
	const reasons: string[] = [];
	let level = 0; // 0 fine, 1 think twice, 2 better not
	const hit = (l: number, t: string) => { level = Math.max(level, l); reasons.push(t); };
	const soon = (n: number) => n ? `, כולל ${n} של הוצאות קבועות שעוד לא ירדו` : "";
	const limits: number[] = []; // the highest price that still fits each rule

	// recurring expenses that were not charged yet are money that is already taken
	const wait = REC.pending(S, key), waitCat = wait.inCategory(c), used = r2(c.amount + waitCat);
	const fixed = r2(waitCat + m.log.filter((e: any) => e.rec && e.catId === c.id).reduce((x: number, e: any) => x + e.amount, 0));

	// 1. the monthly cap of the category: it must not be reached. The daily pace is only about what is not recurring
	const perDay = Math.max(0, cap - fixed) / dim;
	if (cap) {
		const left = r2(cap - used), after = r2(used + (price ?? 0));
		limits.push(left - 1, left - perDay * 0.5 * rest);
		if (left <= 0) hit(2, `התקרה של ${c.name} כבר נוצלה: ${used} מתוך ${cap}${soon(waitCat)}`);
		else if (price && after >= cap) hit(2, `הקנייה תביא את ${c.name} ל-${after} מתוך תקרה של ${cap}${soon(waitCat)}`);
		else if (price && rest > 0) {
			const d = (cap - after) / rest;
			if (d < perDay * 0.5) hit(2, `אחרי הקנייה יישארו רק ${r2(cap - after)} ל-${rest} ימים (${r2(d)} ליום, לעומת ${r2(perDay)} ליום בתכנון)`);
			else if (d < perDay * 0.85) hit(1, `הקצב קצת מהיר: אחרי הקנייה יישארו ${r2(cap - after)} ל-${rest} ימים`);
		}
	}
	// 2. the weekly allowance
	const w: any = c.wk ? week(S, tz) : undefined;
	if (w) {
		limits.push(w.left_this_week);
		if (w.left_this_week <= 0) hit(2, `התקציב השבועי נוצל (${w.spent_this_week} מתוך ${w.weekly_allowance}). הוא מתחדש ביום ראשון`);
		else if (price && price > w.left_this_week) hit(2, `נשארו השבוע ${w.left_this_week}, והמחיר ${price}`);
	}
	// 3. the whole month, after savings
	const all = leftOf(S, key, wait.total), save = all.save, budget = r2(all.in - save), leftAll = all.left ?? 0;
	if (all.left !== null) {
		if (leftAll <= 0) hit(1, `סך ההוצאות החודש (${r2(total + wait.total)}${soon(wait.total)}) כבר מעל מה שתוכנן (${budget}${save ? " אחרי חיסכון" : ""})`);
		else {
			limits.push(leftAll);
			if (price && price > leftAll) hit(2, `נשארו החודש ${leftAll} להוצאות בכללי, והמחיר ${price}`);
			else if (price && price > leftAll * 0.5 && rest > 5) hit(1, `הקנייה לוקחת יותר מחצי ממה שנשאר לכל החודש (${leftAll})`);
		}
	}
	// 4. money that is really free: the savings pots are part of the total, but they are not for spending
	let free: number | undefined;
	if (S.wallet.on) {
		free = r2(S.wallet.amount - (S.pots ?? []).reduce((x: number, y: any) => x + (y.saved || 0), 0) - wait.total);
		limits.push(free);
		if (free <= 0) hit(2, wait.total ? "כל הכסף שיש כרגע שייך לקופות החיסכון או להוצאות קבועות שעוד לא ירדו" : "כל הכסף שיש כרגע שייך לקופות החיסכון");
		else if (price && price > free) hit(2, `הכסף הפנוי מחוץ לקופות החיסכון הוא ${free}`);
	}
	const wkAgo = nowMs - 7 * 864e5, recent = m.log.filter((e: any) => e.type === "cat" && e.name === c.name && !e.rec && e.amount > 0 && e.ts >= wkAgo);
	const old = Object.keys(S.months).filter((k) => k < key).sort().slice(-3).map((k) => S.months[k].cats.find((x: any) => x.name === c.name)?.amount).filter((x: any) => x > 0);
	const max = limits.length ? Math.max(0, Math.floor(Math.min(...limits))) : null;
	const next = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 1)).toISOString().slice(0, 10);
	return {
		today, day_of_month: day, days_in_month: dim, days_left_after_today: rest,
		category: {
			name: c.name, spent: c.amount, cap: cap || "אין תקרה (בכוונה)",
			...(waitCat ? { recurring_not_charged_yet: waitCat } : {}),
			...(cap ? { left_to_cap: r2(cap - used), percent_of_cap_used: Math.round(c.amount / cap * 100), percent_of_month_passed: Math.round(day / dim * 100), ...(price ? { spent_after: r2(used + price) } : {}) } : {}),
			...(old.length ? { average_previous_months: r2(old.reduce((x: number, y: number) => x + y, 0) / old.length) } : {}),
			bought_last_7_days: { times: recent.length, sum: r2(recent.reduce((x: number, y: any) => x + y.amount, 0)) },
		},
		...(w ? { this_week: w } : {}),
		whole_month: { money_that_came_in: all.in || "עוד לא נכנס כסף החודש, ולכן אין תקציב כללי להשוות אליו", total_spent: total, ...(wait.total ? { recurring_not_charged_yet: wait.total } : {}), ...(save ? { savings_target: save } : {}), ...(all.left !== null ? { left_to_spend: leftAll } : {}) },
		...(free !== undefined ? { free_money_outside_savings: free } : {}),
		highest_price_that_fits: max,
		...(alt && price ? { saved_by_alternative: r2(price - alt) } : price ? { saved_by_not_buying: price } : {}),
		verdict: price ? ["כדאי, זה בתוך התקציב", "אפשרי, אבל לחשוב פעמיים", "עדיף לא עכשיו"][level] : "אין החלטה: חסר מחיר. שאל את המשתמש כמה זה עולה.",
		reasons: price || reasons.length ? reasons : [],
		cap_resets_on: next,
	};
}

// ---------- recurring events, icons, colors ----------
const COLORS: Record<string, string> = { purple: "#7c5cf0", blue: "#5b9df8", orange: "#f59a6b", green: "#5ccb8e", lavender: "#b48cff", red: "#ef5b5b", pink: "#f06fa8", yellow: "#f2c14e", teal: "#3fc1c9", gray: "#8b8fa3" };
const normColor = (c: any) => {
	const v = String(c ?? "").trim().toLowerCase();
	return COLORS[v] ?? (/^#[0-9a-f]{6}$/.test(v) ? v : undefined);
};
function normRecur(r: any, prev?: any) {
	if (!r || typeof r !== "object") return undefined;
	const unit = ["day", "week", "month"].includes(r.unit) ? r.unit : "week";
	const out: any = { every: Math.max(1, Math.round(+r.every || 1)), unit };
	if (r.until && /^\d{4}-\d{2}-\d{2}$/.test(r.until)) out.until = r.until;
	if (Array.isArray(r.weekdays) && r.weekdays.length) out.weekdays = r.weekdays.map(Number).filter((n: number) => n >= 0 && n <= 6);
	out.skip = r.skip ?? prev?.skip ?? [];
	return out;
}
export const localParts = (ms: number, tz: string) => {
	const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
		.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
	return { date: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour}:${p.minute}` };
};
const dayNum = (date: string) => Math.floor(Date.parse(date + "T12:00:00Z") / 864e5);
// Does a repeating event happen on this day. `first` is the day it starts
function onDay(r: any, first: string) {
	const rc = r.recur, skip = new Set(rc.skip ?? []), wds: number[] | null = rc.weekdays?.length ? rc.weekdays : null;
	const sd = dayNum(first), sWd = new Date(first + "T12:00:00Z").getUTCDay(), sDom = +first.slice(8);
	const sY = +first.slice(0, 4), sM = +first.slice(5, 7);
	return (date: string) => {
		if (date < first || rc.until && date > rc.until || skip.has(date)) return false;
		const dn = dayNum(date), wd = new Date(date + "T12:00:00Z").getUTCDay();
		if (rc.unit === "day") return (dn - sd) % rc.every === 0;
		if (rc.unit === "week") {
			const weeks = Math.floor((dn - wd - (sd - sWd)) / 7);
			return (wds ? wds.includes(wd) : wd === sWd) && weeks % rc.every === 0;
		}
		const months = (+date.slice(0, 4) - sY) * 12 + (+date.slice(5, 7) - sM);
		const dim = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0)).getUTCDate();
		return months % rc.every === 0 && +date.slice(8) === Math.min(sDom, dim);
	};
}
function expand(series: any[], fromMs: number, toMs: number, tz: string) {
	const out: any[] = [];
	for (const r of series) {
		const rc = r.recur, st = localParts(Date.parse(r.start_at), tz), ok = onDay(r, st.date);
		const dur = r.end_at ? Date.parse(r.end_at) - Date.parse(r.start_at) : 0;
		let date = localParts(fromMs, tz).date;
		if (date < st.date) date = st.date;
		const lastDate = (() => { const e = localParts(toMs, tz).date; return rc.until && rc.until < e ? rc.until : e; })();
		for (let i = 0; i < 800 && date <= lastDate; i++, date = addDays(date, 1)) {
			if (!ok(date)) continue;
			const s = zoned(date, st.hhmm, tz), e = s + dur;
			if (e > fromMs && s < toMs || (dur === 0 && s >= fromMs && s < toMs)) {
				out.push({ ...r, start_at: new Date(s).toISOString(), end_at: r.end_at ? new Date(e).toISOString() : null, occ_date: date, recurring: true });
			}
		}
	}
	return out;
}
export async function fetchEvents(from: string, to: string, tz: string, cols = "*") {
	const a = await sb.from("events").select(cols).eq("user_id", USER).gte("start_at", from).lte("start_at", to).order("start_at");
	if (a.error) throw new Error(a.error.message);
	const b = await sb.from("events").select(cols).eq("user_id", USER).not("recur", "is", null).lte("start_at", to);
	const series = b.error ? [] : (b.data ?? []);
	const single = (a.data ?? []).filter((r: any) => !r.recur);
	return [...single, ...expand(series, Date.parse(from), Date.parse(to), tz)].sort((x, y) => Date.parse(x.start_at) - Date.parse(y.start_at));
}
let CUR_TZ = "Asia/Jerusalem";
export const setTz = (tz: string) => { CUR_TZ = tz; };
const loc = (iso: any) => { if (!iso) return null; const p = localParts(Date.parse(iso), CUR_TZ); return p.date + " " + p.hhmm; };
// time strings from the model: wall-clock time without an explicit non-UTC offset is the user's LOCAL time
function toUtcIso(v: any, tz: string): any {
	if (typeof v !== "string") return v;
	const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
	if (!m) return v;
	if (m[4] && m[4].toUpperCase() !== "Z") { const t = Date.parse(v); return isNaN(t) ? v : new Date(t).toISOString(); }
	return new Date(zoned(m[1], (m[2] ?? "00") + ":" + (m[3] ?? "00"), tz)).toISOString();
}
const brief = (e: any) => ({ id: e.id, title: e.title, start_local: loc(e.start_at), end_local: loc(e.end_at), timezone: CUR_TZ, location: e.location, notes: e.notes, icon: e.icon, color: e.color, ...(e.recurring ? { recurring: true, occurrence_date: e.occ_date, repeats: e.recur } : e.recur ? { repeats: e.recur } : {}), reminder: reminderOf(e.reminder ?? null) === null ? "ברירת המחדל של המשתמש" : leadText(e.reminder) });
export const colErr = (m: string) => /column|recur|icon|color/i.test(m) ? "צריך להריץ קודם את עדכון ה-SQL של האירועים הקבועים (ההוראות בצ'אט). " + m : m;

// ---------- schedule planning ----------
function tzOffset(ms: number, tz: string) {
	const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
		.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
	return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
export function zoned(date: string, hhmm: string, tz: string) { // local wall time -> UTC ms
	const [y, mo, d] = date.split("-").map(Number), [h, mi] = hhmm.split(":").map(Number);
	const guess = Date.UTC(y, mo - 1, d, h, mi);
	let t = guess - tzOffset(guess, tz);
	t = guess - tzOffset(t, tz);
	return t;
}
export const addDays = (date: string, n: number) => new Date(Date.parse(date + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const hm = (ms: number, tz: string) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
function freeSlots(events: any[], a: any, tz: string, nowMs: number) {
	const dur = Math.max(10, Number(a.duration_minutes) || 60), buf = Math.max(0, a.buffer_minutes ?? 15) * 60000;
	const early = a.earliest_time || "08:00", late = a.latest_time || "23:00";
	const days: number[] | null = Array.isArray(a.weekdays) && a.weekdays.length ? a.weekdays.map(Number) : null;
	const out: any[] = [];
	let date = a.from_date;
	for (let i = 0; i < 31 && date <= a.to_date; i++, date = addDays(date, 1)) {
		const wd = new Date(date + "T12:00:00Z").getUTCDay();
		if (days && !days.includes(wd)) continue;
		const ws = zoned(date, early, tz);
		let we = zoned(date, late, tz);
		if (we <= ws) we += 864e5; // "latest" is after midnight
		const dayStart = zoned(date, "00:00", tz), dayEnd = dayStart + 864e5;
		const evs = events.map((e) => ({ s: Date.parse(e.start_at), e: e.end_at ? Date.parse(e.end_at) : Date.parse(e.start_at) + 3600000, t: e.title, l: e.location }))
			.filter((e) => e.e > dayStart && e.s < dayEnd + 864e5).sort((x, y) => x.s - y.s);
		const today = evs.filter((e) => e.s >= dayStart && e.s < dayEnd);
		const busy: [number, number][] = [];
		for (const e of evs) {
			const b: [number, number] = [e.s - buf, e.e + buf];
			if (busy.length && b[0] <= busy[busy.length - 1][1]) busy[busy.length - 1][1] = Math.max(busy[busy.length - 1][1], b[1]);
			else busy.push(b);
		}
		let cur = Math.max(ws, nowMs);
		const free: string[] = [];
		const push = (s: number, e: number) => { if (e - s >= dur * 60000) free.push(`${hm(s, tz)}-${hm(e, tz)}`); };
		for (const [bs, be] of busy) {
			if (be <= cur) continue;
			if (bs >= we) break;
			if (bs > cur) push(cur, Math.min(bs, we));
			cur = Math.max(cur, be);
		}
		if (cur < we) push(cur, we);
		out.push({
			date, weekday: ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"][wd],
			events_that_day: today.map((e) => `${hm(e.s, tz)} ${e.t}${e.l ? " @" + e.l : ""}`),
			no_events: today.length === 0, free_windows: free,
		});
	}
	return out;
}

// ---------- tasks ----------
export const toMs = (v: any) => typeof v === "string" ? Date.parse(toUtcIso(v, HOME_TZ)) : NaN;
export const TASKS = tasks({ plain, addDays, toMs, local: (ms) => localParts(ms, "Asia/Jerusalem"), at: (date, hhmm) => zoned(date, hhmm, "Asia/Jerusalem") });
// the other parts of a screen or a notification still work when the tasks can not be read
const soft = <T>(p: Promise<T>): Promise<T | null> => p.catch((e) => { console.error("tasks", (e as Error).message); return null; });

// ---------- home screen summary: reads only, never creates a month and never saves ----------
export const HOME_TZ = "Asia/Jerusalem";
// the app has no all-day flag: such an event starts at midnight and has no end, or lasts to the end of the day
function allDay(e: any) {
	const s = localParts(Date.parse(e.start_at), HOME_TZ);
	if (s.hhmm !== "00:00") return false;
	if (!e.end_at || e.end_at === e.start_at) return true;
	const x = localParts(Date.parse(e.end_at), HOME_TZ);
	return x.date > s.date || x.hhmm === "23:59";
}
function homeMoney(S: any, today: string) {
	const key = today.slice(0, 7), m = S.months[key];
	// a recurring expense that was not charged yet this month is money that is already taken
	const { out, left } = leftOf(S, key, REC.pending(S, key).total);
	if (left === null) return { kind: "spent", amount: Math.max(0, Math.round(out)) }; // nothing came in yet
	if (left < 0) return { kind: "over", amount: Math.ceil(-left) };
	const dim = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate();
	// the share of today is set by what was left in the morning, and only what is spent today comes off it.
	// a recurring expense is not spending of the day it is charged
	const spentToday = r2(m.log.filter((e: any) => e.type === "cat" && !e.rec && localParts(+e.ts || 0, HOME_TZ).date === today).reduce((a: number, e: any) => a + (+e.amount || 0), 0));
	const share = (left + spentToday) / (dim - +today.slice(8) + 1);
	// never more than what is left for the whole month
	return { kind: "left", amount: Math.max(0, Math.floor(r2(Math.min(share - spentToday, left)))) };
}
export async function homeSummary() {
	const now = Date.now(), today = localParts(now, HOME_TZ).date, tomorrow = addDays(today, 1);
	const iso = (date: string) => new Date(zoned(date, "00:00", HOME_TZ)).toISOString();
	const [evs, row, todo] = await Promise.all([
		fetchEvents(iso(addDays(today, -31)), iso(addDays(today, 2)), HOME_TZ), // from a month back, for an all-day event of several days that is still on
		sb.from("app_state").select("state").eq("user_id", USER).maybeSingle(),
		soft(TASKS.forToday(now)),
	]);
	if (row.error) throw new Error(row.error.message); // a failed read must not look like "nothing was spent"
	// everything that is still ahead, so the phone can move to the next event by itself, also without internet
	const events: any[] = [];
	for (const e of evs) {
		const start = Date.parse(e.start_at), date = localParts(start, HOME_TZ).date, title = clip(e.title, 120);
		if (allDay(e)) {
			const last = e.end_at ? localParts(Math.max(start, Date.parse(e.end_at) - 1), HOME_TZ).date : date;
			for (const d of [today, tomorrow]) if (date <= d && d <= last) events.push({ title, date: d, start_at: e.start_at, all_day: true });
		} else if (start > now && date <= tomorrow) events.push({ title, date, start_at: e.start_at, all_day: false });
	}
	// in each day the events with an hour come first
	events.sort((a, b) => a.date.localeCompare(b.date) || +a.all_day - +b.all_day || Date.parse(a.start_at) - Date.parse(b.start_at));
	return { day: today, events: events.slice(0, 60), money: homeMoney(norm(row.data?.state ?? {}), today), ...(todo ? { tasks: { today: todo.today.length, late: todo.late.length } } : {}) };
}

// ---------- recurring expenses ----------
export const REC = recurring({
	r2, uid, plain, accOf, pay, month: getMonth,
	dateOf: (ms) => localParts(ms, HOME_TZ).date,
	noon: (date) => zoned(date, "12:00", HOME_TZ),
});
// Writes what is due. The version check in mutate makes sure two open devices never write the same expense twice
export async function chargeDue() {
	const S = (await getRow())?.state;
	if (!S || !REC.due(S, Date.now()).length) return [];
	const r = await mutate(HOME_TZ, (S) => { const done = REC.applyDue(S, Date.now()); return { done, unchanged: !done.length }; });
	if (r.error) throw new Error(r.error);
	return r.done;
}
export async function manageRecurring(a: any) {
	const state = (await getRow())?.state;
	if (state && !Array.isArray(state.recurring)) { // the first change in the data: only after a backup, and only if the change is valid
		const test = REC.manage(norm(structuredClone(state)), a, Date.now());
		if (test.error) return test;
		await backup("manual", HOME_TZ);
	}
	return await mutate(HOME_TZ, (S) => REC.manage(S, a, Date.now()));
}
export async function recurringList() {
	const registered = await chargeDue(), S = norm((await getRow())?.state ?? {}), now = Date.now();
	const m = S.months[monthKey(HOME_TZ)] ?? S.months[Object.keys(S.months).sort().pop() as string];
	return { today: localParts(now, HOME_TZ).date, items: REC.list(S, now), categories: (m?.cats ?? defCats()).map((c: any) => ({ name: c.name, icon: c.icon })), registered, recent: REC.recent(S, now) };
}
// ---------- weekly and monthly summaries ----------
const eventsIn = (from: number, to: number) => fetchEvents(new Date(from).toISOString(), new Date(to).toISOString(), HOME_TZ, "id,title,start_at,end_at,location,recur,reminder,created_at");
function openNow(state: any, now: number) {
	const S = norm(structuredClone(state));
	getMonth(S, localParts(now, HOME_TZ).date.slice(0, 7));
	REC.applyDue(S, now);
	return S;
}
export const SUM = summaries({
	r2, plain, addDays, allDay, money: homeMoney, events: eventsIn, load: () => getRow(), open: openNow,
	local: (ms) => localParts(ms, HOME_TZ),
	at: (date, hhmm) => zoned(date, hhmm, HOME_TZ),
	left: (S, key, wait) => leftOf(S, key, wait),
	list: MON.listIn,
	pending: (S, key) => REC.pending(S, key),
	tasksDone: (from, to) => soft(TASKS.countDone(from, to)),
	currency: async () => (await sb.from("notify_settings").select("settings").eq("user_id", USER).maybeSingle()).data?.settings?.cur ?? "₪",
});

// ---------- search: reads only ----------
export const SEARCH = search({
	r2, addDays, onDay, allDay, tasks: TASKS,
	local: (ms) => localParts(ms, HOME_TZ),
	at: (date, hhmm) => zoned(date, hhmm, HOME_TZ),
	expand: (series, from, to) => expand(series, from, to, HOME_TZ),
	state: async () => {
		const { data, error } = await sb.from("app_state").select("state").eq("user_id", USER).maybeSingle();
		if (error) throw new Error(error.message); // a failed read must not look like "nothing was found"
		return norm(data?.state ?? {});
	},
});

// ---------- notifications ----------
export const NOTIFY = notify({
	r2, plain, addDays, allDay, money: homeMoney,
	local: (ms) => localParts(ms, HOME_TZ),
	at: (date, hhmm) => zoned(date, hhmm, HOME_TZ),
	events: eventsIn,
	load: () => getRow(),
	summary: (kind, period, now) => SUM.get(kind, period, now, true),
	version: async () => {
		const { data, error } = await sb.from("app_state").select("version").eq("user_id", USER).maybeSingle();
		if (error) throw new Error(error.message);
		return data?.version ?? 0;
	},
	open: openNow,
	recurring: (S, now) => REC.list(S, now),
	claude: { news: claudeNews, told: claudeTold },
	tasks: { forToday: (now) => soft(TASKS.forToday(now)), reminders: TASKS.reminders, still: TASKS.still },
});
// what the bot gets back for a reminder time that does not exist
const badReminder = { error: "תזכורת אפשר לקבוע מ-0 (בזמן האירוע) עד 1440 דקות (יום לפני), או -1 בלי תזכורת" };

// tools that answer about money or change it: what is due is written before them
export const MONEY = new Set(["get_budget_summary", "get_period_summary", "check_purchase", "add_expense", "set_salary", "set_wallet", "move_money", "reset_month", "manage_recurring", "manage_money_in"]);

// ---------- money that came in: what is said after a change, and the two switches of the settings ----------
const lowText = (low: any[]) => `השינוי הזה יוריד מתחת לאפס את ${low.map((x) => `${x.name} (${x.saved})`).join(", ")}. שום דבר לא השתנה. ספר למשתמש ושאל אם להמשיך, ורק אם אישר קרא שוב עם pot_below_zero_confirmed=true (ב-set_salary: confirmed=true)`;
function inResult(before: any, S: any, k: string) {
	const x = leftOf(S, k), was = Object.fromEntries((before.pots ?? []).map((p: any) => [p.id, p.saved]));
	const pots = (S.pots ?? []).filter((p: any) => p.saved !== was[p.id]).map((p: any) => ({ name: p.name, change: r2(p.saved - (was[p.id] || 0)), saved: p.saved }));
	return { month: k, came_in_this_month: x.all, ...(x.left === null ? {} : { left_this_month: x.left }), ...(x.apart ? { not_counted_in_budget: x.apart } : {}), savings_pots_changed: pots.length ? pots : "אין שינוי בקופות", ...moneyNow(S) };
}
// `apply` false only shows what would change. The earlier months never change
export async function moneyInSettings(b: any): Promise<any> {
	const k = monthKey(HOME_TZ), set = Object.fromEntries(["budget", "save"].filter((x) => typeof b[x] === "boolean").map((x) => [x, b[x]]));
	const see = (S: any) => { const x = leftOf(S, k); return { ...MON.flags(S, k), left: x.left, spent: x.out, other: MON.otherIn(S.months[k]), pots: potsNow(S) }; };
	const run = (S: any) => {
		getMonth(S, k);
		const old = structuredClone(S), before = see(S);
		if (Object.keys(set).length) MON.setFlags(S, k, set);
		return { month: k, before, after: see(S), low: MON.lowPots(old, S) };
	};
	if (b.apply !== true || !Object.keys(set).length) return run(norm(structuredClone((await getRow())?.state ?? {})));
	return await mutate(HOME_TZ, (S) => { const r = run(S); return r.low.length && b.low_ok !== true ? { error: "אחת הקופות תרד מתחת לאפס" } : r; });
}

// ---------- tools ----------
// `id` is given only by the quick entry: it picks the id of what is added, so it can check that it was saved and undo it
// `asked`: did the last message of the bot ask something, and did it ask about deleting
export async function runTool(name: string, a: any, tz: string, id?: string, asked = { any: false, delete: false }): Promise<any> {
	try {
		switch (name) {
			case "get_calendar_events": {
				const toD = /^\d{4}-\d{2}-\d{2}$/.test(String(a.to).trim()) ? addDays(String(a.to).trim(), 1) : a.to;
				const ev = await fetchEvents(toUtcIso(a.from, tz), toUtcIso(toD, tz), tz);
				return { events: ev.map(brief) };
			}
			case "create_calendar_event": {
				const row: any = { ...(id ? { id } : {}), user_id: USER, title: a.title, start_at: toUtcIso(a.start_at, tz), end_at: a.end_at ? toUtcIso(a.end_at, tz) : null, location: a.location ?? null, notes: a.notes ?? null };
				if (a.icon) row.icon = String(a.icon).trim();
				const col = normColor(a.color); if (col) row.color = col;
				const rc = normRecur(a.recurrence); if (rc) row.recur = rc;
				if (a.reminder_minutes != null) { row.reminder = reminderOf(a.reminder_minutes); if (row.reminder === null) return badReminder; }
				const { data, error } = await sb.from("events").insert(row).select().single();
				return error ? { error: colErr(error.message) } : { created: brief(data) };
			}
			case "update_calendar_event": {
				const { data: cur, error: ge } = await sb.from("events").select("*").eq("id", a.id).eq("user_id", USER).single();
				if (ge || !cur) return { error: "האירוע לא נמצא" };
				const row: any = {};
				for (const k of ["title", "start_at", "end_at", "location", "notes"]) if (a[k] !== undefined) row[k] = (k === "start_at" || k === "end_at") ? toUtcIso(a[k], tz) : a[k];
				if (a.icon !== undefined) row.icon = String(a.icon).trim() || null;
				if (a.color !== undefined) { const col = normColor(a.color); if (!col) return { error: "צבע לא מוכר. הצבעים: " + Object.keys(COLORS).join(", ") + " או קוד hex" }; row.color = col; }
				if (a.reminder_minutes != null) { row.reminder = reminderOf(a.reminder_minutes); if (row.reminder === null) return badReminder; }
				if (a.stop_recurring === true) row.recur = null;
				else if (a.recurrence) row.recur = normRecur(a.recurrence, cur.recur);
				else if (a.until && cur.recur) row.recur = { ...cur.recur, until: a.until };
				const { data, error } = await sb.from("events").update(row).eq("id", a.id).eq("user_id", USER).select().single();
				return error ? { error: colErr(error.message) } : { updated: brief(data) };
			}
			case "delete_calendar_event": {
				if (a.confirmed !== true) return { error: "נדרש אישור מפורש של המשתמש למחיקה. שאל אותו קודם." };
				if (a.only_date) {
					const { data: cur } = await sb.from("events").select("recur").eq("id", a.id).eq("user_id", USER).single();
					if (!cur?.recur) return { error: "האירוע הזה לא קבוע, אפשר למחוק אותו בלי only_date" };
					const recur = { ...cur.recur, skip: [...new Set([...(cur.recur.skip ?? []), a.only_date])] };
					const { error } = await sb.from("events").update({ recur }).eq("id", a.id).eq("user_id", USER);
					return error ? { error: error.message } : { skipped_date: a.only_date };
				}
				const { data, error } = await sb.from("events").delete().eq("id", a.id).eq("user_id", USER).select("id");
				if (!error && !data?.length) return { error: "האירוע לא נמצא, ושום דבר לא נמחק" };
				return error ? { error: error.message } : { deleted: true, note: "אם האירוע היה קבוע, כל הסדרה נמחקה." };
			}
			case "find_free_slots": {
				if (!a.from_date || !a.to_date) return { error: "חסר טווח תאריכים (from_date, to_date בפורמט YYYY-MM-DD)" };
				const lo = new Date(zoned(addDays(a.from_date, -1), "00:00", tz)).toISOString();
				const hi = new Date(zoned(addDays(a.to_date, 2), "00:00", tz)).toISOString();
				const data = await fetchEvents(lo, hi, tz);
				return { timezone: tz, duration_minutes: Number(a.duration_minutes) || 60, days: freeSlots(data, a, tz, Date.now()) };
			}
			case "get_budget_summary": {
				const row = await getRow();
				const S = norm(row?.state ?? { months: {}, wallet: { on: false, amount: 0 } });
				return summary(S, a.month || monthKey(tz), tz);
			}
			case "get_period_summary": return await SUM.bot(a);
			case "check_purchase": {
				const row = await getRow();
				const S = norm(row?.state ?? { months: {}, wallet: { on: false, amount: 0 } });
				if (!S.months[monthKey(tz)]) getMonth(S, monthKey(tz)); // a new month that was not opened yet, only for the calculation
				return checkPurchase(S, a, tz);
			}
			case "add_expense": {
				const amt = r2(a.amount);
				if (!amt) return { error: "סכום לא תקין" };
				const acc = accOf(a.account);
				if (!acc) return badAcc;
				return await mutate(tz, (S) => {
					const m = getMonth(S, a.month || monthKey(tz));
					const c = find(m.cats, a.category);
					if (!c) return { error: `קטגוריה "${a.category}" לא קיימת. הקיימות: ${m.cats.map((x: any) => x.name).join(", ")}. אפשר ליצור אותה עם create_category.` };
					c.amount = r2(c.amount + amt);
					pay(S, -amt, acc);
					m.log.unshift({ id: id ?? uid(), type: "cat", catId: c.id, name: c.name, icon: c.icon, amount: amt, note: a.note ?? "", ts: Date.now(), ...(S.wallet.on ? { acc } : {}) });
					return { ok: true, category: c.name, category_total: c.amount, ...capInfo(c), ...(c.wk ? { this_week: week(S, tz) } : {}), ...(S.wallet.on ? { account: ACC[acc] } : {}), ...moneyNow(S) };
				});
			}
			case "manage_recurring":
				if (a.action === "list") return { items: REC.list((await getRow())?.state ?? {}, Date.now()) };
				return await manageRecurring({ ...a, id: undefined });
			case "create_category":
				return await mutate(tz, (S) => {
					const m = getMonth(S, monthKey(tz));
					if (find(m.cats, a.name)?.name.toLowerCase() === String(a.name).trim().toLowerCase()) return { error: "הקטגוריה כבר קיימת" };
					m.cats.push({ id: uid(), name: String(a.name).trim(), icon: a.icon || "📁", amount: 0 });
					return { ok: true };
				});
			case "log_separate": {
				const amt = r2(a.amount);
				if (!amt) return { error: "סכום לא תקין" };
				const acc = accOf(a.account);
				if (!acc) return badAcc;
				return await mutate(tz, (S) => {
					const m = getMonth(S, monthKey(tz));
					const x = find(m.seps, a.name);
					if (!x) return { error: `אין נושא נפרד בשם "${a.name}". הקיימים: ${m.seps.map((z: any) => z.name).join(", ")}. אפשר ליצור עם manage_separate.` };
					if (x.hidden) return { error: `"${x.name}" מוסתר כרגע. החזר אותו עם manage_separate (show) ואז נסה שוב.` };
					x.amount = r2(x.amount + amt);
					pay(S, amt, acc);
					m.log.unshift({ id: uid(), type: "sep", sepId: x.id, name: x.name, icon: x.icon, amount: amt, note: a.note ?? "", ts: Date.now(), ...(S.wallet.on ? { acc } : {}) });
					return { ok: true, name: x.name, balance: x.amount, ...(S.wallet.on ? { account: ACC[acc] } : {}), ...moneyNow(S) };
				});
			}
			case "manage_separate":
				return await mutate(tz, (S) => {
					const m = getMonth(S, monthKey(tz));
					const x = find(m.seps, a.name);
					if (a.action === "create") {
						if (x && x.name.toLowerCase() === String(a.name).trim().toLowerCase()) { x.hidden = false; return { ok: true, note: "כבר היה קיים, הוצג" }; }
						m.seps.push({ id: uid(), name: String(a.name).trim(), icon: a.icon || "🎯", amount: 0 });
						return { ok: true };
					}
					if (!x) return { error: `אין נושא נפרד בשם "${a.name}"` };
					if (a.action === "show") { x.hidden = false; return { ok: true }; }
					if (a.action === "hide") { x.hidden = true; return { ok: true, note: "הוסתר, הנתונים נשמרו" }; }
					if (a.action === "delete") {
						if (a.confirmed !== true) return { error: "מחיקה לצמיתות דורשת אישור מפורש של המשתמש. שאל אותו קודם." };
						m.seps = m.seps.filter((z: any) => z.id !== x.id); m.log = m.log.filter((e: any) => e.sepId !== x.id);
						return { ok: true };
					}
					return { error: "פעולה לא מוכרת" };
				});
			case "set_category_cap":
				return await mutate(tz, (S) => {
					const m = getMonth(S, monthKey(tz));
					const c = find(m.cats, a.category);
					if (!c) return { error: `קטגוריה "${a.category}" לא קיימת. הקיימות: ${m.cats.map((x: any) => x.name).join(", ")}` };
					if (typeof a.cap !== "number" || a.cap < 0) return { error: "תקרה לא תקינה" };
					// the new cap also applies to months that were already opened ahead
					for (const k of Object.keys(S.months)) if (k >= monthKey(tz)) for (const x of S.months[k].cats) if (x.name === c.name) x.cap = r2(a.cap);
					return { ok: true, category: c.name, cap: a.cap || "בלי תקרה", spent: c.amount };
				});
			case "set_salary": {
				const sal = r2(a.amount), k = a.month || monthKey(HOME_TZ), today = localParts(Date.now(), HOME_TZ).date;
				if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(k)) return { error: "month צריך להיות YYYY-MM" };
				const acc = a.account ? accOf(a.account) : undefined;
				if (acc === null) return badAcc;
				if (sal === 0) return { error: "כדי למחוק משכורת: manage_money_in עם action=delete ו-id=salary, אחרי אישור" };
				return await mutate(tz, (S) => {
					const m = getMonth(S, k), before = structuredClone(S);
					// a salary from before this was written down: nobody knows if the balance already includes it
					if (a.received === true && m.salary > 0 && m.salIn === undefined && S.wallet.on && typeof a.already_in_balance !== "boolean") return { error: `כבר רשומה משכורת של ${m.salary} לחודש הזה, ולא ידוע אם היא כבר נוספה ליתרה. שאל את המשתמש אם הסכום כבר כלול ביתרה שהוא רואה, ואז קרא שוב עם already_in_balance` };
					const date = a.date ?? (k === today.slice(0, 7) && (m.salIn === 0 || !(m.salary > 0)) ? today : undefined);
					const bad = MON.setSalary(S, k, { amount: sal, came: a.received === true, date, acc, inside: a.already_in_balance }, today);
					if (bad) return { error: bad };
					const low = MON.lowPots(before, S);
					if (low.length && a.confirmed !== true) return { error: lowText(low) };
					return { ok: true, salary: sal, received: a.received === true, ...inResult(before, S, k) };
				});
			}
			case "manage_money_in": {
				const today = localParts(Date.now(), HOME_TZ).date;
				if (a.action === "list") {
					const S = norm((await getRow())?.state ?? {}), k = a.month || today.slice(0, 7), m = S.months[k];
					return m ? { month: k, total: leftOf(S, k).all, list: cameIn(m) } : { error: "אין נתונים לחודש הזה" };
				}
				const acc = a.account ? accOf(a.account) : undefined;
				if (acc === null) return badAcc;
				if (a.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(a.date)) return { error: "date צריך להיות YYYY-MM-DD" };
				if (a.action === "add") {
					if (a.kind === "salary") return { error: "משכורת רושמים עם set_salary" };
					if (!MON.KINDS[a.kind]) return { error: "לא ברור איזה כסף נכנס. שאל את המשתמש אם זו משכורת, דמי כיס, עבודה מזדמנת, מתנה או משהו אחר" };
					return await mutate(tz, (S) => {
						const date = a.date ?? today, k = date.slice(0, 7);
						if (k === today.slice(0, 7)) getMonth(S, k);
						const before = structuredClone(S), it = { id: id ?? "i" + uid(), kind: a.kind, name: a.name, amount: a.amount, date, acc: acc ?? "bank" }, bad = MON.addIn(S, it, today);
						if (bad) return { error: bad };
						return { ok: true, added: cameIn(S.months[k]).find((e: any) => e.id === it.id), ...inResult(before, S, k) };
					});
				}
				if (a.action !== "update" && a.action !== "delete") return { error: "פעולה לא מוכרת" };
				if (a.action === "delete" && (a.confirmed !== true || !asked.delete)) return { error: "מחיקה דורשת אישור מפורש של המשתמש. שאל אותו 'למחוק את ...?' וקרא שוב רק אחרי שאישר." };
				return await mutate(tz, (S) => {
					const k = a.month || today.slice(0, 7), m = S.months[k];
					if (!m) return { error: "אין נתונים לחודש הזה" };
					const l = MON.listIn(m), q = plain(a.find), hit = a.id ? l.filter((e: any) => e.id === a.id) : q ? l.filter((e: any) => plain(e.name).includes(q) || plain(MON.KINDS[e.kind][0]).includes(q)) : [];
					if (hit.length !== 1) return { error: `${hit.length ? "כמה רישומים מתאימים. שאל את המשתמש איזה מהם" : "לא נמצא רישום כזה"}. הרשימה: ${JSON.stringify(cameIn(m).slice(0, 15))}` };
					const e = hit[0], before = structuredClone(S);
					let bad: string | undefined, to = k;
					if (e.id === "salary") {
						if (a.action === "update") return { error: "משכורת מעדכנים עם set_salary" };
						bad = MON.setSalary(S, k, { amount: 0, came: false }, today);
					} else if (a.action === "delete") bad = MON.dropIn(S, k, e.id);
					else {
						if (a.kind !== undefined && (!MON.KINDS[a.kind] || a.kind === "salary")) return { error: "הסוג לא מוכר" };
						bad = MON.editIn(S, k, e.id, { kind: a.kind, name: a.name, amount: a.amount, date: a.date, acc }, today);
						to = (a.date ?? e.date).slice(0, 7);
					}
					if (bad) return { error: bad };
					const low = MON.lowPots(before, S);
					if (low.length && a.pot_below_zero_confirmed !== true) return { error: lowText(low) };
					return { ok: true, ...(a.action === "delete" ? { deleted: { name: e.name, amount: e.amount } } : { updated: cameIn(S.months[to]).find((x: any) => x.id === e.id) }), ...inResult(before, S, to) };
				});
			}
			case "update_pot":
				return await mutate(tz, (S) => {
					const x = find(S.pots ?? [], a.name);
					if (!x) return { error: `אין קופה בשם "${a.name}". הקיימות: ${(S.pots ?? []).map((z: any) => z.name).join(", ")}` };
					if (typeof a.change === "number") {
						if (x.saved + a.change < 0) return { error: `יש בקופה רק ${x.saved}` };
						x.saved = r2(x.saved + a.change);
					}
					if (typeof a.goal === "number") x.goal = Math.max(0, r2(a.goal));
					if (typeof a.due === "string") {
						if (a.due && !/^\d{4}-\d{2}$/.test(a.due)) return { error: "due צריך להיות YYYY-MM" };
						x.due = a.due;
					}
					return { ok: true, name: x.name, saved: x.saved, goal: x.goal, due: x.due };
				});
			case "set_wallet":
				return await mutate(tz, (S) => {
					if (a.action === "hide") { S.wallet.on = false; return { ok: true }; }
					if (typeof a.amount !== "number") return { error: "חסר סכום" };
					const acc = accOf(a.account);
					if (!acc) return badAcc;
					if (a.action === "add") {
						if (!S.wallet.on) return { error: "סך הכסף עוד לא מוגדר. צריך קודם set עם הסכום הקיים." };
						pay(S, r2(a.amount), acc);
					} else if (a.action === "set") {
						if (!S.wallet.on) S.wallet = { on: true, amount: 0, parts: { bank: 0, bit: 0, cash: 0 } };
						// with a place: that place's balance. without one: the total, and the bank absorbs the difference
						pay(S, r2(a.amount - (a.account ? S.wallet.parts[acc] : S.wallet.amount)), acc);
					} else return { error: "פעולה לא מוכרת" };
					return { ok: true, ...moneyNow(S) };
				});
			case "move_money":
				return await mutate(tz, (S) => {
					const f = a.from ? accOf(a.from) : null, t = a.to ? accOf(a.to) : null, v = r2(a.amount);
					if (!f || !t) return badAcc;
					if (f === t || !(v > 0)) return { error: "צריך סכום חיובי ושני מקומות שונים" };
					if (!S.wallet.on) return { error: "סך הכסף עוד לא מוגדר" };
					if (v > S.wallet.parts[f]) return { error: `ב${ACC[f]} יש רק ${S.wallet.parts[f]}` };
					pay(S, -v, f); pay(S, v, t);
					return { ok: true, ...moneyNow(S) };
				});
			case "reset_month": {
				if (a.confirmed !== true) return { error: "איפוס החודש דורש אישור שני מפורש של המשתמש. שאל אותו 'בטוח שלאפס?' וקרא שוב רק אחרי שאישר." };
				const month = a.month || monthKey(tz);
				if ((await getRow())?.state?.months?.[month]) await backup("before_reset", tz);
				return await mutate(tz, (S) => {
					const m = S.months[month];
					if (!m) return { error: "אין נתונים לחודש הזה" };
					m.cats.forEach((c: any) => c.amount = 0); m.seps.forEach((x: any) => x.amount = 0); m.log = [];
					return { ok: true, note: "החודש אופס. סך הכסף הכללי, הכסף שנכנס והמשכורת לא השתנו." };
				});
			}
			case "add_task": case "list_tasks": case "update_task": case "complete_task": case "reopen_task": case "delete_task": return await TASKS.bot(name, a, asked, id);
			case "search": return await SEARCH.bot(a);
			case "manage_notifications": return await NOTIFY.bot(a);
			case "save_memory": {
				const row = await getRow("mem");
				const items = [...(row?.state?.items ?? []), { t: new Date().toISOString().slice(0, 10), text: a.text }].slice(-60);
				const { error } = await sb.from("app_state").upsert({ user_id: "mem", state: { items }, version: 1 });
				return error ? { error: error.message } : { saved: true };
			}
		}
		return { error: "כלי לא מוכר: " + name };
	} catch (e) {
		return { error: String((e as Error).message ?? e) };
	}
}

// ---------- quick entry: what may be done from outside the app, and the iPhone shortcut that uses it ----------
export const quickFor = (source: string) => quick({
	r2, plain, money: homeMoney, open: openNow, charge: chargeDue,
	local: (ms) => localParts(ms, HOME_TZ),
	toMs,
	state: async () => {
		const { data, error } = await sb.from("app_state").select("state").eq("user_id", USER).maybeSingle();
		if (error) throw new Error(error.message); // a failed read must not look like "it was not written"
		return data?.state ?? { months: {} };
	},
	tasks: TASKS,
	tool: (name, args, id) => { CUR_TZ = HOME_TZ; return runTool(name, args, HOME_TZ, id); },
	// the same as deleting an entry in the expenses screen
	takeBack: (id) => mutate(HOME_TZ, (S) => {
		for (const [k, m] of Object.entries(S.months) as [string, any][]) {
			const came = (m.in ?? []).find((e: any) => e.id === id);
			if (came) {
				const before = structuredClone(S), bad = MON.dropIn(S, k, id);
				return bad || MON.lowPots(before, S).length ? { error: bad ?? "pot below zero" } : { ok: true, money: came };
			}
			const i = m.log.findIndex((e: any) => e.id === id);
			if (i < 0) continue;
			const [e] = m.log.splice(i, 1), c = m.cats.find((x: any) => x.id === e.catId);
			if (c) { c.amount = r2(c.amount - e.amount); pay(S, e.amount, ACC[e.acc] ? e.acc : "bank"); }
			return { ok: true, entry: e };
		}
		return { gone: true, unchanged: true };
	}),
}, source);
