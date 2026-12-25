// Recurring expenses: payments that are written to the expenses log by themselves every month.
// The list lives inside the expenses JSON (state.recurring), so every backup already includes it.
// This file only changes the state object it is given. index.ts loads and saves it with the version check.
// deno-lint-ignore-file no-explicit-any
type Helpers = {
	r2: (n: number) => number;
	uid: () => string;
	plain: (v: any) => string;
	accOf: (v: any) => string | null;
	pay: (S: any, d: number, acc?: string) => void;
	month: (S: any, key: string, past: boolean) => any; // opens the month when it is missing
	dateOf: (ms: number) => string; // date in Israel
	noon: (date: string) => number; // 12:00 in Israel, so the date stays right also on a phone abroad
};
type Done = { id: string; name: string; amount: number; date: string };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const NOTE = "הוצאה קבועה";
const nextMonth = (k: string) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 1)).toISOString().slice(0, 7);
// day 29 to 31 in a short month: its last day
export const dueDate = (key: string, day: number) => {
	const last = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate();
	return `${key}-${String(Math.min(day, last)).padStart(2, "0")}`;
};
const text = (v: any, n: number) => String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);

export function recurring(h: Helpers) {
	const valid = (it: any) => !!it && typeof it.id === "string" && +it.amount > 0 && +it.day >= 1 && +it.day <= 31 && MONTH.test(it.start);
	const items = (S: any): any[] => Array.isArray(S?.recurring) ? S.recurring.filter(valid) : [];
	const handled = (it: any, key: string) => (it.done ?? []).includes(key);
	const mark = (it: any, key: string) => { if (!handled(it, key)) it.done = [...(it.done ?? []), key]; };
	// by exact name, and then by the names the category had before it was renamed
	const catOf = (cats: any[], it: any) => {
		for (const n of [it.cat, ...(it.was ?? [])]) {
			const c = cats.find((x: any) => h.plain(x.name) === h.plain(n));
			if (c) return c;
		}
	};
	const place = (S: any, it: any) => S.wallet?.on ? { acc: h.accOf(it.acc) ?? "bank" } : {};

	function register(S: any, it: any, key: string, now: number): Done | null {
		const id = `rec-${it.id}-${key}`, date = dueDate(key, +it.day), amount = h.r2(it.amount);
		mark(it, key);
		const m = h.month(S, key, key !== h.dateOf(now).slice(0, 7));
		if (m.log.some((e: any) => e.id === id)) return null;
		let c = catOf(m.cats, it);
		if (!c) { // the category was deleted, or this month was opened before it was added
			const twin = Object.values(S.months).map((x: any) => catOf(x.cats, it)).find(Boolean) as any;
			c = { id: h.uid(), name: it.cat, icon: twin?.icon ?? it.icon, amount: 0 };
			m.cats.push(c);
		}
		c.amount = h.r2(c.amount + amount);
		const acc = place(S, it);
		h.pay(S, -amount, acc.acc);
		// `name` is the category, like every entry in the log. `rec` marks it as recurring
		const e = { id, type: "cat", catId: c.id, name: c.name, icon: it.icon, amount, note: `${it.name} · ${NOTE}`, ts: h.noon(date), ...acc, rec: it.id, recName: it.name, at: now };
		const i = m.log.findIndex((x: any) => (+x.ts || 0) <= e.ts); // newest first
		m.log.splice(i < 0 ? m.log.length : i, 0, e);
		return { id, name: it.name, amount, date };
	}
	// everything whose day has come and was not handled yet, oldest first
	function due(S: any, now: number) {
		const today = h.dateOf(now), cur = today.slice(0, 7), out: { it: any; key: string; date: string }[] = [];
		for (const it of items(S)) {
			if (it.on === false) continue;
			for (let k = it.start; k <= cur; k = nextMonth(k)) {
				const date = dueDate(k, +it.day);
				if (date <= today && !handled(it, k)) out.push({ it, key: k, date });
			}
		}
		return out.sort((a, b) => a.date.localeCompare(b.date));
	}
	const applyDue = (S: any, now: number) => due(S, now).map((x) => register(S, x.it, x.key, now)).filter((x): x is Done => !!x);

	// not charged yet this month: money that is already taken
	function pending(S: any, key: string) {
		const list = items(S).filter((it) => it.on !== false && it.start <= key && !handled(it, key));
		const sum = (l: any[]) => h.r2(l.reduce((a, it) => a + +it.amount, 0));
		return {
			total: sum(list),
			inCategory: (c: any) => sum(list.filter((it) => catOf(S.months?.[key]?.cats ?? [], it) === c)),
			list: list.map((it) => ({ name: it.name, amount: +it.amount, date: dueDate(key, +it.day) })),
		};
	}

	function nextCharge(it: any, today: string): string | null {
		if (it.on === false) return null;
		let k = today.slice(0, 7);
		if (it.start > k) k = it.start;
		while (handled(it, k) || dueDate(k, +it.day) < today) k = nextMonth(k);
		return dueDate(k, +it.day);
	}
	const view = (it: any, today: string) => ({
		id: it.id, name: it.name, icon: it.icon, amount: +it.amount, day: +it.day, category: it.cat, account: it.acc, start: it.start,
		active: it.on !== false, next_charge: nextCharge(it, today),
		skipped_months: (it.skip ?? []).filter((k: string) => dueDate(k, +it.day) >= today).sort(),
	});
	const list = (S: any, now: number) => { const t = h.dateOf(now); return items(S).map((it) => view(it, t)); };
	// written lately, so the app can tell about it also when another device or the chat wrote it
	const recent = (S: any, now: number) => Object.values(S.months ?? {}).flatMap((m: any) => (m.log ?? []).filter((e: any) => e.rec && e.at > now - 7 * 864e5))
		.map((e: any) => ({ id: e.id, name: e.recName, amount: e.amount, date: h.dateOf(e.ts), at: e.at }));

	// ---------- add, edit, pause, skip, delete: the profile card and the bot use the same code ----------
	function manage(S: any, a: any, now: number): any {
		const before = applyDue(S, now); // what is already due is written first, with the old amount and day
		const today = h.dateOf(now), cur = today.slice(0, 7);
		const end = (it: any, more: any = {}) => ({ ok: true, item: view(it, today), registered_now: [...before, ...applyDue(S, now)], ...more });
		const all = Array.isArray(S.recurring) ? S.recurring : (S.recurring = []);
		const same = (n: any, not?: any) => all.find((x: any) => x !== not && h.plain(x.name) === h.plain(n));

		// checks the given fields and puts them in o. Returns an error text, or nothing
		const fill = (o: any): string | undefined => {
			if (a.amount !== undefined) { const v = h.r2(Number(a.amount)); if (!(v > 0 && v < 1e8)) return "הסכום צריך להיות גדול מאפס"; o.amount = v; }
			if (a.day !== undefined) { const v = Number(a.day); if (!Number.isInteger(v) || v < 1 || v > 31) return "היום בחודש צריך להיות מספר בין 1 ל-31"; o.day = v; }
			if (a.icon) o.icon = text(a.icon, 16);
			if (a.account !== undefined) { const v = h.accOf(a.account); if (!v) return "מקום הכסף צריך להיות bank, bit או cash"; o.acc = v; }
			if (a.start && !MONTH.test(a.start)) return "חודש ההתחלה צריך להיות בפורמט YYYY-MM";
			if (a.category !== undefined) {
				const m = h.month(S, cur, false), q = h.plain(a.category);
				if (!q) return "חסרה קטגוריה";
				const c = m.cats.find((x: any) => h.plain(x.name) === q);
				if (!c && a.create_category !== true) return `הקטגוריה "${text(a.category, 30)}" לא קיימת. הקיימות: ${m.cats.map((x: any) => x.name).join(", ")}. אפשר לבחור אחת מהן, או ליצור את החדשה אם המשתמש מסכים (create_category=true).`;
				if (!c) m.cats.push({ id: h.uid(), name: text(a.category, 30), icon: text(a.category_icon, 16) || "📁", amount: 0 });
				o.cat = c?.name ?? text(a.category, 30);
				delete o.was;
			}
		};

		if (a.action === "create") {
			const name = text(a.name, 40);
			const missing = [!name && "שם", a.amount === undefined && "סכום", a.day === undefined && "יום בחודש", !a.category && "קטגוריה"].filter(Boolean);
			if (missing.length) return { error: `חסר: ${missing.join(", ")}. צריך לשאול את המשתמש.` };
			if (same(name)) return { error: `כבר יש הוצאה קבועה בשם "${name}"` };
			const it: any = { id: h.uid(), name, icon: "🔁", amount: 0, day: 1, cat: "", acc: "bank", start: cur, on: true, done: [], skip: [] };
			const bad = fill(it);
			if (bad) return { error: bad };
			const passed = dueDate(cur, it.day) < today;
			// a day that already passed may have been written by hand, so this month is included only when asked for
			it.start = a.start ? (a.start < cur ? cur : a.start) : passed ? nextMonth(cur) : cur;
			all.push(it);
			return end(it, passed && !a.start ? { note: `היום ${it.day} כבר עבר החודש, ולכן ההוצאה מתחילה מהחודש הבא. כדי לרשום גם את החודש הזה: update עם start=${cur}` } : {});
		}

		const q = h.plain(a.name);
		const it = a.id ? all.find((x: any) => x.id === a.id) : same(a.name) ?? (() => { const l = q ? all.filter((x: any) => h.plain(x.name).includes(q)) : []; return l.length === 1 ? l[0] : undefined; })();
		if (!it) return { error: `לא נמצאה הוצאה קבועה בשם "${text(a.name, 40)}". הקיימות: ${all.map((x: any) => x.name).join(", ") || "אין"}` };

		switch (a.action) {
			case "update": {
				const o = { ...it };
				if (a.new_name !== undefined) {
					o.name = text(a.new_name, 40);
					if (!o.name) return { error: "חסר שם" };
					if (same(o.name, it)) return { error: `כבר יש הוצאה קבועה בשם "${o.name}"` };
				}
				const bad = fill(o);
				if (bad) return { error: bad };
				if (a.start && a.start !== it.start) o.start = a.start < cur ? cur : a.start; // months that already passed are never added later
				if (!("was" in o)) delete it.was;
				Object.assign(it, o);
				return end(it);
			}
			case "pause": it.on = false; return end(it);
			case "resume":
				if (it.on === false) {
					// what passed during the pause is not charged. A charge of today is
					for (let k = it.start; k <= cur; k = nextMonth(k)) if (dueDate(k, +it.day) < today) mark(it, k);
					it.on = true;
				}
				return end(it);
			case "skip": {
				const k = a.month || nextCharge(it, today)?.slice(0, 7);
				if (!k) return { error: "ההוצאה מושהית, אין חיוב לדלג עליו" };
				if (!MONTH.test(k)) return { error: "month צריך להיות YYYY-MM" };
				if ((it.skip ?? []).includes(k)) return { error: "כבר נקבע דילוג על החודש הזה" };
				if (handled(it, k)) return { error: "ההוצאה כבר נרשמה בחודש הזה. כדי לבטל אותה מוחקים את התנועה ביומן ההוצאות" };
				if (k < cur || k < it.start) return { error: "אין חיוב בחודש הזה" };
				mark(it, k); it.skip = [...(it.skip ?? []), k];
				return end(it, { skipped: k });
			}
			case "unskip": {
				const k = a.month || view(it, today).skipped_months[0];
				if (!k || !(it.skip ?? []).includes(k)) return { error: "לא נקבע דילוג על החודש הזה" };
				if (dueDate(k, +it.day) < today) return { error: "היום הזה כבר עבר" };
				it.skip = it.skip.filter((x: string) => x !== k); it.done = it.done.filter((x: string) => x !== k);
				return end(it, { restored: k });
			}
			case "delete":
				if (a.confirmed !== true) return { error: "מחיקה דורשת אישור מפורש של המשתמש. שאל אותו קודם." };
				S.recurring = all.filter((x: any) => x !== it);
				return { ok: true, deleted: it.name, registered_now: before, note: "מה שכבר נרשם ביומן ההוצאות נשאר." };
		}
		return { error: "פעולה לא מוכרת" };
	}

	// The expenses screen saves or imports the whole JSON. The list must not disappear, and a renamed category is followed
	function keep(old: any, next: any) {
		if (!next || typeof next !== "object") return next;
		if (!Array.isArray(next.recurring) && Array.isArray(old?.recurring)) next.recurring = old.recurring;
		for (const [k, m] of Object.entries(next.months ?? {}) as [string, any][]) for (const c of m?.cats ?? []) {
			const was = old?.months?.[k]?.cats?.find((x: any) => x.id === c.id)?.name;
			if (!was || was === c.name) continue;
			for (const it of items(next)) if (h.plain(it.cat) === h.plain(was)) { it.was = [...new Set([was, ...(it.was ?? [])])].slice(0, 10); it.cat = c.name; }
		}
		return next;
	}

	return { due, applyDue, pending, list, recent, manage, keep };
}
