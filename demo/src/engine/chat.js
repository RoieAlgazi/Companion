// The chat of the trial. The server only passes the conversation to Google and counts messages.
// What Google asks to do is checked here field by field, and done here, on the phone.
import { DECL, STEP } from "../../../supabase/functions/demo/tools.js";
import { chargeDue, getRow, MONEY, norm, plain, REC, runTool, setTz, TASKS } from "../../../supabase/functions/app5/core.ts";
import { clip, stepResult } from "../../../supabase/functions/app5/tools.ts";
import * as MON from "../../../supabase/functions/app5/money.js";
import { sb } from "./stubs.js";

export const LIMITS = { calls: 6, history: 12, old: 1500, text: 2000, total: 18000, result: 6000, memory: 2500, pictures: 3, picture: 1200000 };

// ---------- every field that comes back is checked ----------
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, MONTH = /^\d{4}-(0[1-9]|1[0-2])$/, HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
const realDay = (s) => DAY.test(s) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;
const moment = (s) => { const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(s); return !!m && realDay(m[1]) && (m[2] === undefined || HOUR.test(m[2])); };
const FORM = {
	start_at: moment, end_at: moment, from: moment, to: moment, until: realDay, only_date: realDay, due_said: realDay, date: realDay, from_date: realDay, to_date: realDay,
	month: (s) => MONTH.test(s), start: (s) => MONTH.test(s), earliest_time: (s) => HOUR.test(s), latest_time: (s) => HOUR.test(s), color: (s) => /^#[0-9a-f]{6}$/i.test(s) || /^[a-z]{3,10}$/i.test(s),
};
const ACC = ["bank", "bit", "cash"];
const ONE_OF = {
	account: ACC, "move_money.from": ACC, "move_money.to": ACC, unit: ["day", "week", "month"], repeat: ["day", "week", "month", "none"], "get_period_summary.kind": ["week", "month"],
	"list_tasks.when": ["today", "tomorrow", "week", "late", "all", "done"], "manage_recurring.action": ["list", "create", "update", "pause", "resume", "skip", "unskip", "delete"],
	"manage_separate.action": ["create", "show", "hide", "delete"], "manage_money_in.action": ["add", "list", "update", "delete"], "set_wallet.action": ["set", "add", "hide"],
};
const LONG = { notes: 2000, note: 300, text: 400, title: 200, location: 200, icon: 16, id: 80 };
const special = { "update_pot.due": (s) => s === "" || MONTH.test(s), "move_money.from": null, "move_money.to": null, "get_period_summary.period": (s) => s === "" || MONTH.test(s) || realDay(s) };

// returns { args } or { error }. Unknown fields are dropped
export function check(name, raw) {
	const d = DECL.find((x) => x.name === name);
	if (!d) return { error: "כלי לא מוכר: " + clip(name, 40) };
	const no = (k, why) => { throw new Error(`השדה ${k} ${why}. שום דבר לא בוצע`); };
	const one = (s, v, k) => {
		const path = name + "." + k;
		if (s.type === "OBJECT") return obj(s, v, k);
		if (s.type === "ARRAY") { if (!Array.isArray(v)) no(k, "צריך להיות רשימה"); if (v.length > 31) no(k, "ארוך מדי"); return v.map((x) => one(s.items, x, k)); }
		if (s.type === "NUMBER") { if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 1e7) no(k, "צריך להיות מספר סביר"); if (/weekdays$/.test(k) && !(Number.isInteger(v) && v >= 0 && v <= 6)) no(k, "צריך להיות יום מ-0 עד 6"); return v; }
		if (s.type === "BOOLEAN") { if (typeof v !== "boolean") no(k, "צריך להיות כן או לא"); return v; }
		if (typeof v !== "string") no(k, "צריך להיות טקסט");
		const t = v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim();
		if (t.length > (LONG[k] ?? 200)) no(k, "ארוך מדי");
		const list = s.enum ?? ONE_OF[path] ?? (path in special ? null : ONE_OF[k]);
		if (list && !list.includes(t)) no(k, "לא מוכר");
		const f = path in special ? special[path] : name === "add_task" || name === "update_task" ? k === "due" ? realDay : FORM[k] : FORM[k];
		if (k === "icon" && /[<>"'&`]/.test(t)) no(k, "צריך להיות אימוג'י אחד");
		if (f && t !== "" && !f(t)) no(k, "לא בפורמט הנכון");
		return t;
	};
	const obj = (s, v, at) => {
		if (!v || typeof v !== "object" || Array.isArray(v)) no(at, "לא תקין");
		const out = {};
		for (const [k, p] of Object.entries(s.properties)) if (v[k] !== undefined && v[k] !== null) {
			const x = one(p, v[k], k);
			if (x === "" && (FORM[k] || ONE_OF[k])) continue; // an empty date means "not said"
			out[k] = x;
		}
		for (const k of s.required ?? []) if (k !== "step" && k !== "confirmed" && (out[k] === undefined || out[k] === "")) no(k, "חסר");
		return out;
	};
	try { const { step: _step, confirmed: _c, pot_below_zero_confirmed: _p, ...args } = obj(d.parameters, raw ?? {}, name); return { args }; }
	catch (e) { return { error: e.message }; }
}

// ---------- deleting: the phone finds exactly what it is, shows it, and only a tap on the button deletes ----------
const only = (l, name) => { const q = plain(name), a = l.filter((x) => plain(x.name) === q); return a.length ? a : l.filter((x) => q && plain(x.name).includes(q)); };
const STATE = async () => norm((await getRow())?.state ?? {});
const thisMonth = (tz) => new Date().toLocaleDateString("en-CA", { timeZone: tz }).slice(0, 7);
export const isDelete = (name, a) => name === "delete_calendar_event" || name === "delete_task" || name === "reset_month" || (/^manage_(separate|recurring|money_in)$/.test(name) && a.action === "delete");
// { ask: the question, args: what will really run } or { error } or { result: more than one fits }
export async function target(name, a, tz) {
	const many = (l, f) => ({ result: { error: "כמה פריטים מתאימים ושום דבר לא נמחק. שאל את המשתמש איזה מהם", choices: l.slice(0, 8).map(f) } });
	const none = { result: { error: "לא נמצא פריט כזה, ושום דבר לא נמחק" } };
	if (name === "delete_calendar_event") {
		const { data: e } = await sb.from("events").select("id,title,start_at,recur").eq("user_id", "me").eq("id", a.id ?? "").maybeSingle();
		if (!e) return none;
		if (a.only_date && !e.recur) return { result: { error: "האירוע הזה לא קבוע, אפשר למחוק אותו בלי only_date" } };
		const day = new Date(a.only_date ? a.only_date + "T12:00:00" : e.start_at).toLocaleDateString("he-IL", { day: "numeric", month: "long", ...(a.only_date ? {} : { timeZone: tz }) });
		return { ask: a.only_date ? `למחוק את "${e.title}" רק ב-${day}?` : e.recur ? `למחוק את כל הסדרה "${e.title}"?` : `למחוק את האירוע "${e.title}" (${day})?`, args: { ...a, confirmed: true } };
	}
	if (name === "delete_task") {
		const l = [...await TASKS.open(), ...await TASKS.pick("done")];
		let hit = a.id ? l.filter((t) => t.id === a.id) : TASKS.match(l, a.name).list;
		if (hit.length > 1 && a.due_said) { const d = hit.filter((t) => t.due === a.due_said); if (d.length) hit = d; }
		if (!hit.length) return none;
		if (hit.length > 1) return many(hit, (t) => ({ id: t.id, title: t.title, due: t.due ?? "בלי תאריך" }));
		return { ask: `למחוק את המשימה "${hit[0].title}"?` + (hit[0].recur ? " גם הפעמים הבאות יימחקו." : ""), args: { name: hit[0].title, id: hit[0].id, confirmed: true } };
	}
	const S = await STATE(), k = a.month || thisMonth(tz), m = S.months?.[k];
	if (name === "reset_month") return m ? { ask: `לאפס את כל ההוצאות של ${new Date(k + "-15").toLocaleDateString("he-IL", { month: "long", year: "numeric" })}? הכסף שנכנס נשאר.`, args: { month: k, confirmed: true }, yes: "איפוס" } : none;
	if (name === "manage_separate") {
		const hit = only(m?.seps ?? [], a.name);
		return !hit.length ? none : hit.length > 1 ? many(hit, (x) => ({ name: x.name })) : { ask: `למחוק את הנושא "${hit[0].name}" ואת כל הרישומים שלו?`, args: { action: "delete", name: hit[0].name, confirmed: true } };
	}
	if (name === "manage_recurring") {
		const hit = only(REC.list(S, Date.now()), a.name);
		return !hit.length ? none : hit.length > 1 ? many(hit, (x) => ({ name: x.name, amount: x.amount })) : { ask: `למחוק את ההוצאה הקבועה "${hit[0].name}" (${hit[0].amount} ₪)?`, args: { action: "delete", name: hit[0].name, confirmed: true } };
	}
	const l = m ? MON.listIn(m) : [], q = plain(a.find ?? a.name), hit = a.id ? l.filter((e) => e.id === a.id) : l.filter((e) => q && (plain(e.name).includes(q) || plain(MON.KINDS[e.kind][0]).includes(q)));
	return !hit.length ? none : hit.length > 1 ? many(hit, (e) => ({ id: e.id, name: e.name, amount: e.amount, date: e.date })) : { ask: `למחוק את "${hit[0].name}" (${hit[0].amount} ₪) מהכסף שנכנס?`, args: { action: "delete", id: hit[0].id, month: k, confirmed: true } };
}

// ---------- only what the answer needs is sent ----------
export function shorten(v, max = LIMITS.result) {
	const o = structuredClone(v);
	for (let i = 0; i < 40 && JSON.stringify(o).length > max; i++) {
		let best = null;
		(function walk(x) { if (Array.isArray(x)) { if (x.length > 1 && (!best || JSON.stringify(x).length > JSON.stringify(best).length)) best = x; x.forEach(walk); } else if (x && typeof x === "object") Object.values(x).forEach(walk); })(o);
		if (!best) return { note: "התוצאה ארוכה מדי ולא נשלחה כולה", start: JSON.stringify(o).slice(0, max - 100) };
		best.length = Math.ceil(best.length / 2);
		if (o && typeof o === "object" && !Array.isArray(o)) o.shortened = "הרשימות כאן חלקיות";
	}
	return o;
}
const sizeOf = (c) => JSON.stringify(c, (k, v) => k === "data" || k === "thoughtSignature" ? undefined : v).length;
export function contentsOf(messages) {
	const l = messages.filter((m) => m.text || m.files?.length).slice(-LIMITS.history), last = l.length - 1;
	const out = l.map((m, i) => {
		if (m.role !== "user") return { role: "model", parts: [{ text: String(m.text).slice(0, LIMITS.old) }] };
		const parts = [];
		for (const f of (m.files ?? []).slice(0, LIMITS.pictures)) parts.push(...(i === last && f.data ? [{ text: "תמונה מצורפת:" }, { inlineData: { mimeType: "image/jpeg", data: f.data } }] : [{ text: "(צורפה קודם תמונה. היא כבר לא זמינה)" }]));
		parts.push({ text: m.text ? String(m.text).slice(0, i === last ? LIMITS.text : LIMITS.old) : "(המשתמש שלח תמונה בלי לכתוב כלום)" });
		return { role: "user", parts };
	});
	while (out.length && out[0].role !== "user") out.shift();
	return out;
}
const fit = (c, keep) => { while (sizeOf(c) > LIMITS.total && c.length > keep) { c.shift(); while (c.length > keep && (c[0].role !== "user" || c[0].parts[0]?.functionResponse)) c.shift(); } return c; };

/* o: { messages, profile, tz, send(body) -> what the server answered, emit(step), confirm(question, yes) -> true | false } */
export async function chat(o) {
	const tz = o.tz, emit = o.emit ?? (() => {}); setTz(tz);
	const items = ((await getRow("mem"))?.state?.items ?? []).map((x) => clip(x.text, 200));
	let memory = items.slice(-20); while (memory.join("\n").length > LIMITS.memory) memory = memory.slice(1);
	const contents = contentsOf(o.messages);
	if (!contents.length) throw new Error("אין מה לשלוח");
	let turn = null, n = 0, charged = false, own = 1;
	// an id that the model picked from several by itself is not accepted: the bot has to ask first
	const last = String(contents.at(-2)?.role === "model" ? contents.at(-2).parts[0]?.text ?? "" : ""), asked = { any: last.includes("?"), delete: false }, used = new Set();
	for (let i = 0; i < LIMITS.calls; i++) {
		fit(contents, own);
		const r = await o.send({ now: new Date().toISOString(), tz, profile: o.profile, memory, contents, ...(turn ? { turn } : {}), last: i === LIMITS.calls - 1 });
		turn = r.turn;
		const parts = Array.isArray(r.parts) ? r.parts : [], calls = parts.filter((p) => p.functionCall);
		if (!calls.length) return parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("").trim() || "לא הצלחתי לענות, נסה שוב.";
		contents.push({ role: "model", parts });
		const out = [];
		for (const { functionCall: c } of calls.slice(0, 12)) {
			const id = ++n, name = String(c.name), ok = check(name, c.args);
			emit({ type: "step", id, text: clip(c.args?.step, 110) || STEP[name] || "עובד על זה" });
			let res = ok.error ? { error: ok.error } : null, now = [];
			if (!res && !charged && MONEY.has(name)) { charged = true; try { now = await chargeDue(); } catch { /* the question still gets an answer */ } }
			// hours that were found for the tasks are only an offer until the user agrees
			if (!res && name === "create_calendar_event" && !asked.any && used.has("list_tasks") && used.has("find_free_slots")) res = { error: "המשתמש עוד לא אישר. הצע לו את השעות ושאל אם להוסיף ליומן, ורק אחרי שיאשר צור את האירועים." };
			let args = ok.args;
			if (!res && isDelete(name, args)) {
				const t = await target(name, args, tz); args = t.args;
				res = t.result ?? (await o.confirm(t.ask, t.yes ?? "מחיקה") === true ? await runTool(name, args, tz, undefined, { any: true, delete: true }) : { error: "המשתמש בחר לא למחוק. שום דבר לא נמחק. אל תנסה שוב בלי שיבקש" });
			} else if (!res) res = await runTool(name, args, tz, undefined, asked);
			if (/מתחת לאפס/.test(res?.error ?? "")) { // a pot would go below zero: also a question for the person, with a button
				if (await o.confirm(res.error.split(". שום")[0] + ". להמשיך?", "להמשיך") === true) res = await runTool(name, { ...args, confirmed: true, pot_below_zero_confirmed: true }, tz, undefined, { any: true, delete: true });
				else res = { error: "המשתמש בחר לא להמשיך. שום דבר לא השתנה" };
			}
			used.add(name); if (res?.choices) asked.any = false;
			if (now.length && !res?.error) res = { ...res, recurring_registered_now: now };
			let said = "בוצע"; try { said = stepResult(name, res); } catch { /* the plain word is enough */ }
			emit({ type: "done", id, ok: !res?.error, result: said });
			out.push({ functionResponse: { name, ...(c.id ? { id: String(c.id) } : {}), response: { result: shorten(res) } } });
		}
		contents.push({ role: "user", parts: out });
		own += 2; // the message itself and what was done for it always stay
	}
	return "הפעולה ארכה יותר מדי, נסה לנסח שוב.";
}
