// Chat history and automatic backups (tables chat_messages and backups).
import { sb } from "./config.ts";
import { rows } from "./summary.ts";
import { taskRows } from "./tasks.ts";

const USER = "me";
const KEEP = 14;
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
// Postgres text cannot hold NUL or broken surrogate pairs
// deno-lint-ignore no-explicit-any
const clean = (v: any, n: number) => String(v ?? "").slice(0, n).replaceAll("\u0000", "").toWellFormed();

// ---------- chat history: text only ----------
export async function wipedAt(): Promise<string | null> {
	const { data, error } = await sb.from("chat_messages").select("t").eq("user_id", USER).eq("role", "wipe").order("t", { ascending: false }).limit(1);
	fail(error);
	return data?.[0] ? new Date(data[0].t).toISOString() : null;
}
// deno-lint-ignore no-explicit-any
export async function historyAdd(items: any) {
	const wiped = await wipedAt(), from = wiped ? Date.parse(wiped) : -Infinity;
	// deno-lint-ignore no-explicit-any
	const rows = new Map<string, any>();
	for (const m of (Array.isArray(items) ? items : []).slice(0, 500)) {
		const t = Date.parse(m?.t), id = clean(m?.id, 80);
		if (!id || !(t > from) || (m.role !== "user" && m.role !== "assistant") || typeof m.text !== "string") continue;
		rows.set(id, { id, user_id: USER, t: new Date(t).toISOString(), role: m.role, text: clean(m.text, 40000) });
	}
	if (rows.size) fail((await sb.from("chat_messages").upsert([...rows.values()], { onConflict: "id", ignoreDuplicates: true })).error);
	return { saved: true, wiped_at: wiped };
}
// newest first; `before` continues to older messages (the client drops the repeated edge by id)
export async function historyList(before: unknown, limit: unknown) {
	const n = Math.min(Math.max(Math.trunc(Number(limit)) || 600, 1), 600);
	let q = sb.from("chat_messages").select("id,t,role,text").eq("user_id", USER).neq("role", "wipe");
	if (before) q = q.lte("t", new Date(String(before)).toISOString());
	const { data, error } = await q.order("t", { ascending: false }).order("id").limit(n);
	fail(error);
	return { items: (data ?? []).map((m) => ({ ...m, t: new Date(m.t).toISOString() })), wiped_at: await wipedAt() };
}
// the mark stays, so a phone that was offline cannot bring deleted messages back
export async function historyDelete(before: unknown) {
	const t = new Date(String(before)).toISOString();
	fail((await sb.from("chat_messages").upsert({ id: "wipe-" + t, user_id: USER, t, role: "wipe" }, { onConflict: "id", ignoreDuplicates: true })).error);
	fail((await sb.from("chat_messages").delete().eq("user_id", USER).lte("t", t).neq("id", "wipe-" + t)).error);
	// the shortcut keeps the last sentences for a day. The ids stay, so an undo still works
	const q = await sb.from("quick_requests").update({ said: "", reply: null, ask: null }).eq("user_id", USER).eq("status", "done").lte("at", t);
	if (q.error) console.error("quick wipe", q.error.message);
	return { deleted: true, wiped_at: await wipedAt() };
}

// ---------- backups ----------
// only these settings are kept: never the lock code, the function address or a password
const SETTINGS = ["name", "tone", "len", "custom", "week", "h24", "cur", "accent", "theme", "tsize", "speed", "star", "bg", "nm", "voice", "elId", "rate", "auto", "intro", "motion", "sound", "digest"];
// deno-lint-ignore no-explicit-any
function pickSettings(p: any) {
	if (!p || typeof p !== "object") return null;
	const o = Object.fromEntries(SETTINGS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
	return Object.keys(o).length ? o : null;
}
export async function snapshot() {
	// deno-lint-ignore no-explicit-any
	const events: any[] = [];
	for (let i = 0;; i += 1000) {
		const { data, error } = await sb.from("events").select("*").eq("user_id", USER).order("start_at").order("id").range(i, i + 999);
		fail(error);
		events.push(...(data ?? []));
		if ((data ?? []).length < 1000) break;
	}
	const { data, error } = await sb.from("app_state").select("user_id,state").in("user_id", [USER, "mem"]);
	fail(error);
	const set = await sb.from("notify_settings").select("settings").eq("user_id", USER).maybeSingle();
	fail(set.error);
	const sums = await rows(), tasks = await taskRows();
	const get = (id: string) => data?.find((r) => r.user_id === id)?.state;
	return { events, state: get(USER) ?? null, memories: get("mem")?.items ?? [], notify: set.data?.settings ?? null, summaries: sums, tasks };
}
export async function lastSettings() {
	const { data, error } = await sb.from("backups").select("created_at,settings:data->settings").eq("user_id", USER)
		.not("data->settings", "is", null).order("created_at", { ascending: false }).limit(1);
	fail(error);
	return { settings: data?.[0]?.settings ?? null, created_at: data?.[0]?.created_at ?? null };
}
export async function prune() {
	const { data, error } = await sb.from("backups").select("id").eq("user_id", USER).order("created_at", { ascending: false }).range(KEEP, KEEP + 200);
	fail(error);
	if (data?.length) fail((await sb.from("backups").delete().in("id", data.map((r) => r.id))).error);
}
// Throws when it cannot save, so nothing is replaced without a backup.
export async function backup(reason: string, tz: string, settings?: unknown, clear = true) {
	const day = reason === "daily" ? new Date().toLocaleDateString("en-CA", { timeZone: tz }) : null;
	if (day) {
		const { data, error } = await sb.from("backups").select("id").eq("user_id", USER).eq("day", day).limit(1);
		fail(error);
		if (data?.length) return { backup: null, skipped: true };
	}
	const snap = await snapshot();
	// a server-side backup has no settings of its own, so it keeps the last known ones
	const set = pickSettings(settings) ?? (await lastSettings()).settings;
	const info = {
		events: snap.events.length, memories: snap.memories.length, settings: !!set, tasks: snap.tasks.length,
		// deno-lint-ignore no-explicit-any
		expenses: Object.values(snap.state?.months ?? {}).reduce((n: number, m: any) => n + (m?.log?.length ?? 0), 0),
		// deno-lint-ignore no-explicit-any
		money_in: Object.values(snap.state?.months ?? {}).reduce((n: number, m: any) => n + (m?.in?.length ?? 0) + (m?.salary > 0 ? 1 : 0), 0),
	};
	const { data, error } = await sb.from("backups").insert({ user_id: USER, reason, day, info, data: { ...snap, ...(set ? { settings: set } : {}) } }).select("id,created_at,reason,info").single();
	if (error?.code === "23505") return { backup: null, skipped: true }; // two opens at the same moment
	fail(error);
	if (clear) await prune();
	return { backup: data };
}
export async function backupList() {
	const { data, error } = await sb.from("backups").select("id,created_at,reason,info").eq("user_id", USER).order("created_at", { ascending: false }).limit(KEEP);
	fail(error);
	return { backups: data ?? [] };
}
export async function backupGet(id: unknown) {
	const { data, error } = await sb.from("backups").select("data").eq("user_id", USER).eq("id", String(id)).maybeSingle();
	fail(error);
	if (!data) throw new Error("הגיבוי לא נמצא");
	return data.data;
}
// Did this save empty a month, drop a month, or remove several entries at once? (month reset or import in the expenses screen)
// deno-lint-ignore no-explicit-any
export function bigLoss(old: any, now: any) {
	const next = now?.months ?? {};
	let lost = 0;
	// deno-lint-ignore no-explicit-any
	for (const [k, m] of Object.entries(old?.months ?? {}) as [string, any][]) {
		// deno-lint-ignore no-explicit-any
		const used = (x: any) => !!(x?.log?.length || x?.in?.length || [...(x?.cats ?? []), ...(x?.seps ?? [])].some((c: any) => c.amount));
		if (!used(m)) continue;
		if (!used(next[k])) return true;
		// deno-lint-ignore no-explicit-any
		const ids = new Set([...(next[k].log ?? []), ...(next[k].in ?? [])].map((e: any) => e.id));
		// deno-lint-ignore no-explicit-any
		lost += [...(m.log ?? []), ...(m.in ?? [])].filter((e: any) => !ids.has(e.id)).length;
	}
	return lost > 1;
}
