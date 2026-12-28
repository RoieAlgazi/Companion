// The server of the trial. It checks an invitation code, counts, and passes one step of a chat to Google.
// It has no table of the friends' data, no tool that does anything, and it never saves or logs what was written.
import { DECL } from "./tools.js";
import { prompt } from "./prompt.js";

const SITE = "https://roiealgazi.github.io", MODEL = "gemini-3.5-flash-lite";
const MAX = { body: 4_200_000, picture: 1_200_000, pictures: 3, text: 24_000, parts: 80, contents: 40, answer: 1200 };
const env = (k: string) => Deno.env.get(k) ?? "";

const HEAD = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "86400", "Vary": "Origin", "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: HEAD });
const no = (error: string) => json({ ok: false, error });

const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

// one of the functions in supabase/demo/setup.sql
async function db(name: string, args: Record<string, unknown>) {
	let key = ""; try { key = JSON.parse(env("SUPABASE_SECRET_KEYS")).default ?? ""; } catch { /* a project with the older keys */ }
	const old = env("SUPABASE_SERVICE_ROLE_KEY"), auth: Record<string, string> = key ? { apikey: key } : { apikey: old, Authorization: "Bearer " + old };
	const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(args), signal: AbortSignal.timeout(10_000) });
	if (!r.ok) { await r.body?.cancel(); throw new Error("db " + r.status); }
	return await r.json();
}

// the body is read with a limit, whatever its header says
async function read(req: Request) {
	const parts: Uint8Array[] = []; let n = 0;
	for await (const c of req.body ?? []) { n += c.length; if (n > MAX.body) return null; parts.push(c); }
	const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
	return JSON.parse(new TextDecoder().decode(all));
}

// Only what a conversation needs goes on to Google: text, pictures, calls and their results. null = not a conversation
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const NAMES = new Set(DECL.map((d: { name: string }) => d.name));
export function conversation(list: unknown) {
	if (!Array.isArray(list) || !list.length || list.length > MAX.contents) return null;
	let size = 0, pictures = 0, parts = 0;
	const contents: any[] = [];
	for (const c of list) {
		if (!isObj(c) || (c.role !== "user" && c.role !== "model") || !Array.isArray(c.parts) || !c.parts.length) return null;
		const out: any[] = [];
		for (const p of c.parts) {
			if (++parts > MAX.parts || !isObj(p)) return null;
			const sign = typeof p.thoughtSignature === "string" && c.role === "model" ? { thoughtSignature: p.thoughtSignature } : {};
			size += sign.thoughtSignature?.length ? Math.ceil(sign.thoughtSignature.length / 4) : 0;
			if (typeof p.text === "string") { size += p.text.length; out.push({ text: p.text, ...(p.thought === true ? { thought: true } : {}), ...sign }); }
			else if (isObj(p.functionCall) && c.role === "model" && NAMES.has(p.functionCall.name)) {
				const f = p.functionCall, call = { name: f.name, args: isObj(f.args) ? f.args : {}, ...(typeof f.id === "string" ? { id: f.id.slice(0, 100) } : {}) };
				size += JSON.stringify(call).length; out.push({ functionCall: call, ...sign });
			} else if (isObj(p.functionResponse) && c.role === "user" && NAMES.has(p.functionResponse.name)) {
				const f = p.functionResponse, back = { name: f.name, response: isObj(f.response) ? f.response : {}, ...(typeof f.id === "string" ? { id: f.id.slice(0, 100) } : {}) };
				size += JSON.stringify(back).length; out.push({ functionResponse: back });
			} else if (isObj(p.inlineData) && c.role === "user") {
				const { mimeType, data } = p.inlineData;
				if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType) || typeof data !== "string" || data.length > MAX.picture || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || ++pictures > MAX.pictures) return null;
				out.push({ inlineData: { mimeType, data } });
			} else return null;
			if (size > MAX.text) return null;
		}
		contents.push({ role: c.role, parts: out });
	}
	return contents[0].role === "user" && contents.at(-1).role === "user" ? { contents, pictures } : null;
}

async function google(sys: string, contents: any[], last: boolean) {
	const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
		method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_DEMO_KEY") }, signal: AbortSignal.timeout(45_000),
		body: JSON.stringify({
			systemInstruction: { parts: [{ text: sys }] }, contents, tools: [{ functionDeclarations: DECL }],
			toolConfig: { functionCallingConfig: { mode: last ? "NONE" : "AUTO" } }, // the last step of a message has to be an answer
			generationConfig: { maxOutputTokens: MAX.answer, candidateCount: 1, mediaResolution: "MEDIA_RESOLUTION_HIGH" },
		}),
	});
	if (!r.ok) { await r.body?.cancel(); throw new Error("google " + r.status); }
	const parts = (await r.json()).candidates?.[0]?.content?.parts;
	return Array.isArray(parts) ? parts : [];
}

export async function handler(req: Request): Promise<Response> {
	if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: HEAD });
	const from = req.headers.get("origin");
	if (req.method !== "POST" || (from && from !== SITE)) return no("bad");
	let b: any; try { b = await read(req); } catch { return no("bad"); }
	if (b === null) return no("size");
	if (!isObj(b)) return no("bad");
	try {
		// the code itself never reaches the database, only its hash
		const h = await hex("orion-demo:" + String(b.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 24)), key = /^[0-9a-f]{64}$/.test(b.key) ? b.key : "";
		if (b.a === "join") return json(await db("trial_join", { h }));
		if (b.a === "day") {
			const days = (Array.isArray(b.days) ? b.days : []).filter((d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d))).slice(0, 60);
			return json(await db("trial_open", { h, k: key, days }));
		}
		if (b.a !== "chat") return no("bad");
		const c = conversation(b.contents), t = b.turn;
		const turn = isObj(t) && /^\d{4}-\d{2}-\d{2}$/.test(t.day) && !isNaN(Date.parse(t.day)) && Number.isInteger(t.no) && t.no > 0 && t.no < 1000 ? t : null;
		if (b.turn && !turn) return no("bad");
		// the limits are checked and counted in one step, before Google is asked. A bad conversation still counts a wrong code
		const g = await db("trial_gate", { h, k: key, turn_day: turn?.day ?? null, turn_no: turn?.no ?? null, pics: c?.pictures ?? 0, ask: !!c });
		if (!g.ok) return json(g);
		if (!c) return no("size");
		if (!env("GEMINI_DEMO_KEY")) return no("off");
		const parts = await google(prompt(b), c.contents, g.last);
		return json({ ok: true, parts, turn: g.turn, left: g.left });
	} catch (e) {
		// only the kind of the failure. Never what was sent, and never the address with its parameters
		console.error("demo", /^(db|google) \d{3}$/.test((e as Error)?.message) ? (e as Error).message : (e as Error)?.name ?? "error");
		return no("off");
	}
}
if (typeof Deno !== "undefined" && Deno.serve) Deno.serve(handler);
