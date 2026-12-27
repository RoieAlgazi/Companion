// Money that came in, the savings pots and "what is left this month": the one place that works them out.
// The server (core.ts) and the expenses screen (expenses.html) load this same file, so the numbers can not be different.
// Nothing here loads, saves or knows the time. It only changes the state object it is given.
//
// The salary of a month is in month.salary, as it always was. month.salIn is what was already added for it:
//   a number = added (0 = it did not come in yet), missing = saved before this was written down, so it is taken as already inside.
//   salDate and salAcc are when and where it came in, and only when that is known.
// Any other money is in month.in: {id, kind, name, amount, date, acc, paid}. `paid` is what was really added to the balance.
// month.dep is what was put in the pots, and month.dep0 what is taken as already there from before.
// month.plan is the savings plan this month is counted by: a change of the plan is for the next salary, not for what already came in.
// S.inSet is the history of the two switches: [{from: "YYYY-MM", budget, save}]. Without it both are on.

/** @type {Record<string, string[]>} */
export const KINDS = { salary: ["משכורת", "💼"], pocket: ["דמי כיס", "👛"], job: ["עבודה מזדמנת", "🛠️"], gift: ["מתנה", "🎁"], other: ["אחר", "🪙"] };
export const PLACES = ["bank", "bit", "cash"];
export const r2 = (n) => Math.round((+n + Number.EPSILON) * 100) / 100;
const total = (l, f) => l.reduce((a, x) => a + (+f(x) || 0), 0);
const isDay = (d) => /^20\d{2}-(0[1-9]|1[0-2])-\d{2}$/.test(d ?? "") && new Date(d + "T12:00:00Z").toJSON()?.slice(0, 10) === d;

// ---------- the balance: total money = bank + bit + cash ----------
export function pay(S, d, acc = "bank") {
	if (!S.wallet?.on || !d) return;
	const p = S.wallet.parts, k = p[acc] === undefined ? "bank" : acc;
	p[k] = r2(p[k] + d);
	S.wallet.amount = r2(p.bank + p.bit + p.cash);
}

// ---------- old and foreign data ----------
// `month` is the month of today: a salary that was copied to a month that is still ahead did not come in
export function normIn(S, month) {
	for (const [k, m] of Object.entries(S.months ?? {})) {
		if (m.salary > 0 && m.salIn === undefined && k > month) m.salIn = 0;
		if (m.in === undefined) continue;
		m.in = (Array.isArray(m.in) ? m.in : []).filter((e) => e && typeof e === "object" && r2(e.amount) > 0 && isDay(e.date)).map((e) => ({
			...e, id: String(e.id ?? ""), kind: KINDS[e.kind] && e.kind !== "salary" ? e.kind : "other", name: String(e.name ?? "").slice(0, 40), amount: r2(e.amount), acc: PLACES.includes(e.acc) ? e.acc : "bank", paid: Math.max(0, r2(e.paid || 0)),
		}));
	}
	if (S.inSet !== undefined) S.inSet = (Array.isArray(S.inSet) ? S.inSet : []).filter((x) => /^\d{4}-\d{2}$/.test(x?.from)).map((x) => ({ from: x.from, budget: x.budget !== false, save: x.save !== false })).sort((a, b) => a.from < b.from ? -1 : 1);
	return S;
}

// ---------- what came in ----------
export const flags = (S, k) => { const x = (S.inSet ?? []).filter((x) => x.from <= k).pop(); return { budget: x?.budget !== false, save: x?.save !== false }; };
export const salaryIn = (m) => m?.salary > 0 && m.salIn !== 0 ? +m.salary : 0;
export const otherIn = (m) => r2(total(m?.in ?? [], (e) => e.amount));
const oldSalary = (m) => m.salary > 0 && m.salIn === undefined;
// everything there is to show, newest first. A salary with no date is last
export function listIn(m) {
	const l = (m?.in ?? []).map((e) => ({ id: e.id, kind: e.kind, name: e.name || KINDS[e.kind][0], amount: e.amount, date: e.date, acc: e.acc, came: true }));
	if (m?.salary > 0) l.push({ id: "salary", kind: "salary", name: m.salaryName || KINDS.salary[0], amount: +m.salary, date: m.salIn === 0 ? null : m.salDate ?? null, acc: m.salIn === 0 ? null : m.salAcc ?? null, came: m.salIn !== 0 });
	const at = (e) => e.date ?? (e.came ? "0" : "9");
	return l.map((e, i) => [e, i]).sort(([a, i], [b, j]) => at(a) === at(b) ? i - j : at(a) < at(b) ? 1 : -1).map(([e]) => e);
}

// ---------- the savings plan: S.plan = {start, base, thr, pct}, S.pots = [{id, name, share, saved}] ----------
export const planOn = (S, k) => !!(S.plan && S.pots?.length && k >= S.plan.start);
const planOf = (S, k) => S.months[k]?.plan ?? S.plan;
const takePlan = (S) => ({ base: S.plan.base, thr: S.plan.thr, pct: S.plan.pct, share: Object.fromEntries(S.pots.map((x) => [x.id, +x.share || 0])) });
export function saveFor(p, sum) {
	if (!p || !(sum > 0)) return 0;
	return Math.min(sum, Math.round(sum < p.thr ? p.base * sum / p.thr : p.base + (sum - p.thr) * p.pct / 100));
}
export function splitPots(S, n, p) {
	const o = {}, ps = S.pots, share = (x) => +(p?.share ? p.share[x.id] : x.share) || 0, sum = total(ps, share);
	let left = n;
	ps.forEach((x, i) => {
		const v = !sum ? 0 : i === ps.length - 1 ? left : Math.min(left, Math.round(n * share(x) / sum / 10) * 10);
		o[x.id] = r2(v); left = r2(left - v);
	});
	return o;
}
// what goes to the pots by everything that came in, and what comes off the budget for it.
// Money that is not in the budget does not make the budget smaller either
const toPots = (S, k) => planOn(S, k) ? saveFor(planOf(S, k), r2(salaryIn(S.months[k]) + (flags(S, k).save ? otherIn(S.months[k]) : 0))) : 0;
export const savingOf = (S, k) => planOn(S, k) && S.months[k] ? flags(S, k).budget ? toPots(S, k) : saveFor(planOf(S, k), salaryIn(S.months[k])) : 0;
export const budgetIn = (S, k) => { const m = S.months[k]; return m ? r2(salaryIn(m) + (flags(S, k).budget ? otherIn(m) : 0)) : 0; };
// Puts in the pots, or takes from them, only the difference from what was put for this month before
function settle(S, k) {
	const m = S.months[k];
	if (!planOn(S, k)) return;
	m.plan ??= takePlan(S);
	const w = splitPots(S, toPots(S, k), m.plan), dep = m.dep ?? {}, was = m.dep0 ?? {};
	for (const x of S.pots) x.saved = r2((x.saved || 0) + (w[x.id] || 0) - (dep[x.id] || 0) - (was[x.id] || 0));
	m.dep = Object.fromEntries(Object.entries(w).map(([id, v]) => [id, r2(v - (was[id] || 0))]));
}
// Before the first change in a month: when nothing was written about the savings of its salary, they are taken as already in the pots
function keepOld(S, k) {
	const m = S.months[k];
	if (planOn(S, k) && salaryIn(m) && !m.dep && !m.dep0) m.dep0 = splitPots(S, saveFor(planOf(S, k), salaryIn(m)), m.plan);
}

// ---------- what is left this month: the same everywhere ----------
// came in - spent - savings - recurring expenses that were not charged yet (`wait`). left is null while nothing came in
export function monthLeft(S, k, wait = 0) {
	const m = S.months[k], base = budgetIn(S, k), out = r2(total(m?.cats ?? [], (c) => c.amount)), save = savingOf(S, k), all = r2(salaryIn(m) + otherIn(m));
	return { in: base, all, apart: r2(all - base), out, save, wait: r2(wait), left: base > 0 ? r2(base - out - save - wait) : null };
}
// recurring expenses that were not charged yet in a month, as recurring.ts counts them
export const waiting = (S, k) => r2(total((Array.isArray(S.recurring) ? S.recurring : []).filter((x) => x && typeof x.id === "string" && +x.amount > 0 && +x.day >= 1 && +x.day <= 31 && /^\d{4}-\d{2}$/.test(x.start) && x.on !== false && x.start <= k && !(x.done ?? []).includes(k)), (x) => x.amount));

// ---------- changes. Each returns an error text, or nothing ----------
const monthText = (k) => `${+k.slice(5)}/${k.slice(0, 4)}`;
function badDay(date, today) {
	if (!isDay(date)) return "התאריך לא תקין";
	if (date > today) return "אפשר לרשום רק כסף שכבר נכנס, אז התאריך לא יכול להיות עתידי";
}
export function addIn(S, a, today) {
	const amount = r2(a.amount), date = a.date || today, k = date.slice(0, 7);
	if (!(amount > 0 && amount < 1e8)) return "הסכום צריך להיות גדול מאפס";
	const bad = badDay(date, today);
	if (bad) return bad;
	if (!KINDS[a.kind] || a.kind === "salary") return "הסוג לא מוכר";
	const m = S.months[k], acc = PLACES.includes(a.acc) ? a.acc : "bank";
	if (!m) return `החודש ${monthText(k)} עוד לא נפתח במסך ההוצאות`;
	keepOld(S, k);
	pay(S, amount, acc);
	(m.in ??= []).unshift({ id: a.id, kind: a.kind, name: String(a.name ?? "").trim().slice(0, 40), amount, date, acc, paid: S.wallet?.on ? amount : 0 });
	settle(S, k);
}
export function dropIn(S, k, id) {
	const m = S.months[k], i = (m?.in ?? []).findIndex((e) => e.id === id);
	if (i < 0) return "הרישום הזה כבר לא קיים";
	keepOld(S, k);
	const [e] = m.in.splice(i, 1);
	pay(S, -e.paid, e.acc);
	settle(S, k);
}
export function editIn(S, k, id, a, today) {
	const m = S.months[k], i = (m?.in ?? []).findIndex((e) => e.id === id), e = m?.in?.[i];
	if (!e) return "הרישום הזה כבר לא קיים";
	const n = { ...e, ...Object.fromEntries(["kind", "name", "date", "acc"].filter((x) => a[x] !== undefined).map((x) => [x, a[x]])), amount: a.amount === undefined ? e.amount : r2(a.amount) };
	const to = S.months[String(n.date).slice(0, 7)], bad = badDay(n.date, today);
	if (!(n.amount > 0 && n.amount < 1e8)) return "הסכום צריך להיות גדול מאפס";
	if (bad) return bad;
	if (!KINDS[n.kind] || n.kind === "salary" || !PLACES.includes(n.acc)) return "הסוג או המקום לא מוכרים";
	if (!to) return `החודש ${monthText(n.date.slice(0, 7))} עוד לא נפתח במסך ההוצאות`;
	n.name = String(n.name ?? "").trim().slice(0, 40);
	keepOld(S, k); keepOld(S, n.date.slice(0, 7));
	// what was never added to the balance is not added by an edit either
	if (e.paid && S.wallet?.on) { pay(S, -e.paid, e.acc); pay(S, n.amount, n.acc); n.paid = n.amount; }
	if (to === m) m.in[i] = n; else { m.in.splice(i, 1); (to.in ??= []).unshift(n); }
	settle(S, k);
	if (to !== m) settle(S, n.date.slice(0, 7));
}
// The one salary of a month. a = {amount, name, came, date, acc, inside}. Safe to call again: only the difference counts.
// `inside` matters only for a salary from before: true = it is already in the balance and in the pots, false = it is added now
export function setSalary(S, k, a, today) {
	const m = S.months[k], amount = r2(a.amount), old = oldSalary(m);
	if (!(amount >= 0 && amount < 1e8)) return "הסכום לא תקין";
	const came = amount > 0 && a.came === true, bad = came && a.date ? badDay(a.date, today) : undefined;
	if (bad) return bad;
	if (came && k > today.slice(0, 7)) return "החודש הזה עוד לא התחיל, אז המשכורת שלו עוד לא נכנסה";
	if (came && a.date && a.date.slice(0, 7) !== k) return `התאריך צריך להיות בתוך החודש ${monthText(k)}`;
	const acc = PLACES.includes(a.acc) ? a.acc : m.salAcc ?? "bank";
	if (old && a.inside === false) delete m.dep0;
	else if (old) keepOld(S, k);
	const before = old ? a.inside === false ? 0 : m.salary : m.salIn || 0;
	if (old && !came) { // it is not known that it was added, so nothing is taken back
		delete m.dep0;
	} else {
		pay(S, -before, m.salAcc ?? "bank");
		pay(S, came ? amount : 0, acc);
	}
	m.salary = amount;
	m.salIn = came ? amount : 0;
	if (a.name !== undefined) m.salaryName = String(a.name).trim().slice(0, 30) || KINDS.salary[0];
	if (came) { m.salAcc = acc; if (a.date) m.salDate = a.date; else if (a.date === null) delete m.salDate; }
	else { delete m.salAcc; delete m.salDate; }
	if (!m.dep0) delete m.plan; // the plan of today is for the salary that is entered now
	settle(S, k);
}
// a switch counts from `month` on. Earlier months keep what they had
export function setFlags(S, month, a) {
	const now = flags(S, month), next = { budget: a.budget ?? now.budget, save: a.save ?? now.save };
	for (const k of Object.keys(S.months)) if (k >= month) keepOld(S, k);
	S.inSet = [...(S.inSet ?? []).filter((x) => x.from < month), { from: month, ...next }];
	for (const k of Object.keys(S.months)) if (k >= month && S.months[k].in?.length) settle(S, k);
}
// pots that a change takes below zero
export const lowPots = (before, after) => (after.pots ?? []).filter((x) => x.saved < 0 && x.saved < (before.pots?.find((y) => y.id === x.id)?.saved ?? 0)).map((x) => ({ name: x.name, saved: x.saved }));
// before the plan itself is changed: money that already came in keeps the plan it was counted by
export function keepPlan(S) {
	for (const [k, m] of Object.entries(S.months)) if (planOn(S, k) && !m.plan && (salaryIn(m) || m.in?.length)) m.plan = takePlan(S);
}
// what will happen to a sum, by the switches, in one line. S is without it and N is with it. The switches are not about a salary
export function fateText(S, N, k, money, salary = false) {
	const saved = r2(total(N.pots ?? [], (x) => x.saved) - total(S.pots ?? [], (x) => x.saved));
	const pots = saved > 0 ? `${money(saved)} מתוכו לחיסכון` : "";
	return salary || flags(N, k).budget ? "נוסף לתקציב" + (pots ? ", " + pots : "") : pots ? `לא נספר בתקציב, ${pots}` : `נוסף ${N.wallet?.on ? "ליתרה ו" : ""}לרשימה בלבד, בלי תקציב וחיסכון`;
}
