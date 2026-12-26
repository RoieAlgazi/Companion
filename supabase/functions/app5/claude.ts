// The connection to Claude, on the side of the app: the card in the profile and the notifications about what Claude wrote.
// The server that Claude itself talks to is ../claude. It keeps its rows in claude_log through this file.
// deno-lint-ignore-file no-explicit-any
import { sb } from "./config.ts";
import { type Added, fail } from "./quick.ts";

export type LogRow = { id: string; at: string; kind: Added["type"] | "undo"; item: string | null; what: Added | Record<string, never>; ok: boolean | null; undone_at: string | null };
const USER = "me", COLS = "id,at,kind,item,what,ok,undone_at", MIN = 60000;
const rpc = async (name: string, args?: any) => { const { data, error } = await sb.rpc(name, args); fail(error); return data as any; };
const log = () => sb.from("claude_log");

// ---------- the card in the profile ----------
async function info() {
	const [s, l, push] = await Promise.all([
		rpc("claude_state"), log().select(COLS).eq("user_id", USER).order("at", { ascending: false }).limit(20),
		sb.from("push_subscriptions").select("user_id").eq("user_id", USER).maybeSingle(),
	]);
	fail(l.error);
	const rows = (l.data ?? []) as LogRow[];
	return { ...s, writes: rows.map(({ id: _i, item: _t, ...r }) => r), changed: rows[0]?.at ?? null, push: !!push.data };
}
export async function claudeAction(b: any): Promise<any> {
	switch (b.action) {
		case "claude_info": break;
		case "claude_window": await rpc("claude_window"); break;
		case "claude_write":
			if (typeof b.on !== "boolean") return { error: "ערך לא תקין" };
			fail((await sb.from("claude_link").upsert({ user_id: USER, can_write: b.on })).error);
			break;
		case "claude_cut": await rpc("claude_cut"); break;
		default: return { error: "פעולה לא מוכרת" };
	}
	return await info();
}

// ---------- the list of what was written ----------
// The row is there before the writing, so nothing is ever written without a trace. Afterwards it gets what was really saved
export async function logStart(kind: Added["type"], what: Added) {
	fail((await log().delete().eq("user_id", USER).lt("at", new Date(Date.now() - 90 * 864e5).toISOString())).error);
	const { data, error } = await log().insert({ user_id: USER, kind, what }).select("id").single();
	fail(error);
	return data!.id as string;
}
export async function logEnd(id: string, r: { ok: true; item: string; what: Added } | { ok: false } | { ok: null; item: string }) {
	fail((r.ok === false ? await log().delete().eq("id", id) : await log().update(r.ok ? { ok: true, item: r.item, what: r.what } : { item: r.item }).eq("id", id)).error);
}
export async function logUndo(what: Added) {
	fail((await log().insert({ user_id: USER, kind: "undo", what, ok: true })).error);
	const { data, error } = await log().select("id").eq("user_id", USER).neq("kind", "undo").eq("what->>type", what.type).is("undone_at", null).order("at", { ascending: false }).limit(1);
	fail(error);
	if (data?.length) fail((await log().update({ undone_at: new Date().toISOString() }).eq("id", data[0].id)).error);
}

// ---------- the notifications ----------
// What was not told yet. A few in a row wait for each other, so they arrive as one: until 40 seconds of quiet, or 3 minutes at the most
export async function claudeNews(now: number, since: number): Promise<LogRow[]> {
	const { data, error } = await log().select(COLS).eq("user_id", USER).is("told_at", null).gte("at", new Date(Math.max(since, now - 36 * 60 * MIN)).toISOString()).order("at").limit(200);
	fail(error);
	const l = ((data ?? []) as LogRow[]).filter((r) => r.ok || now - Date.parse(r.at) > 2 * MIN);
	return l.length && (now - Date.parse(l.at(-1)!.at) >= 40000 || now - Date.parse(l[0].at) >= 3 * MIN) ? l : [];
}
export async function claudeTold(ids: string[], now: number) {
	fail((await log().update({ told_at: new Date(now).toISOString() }).in("id", ids)).error);
}
