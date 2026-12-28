// Export and import: one file with everything that is saved on this phone, except what belongs to the phone itself.
import { norm } from "../../../supabase/functions/app5/core.ts";
import { database } from "./db.js";
import { DATA_VERSION, migrate, STEPS } from "./migrate.js";

const APP = "orion-demo", MINE = ["code", "key", "consent", "days", "day_sent", "code_state", "left", "ver", "before-update", "expenses-app-v1", "home_sum"]; // stay on the phone, or are made again
const PROF = { name: "string", theme: "string", accent: "string", acv: "number", tsize: "string", motion: "boolean", sound: "boolean", digest: "boolean", tone: "string", len: "string", custom: "string", voice: "string", rate: "number", auto: "boolean", week: "number", h24: "boolean", cur: "string", intro: "string", speed: "number", star: "string", bg: "string" };
const FREE = new Set(["name", "note", "notes", "title", "text", "location", "salaryName"]);
// ids, colours and icons go into the page as they are, so a file may not bring anything there except plain text
function plainOnly(v, k = "") {
	if (typeof v === "string") { if (v.length > 100000 || (!FREE.has(k) && /[<>"'&`]/.test(v))) throw new Error("bad text in " + k); }
	else if (Array.isArray(v)) v.forEach((x) => plainOnly(x, k));
	else if (v && typeof v === "object") for (const [a, b] of Object.entries(v)) { if (/[<>"'&`]/.test(a) || a === "__proto__") throw new Error("bad key"); plainOnly(b, a); }
}
export function exportData(store) {
	const data = {};
	for (const k of store.keys()) if (!MINE.includes(k)) data[k] = store.getItem(k);
	if (data.prof) { const p = JSON.parse(data.prof); delete p.pin; delete p.pinLen; data.prof = JSON.stringify(p); } // never the lock code
	return { app: APP, data_version: DATA_VERSION, exported_at: new Date().toISOString(), data };
}
// reads the file and checks all of it before anything is changed. Returns { data, info }
export function readFile(text, steps = STEPS, target = DATA_VERSION) {
	let o; try { o = JSON.parse(text); } catch { throw new Error("זה לא קובץ של Orion ניסיון"); }
	if (o?.app !== APP || !o.data || typeof o.data !== "object") throw new Error(o?.app === "venus" ? "זה קובץ של Orion הרגיל. כאן אפשר לייבא רק קובץ של גרסת הניסיון" : "זה לא קובץ של Orion ניסיון");
	if (!Number.isInteger(o.data_version) || o.data_version < 1) throw new Error("הקובץ לא תקין");
	const m = new Map(Object.entries(o.data).filter(([k, v]) => typeof v === "string" && !MINE.includes(k))), mem = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), keys: () => [...m.keys()] };
	mem.setItem("ver", String(o.data_version));
	const r = migrate(mem, steps, target);
	if (r.newer) throw new Error("הקובץ נשמר בגרסה חדשה יותר. צריך לסגור את Orion ולפתוח אותו שוב");
	if (!r.ok) throw new Error("הקובץ לא תקין");
	const db = database(mem), data = {}, count = {};
	try {
		for (const [k, v] of m) {
			if (k.startsWith("db:")) {
				const t = k.slice(3), l = db.check(t, JSON.parse(v));
				if (t === "app_state") for (const x of l) { if (!["me", "mem"].includes(x.user_id)) throw new Error("bad row"); if (x.user_id === "me") { plainOnly(x.state); x.state = norm(x.state); if (!x.state.months || typeof x.state.months !== "object") throw new Error("bad state"); } else x.state = { items: (x.state?.items ?? []).filter((i) => typeof i?.text === "string").map((i) => ({ t: String(i.t ?? "").slice(0, 10), text: i.text.slice(0, 400) })) }; }
				else if (t !== "chat_messages") plainOnly(l.map(({ data: _d, tip: _t, ...x }) => x));
				data[k] = JSON.stringify(l); count[t] = l.length;
			} else if (k === "prof") {
				const p = JSON.parse(v), out = {};
				for (const [a, type] of Object.entries(PROF)) if (typeof p?.[a] === type && (type !== "string" || a === "name" || a === "custom" || /^[^<>"'&]{0,120}$/.test(p[a]))) out[a] = p[a];
				data[k] = JSON.stringify(out);
			} else if (k === "chat_archive") {
				data[k] = JSON.stringify(JSON.parse(v).filter((x) => x && typeof x.text === "string" && !isNaN(Date.parse(x.t)) && ["user", "assistant"].includes(x.role)).map((x) => ({ ...(typeof x.id === "string" ? { id: x.id } : {}), t: x.t, role: x.role, text: x.text, ...(x.s ? { s: 1 } : {}) })));
			} else if (["tk_fold", "welcomed", "chat_wipe"].includes(k)) data[k] = v.slice(0, 40);
		}
	} catch (e) { throw new Error("הקובץ לא תקין, ושום דבר לא השתנה"); }
	const S = data["db:app_state"] ? JSON.parse(data["db:app_state"]).find((x) => x.user_id === "me")?.state : null;
	return { data, info: { events: count.events ?? 0, tasks: count.tasks ?? 0, money: S ? Object.values(S.months).reduce((a, x) => a + (x.log?.length ?? 0) + (x.in?.length ?? 0), 0) : 0, at: o.exported_at } };
}
// all or nothing
export function putFile(store, data) {
	const old = Object.fromEntries(store.keys().filter((k) => !MINE.includes(k)).map((k) => [k, store.getItem(k)]));
	const put = (d, was) => { for (const k of Object.keys(was)) if (!(k in d)) store.removeItem(k); for (const [k, v] of Object.entries(d)) store.setItem(k, v); };
	try { put(data, old); store.removeItem("expenses-app-v1"); store.removeItem("home_sum"); }
	catch (e) { for (const k of Object.keys(data)) if (!(k in old)) store.removeItem(k); put(old, {}); throw new Error("אין מספיק מקום בטלפון. שום דבר לא השתנה"); }
}
