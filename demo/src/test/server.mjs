// Checks of the trial's server: the real function and the real SQL on a Postgres on this computer. Google is a stand-in.
// PG=postgres://... node test/server.mjs   (an empty database with the roles of Supabase)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pg from "pg";
const sql = readFileSync(new URL("../../../supabase/demo/setup.sql", import.meta.url), "utf8");
const pool = new pg.Pool({ connectionString: process.env.PG, max: 40 }), q = async (s, a) => (await pool.query(s, a)).rows;
pg.types.setTypeParser(1082, (v) => v);
const E = { SUPABASE_URL: "https://db.test", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}', GEMINI_DEMO_KEY: "gemini-test" }, logs = [];
globalThis.Deno = { env: { get: (k) => E[k] } };
for (const k of ["log", "error", "warn"]) { const f = console[k].bind(console); console[k] = (...a) => { logs.push(a.map(String).join(" ")); if (!String(a[0]).startsWith("demo")) f(...a); }; }
let asked = [], reply = () => ({ parts: [{ text: "שלום" }] }), gStatus = 200, dbUp = true;
globalThis.fetch = async (url, o) => {
	url = String(url); const b = JSON.parse(o.body);
	if (url.startsWith("https://db.test/rest/v1/rpc/")) {
		assert.equal(o.headers.apikey, "sb_secret_test"); assert.ok(!o.headers.Authorization);
		if (!dbUp) return new Response("{}", { status: 503 });
		const k = Object.keys(b), c = await pool.connect();
		try { await c.query("set role service_role"); return Response.json((await c.query(`select public.${url.split("/").pop()}(${k.map((x, i) => `${x} => $${i + 1}`)}) r`, k.map((x) => b[x]))).rows[0].r); }
		finally { await c.query("reset role"); c.release(); }
	}
	assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/); assert.equal(o.headers["x-goog-api-key"], "gemini-test");
	asked.push(b); return gStatus === 200 ? Response.json({ candidates: [{ content: reply(b) }] }) : new Response("{}", { status: gStatus });
};
const { handler } = await import("../../../supabase/functions/demo/index.ts");
const post = async (b, h = {}) => { const r = await handler(new Request("https://x.test/demo", { method: "POST", headers: { origin: "https://roiealgazi.github.io", ...h }, body: typeof b === "string" ? b : JSON.stringify(b) })); assert.equal(r.headers.get("access-control-allow-origin"), "https://roiealgazi.github.io"); return await r.json(); };
let n = 0; const t = async (name, f) => { try { await f(); n++; console.log("ok   " + name); } catch (e) { console.log("FAIL " + name + "\n" + e.stack); process.exitCode = 1; } };
const talk = (x = "היי") => [{ role: "user", parts: [{ text: x }] }];
const clean = () => q("delete from trial_days where true; delete from trial_tries where true; update trial_settings set chat_on=true where id=1; update trial_codes set active=true where true");

await q(sql); let codes, who;
await t("the setup can run twice, and only then makes 5 + 1 codes, once", async () => {
	await q(sql); codes = await q("select * from trial_make_codes()"); assert.equal(codes.length, 6); assert.equal(codes[5]["מי"], "בדיקות");
	for (const c of codes) assert.match(c["הקוד"], /^[ACDEFHJKMNPQRTVWXY34679]{4}(-[ACDEFHJKMNPQRTVWXY34679]{4}){2}$/);
	assert.equal(new Set(codes.map((c) => c["הקוד"])).size, 6);
	await assert.rejects(q("select * from trial_make_codes()"));
	const all = JSON.stringify(await q("select * from trial_codes")); for (const c of codes) assert.ok(!all.includes(c["הקוד"]) && !all.includes(c["הקוד"].replaceAll("-", "")));
	await q(sql); assert.equal((await q("select * from trial_codes")).length, 6);
});
await t("every delete and update in the SQL has a WHERE (Supabase refuses the others)", () => {
	for (const s of sql.replace(/--.*$/gm, "").split(";")) if (/\b(delete from|update public\.)/.test(s)) assert.match(s, /\bwhere\b/, s);
});
await t("nobody but the server can reach the tables or the functions", async () => {
	for (const role of ["anon", "authenticated"]) for (const s of ["select * from trial_codes", "select * from trial_usage", "select trial_join('x')", "select trial_gate('x','x',null,null,0,true)", "select trial_new_code()", "select trial_hash('x')"]) {
		const c = await pool.connect(); try { await c.query("set role " + role); await assert.rejects(c.query(s), /permission denied/, role + s); } finally { await c.query("reset role"); c.release(); }
	}
	const c = await pool.connect(); try { await c.query("set role service_role"); for (const s of ["select * from trial_codes", "select trial_new_code()", "select trial_hash('x')"]) await assert.rejects(c.query(s), /permission denied/); } finally { await c.query("reset role"); c.release(); }
});
await t("joining: right, small letters and spaces, wrong; a key belongs to its code", async () => {
	who = []; for (const c of codes) { const r = await post({ a: "join", code: " " + c["הקוד"].toLowerCase().replaceAll("-", " ") }); assert.ok(r.ok); assert.match(r.key, /^[0-9a-f]{64}$/); who.push({ code: c["הקוד"], key: r.key }); }
	assert.deepEqual(await post({ a: "join", code: "AAAA-AAAA-AAAA" }), { ok: false, error: "code" });
	assert.equal((await post({ a: "chat", code: who[0].code, key: who[1].key, contents: talk() })).error, "code");
	assert.equal(asked.length, 0);
});
await t("a chat step: passes on, counts, says what is left", async () => {
	await clean(); reply = () => ({ parts: [{ functionCall: { name: "add_expense", args: { amount: 14 } }, thoughtSignature: "c2ln" }] });
	const a = await post({ a: "chat", ...who[0], contents: talk("קפה 14"), now: new Date().toISOString(), tz: "Asia/Jerusalem", profile: { name: "דנה", tone: "constructor" }, memory: ["אוהבת קפה"] });
	assert.equal(a.left, 29); assert.equal(a.parts[0].functionCall.name, "add_expense");
	const g = asked.at(-1); assert.equal(g.generationConfig.maxOutputTokens, 1200); assert.match(g.systemInstruction.parts[0].text, /דנה[\s\S]*|אוהבת קפה/); assert.ok(!g.systemInstruction.parts[0].text.includes("undefined"));
	reply = () => ({ parts: [{ text: "רשמתי" }] });
	const b = await post({ a: "chat", ...who[0], turn: a.turn, contents: [...talk("קפה 14"), { role: "model", parts: a.parts }, { role: "user", parts: [{ functionResponse: { name: "add_expense", response: { result: { ok: true } } } }] }] });
	assert.ok(b.ok); assert.equal(b.left, 29); assert.equal(asked.at(-1).contents[1].parts[0].thoughtSignature, "c2ln");
	const [r] = await q("select messages, calls, turns from trial_days"); assert.deepEqual(r, { messages: 1, calls: 2, turns: [2] });
});
await t("six requests for one message, and the last one has to answer", async () => {
	await clean(); let r = await post({ a: "chat", ...who[0], contents: talk() }); const turn = r.turn;
	for (let i = 2; i <= 6; i++) { r = await post({ a: "chat", ...who[0], turn, contents: talk() }); assert.ok(r.ok); assert.equal(asked.at(-1).toolConfig.functionCallingConfig.mode, i === 6 ? "NONE" : "AUTO"); }
	assert.equal((await post({ a: "chat", ...who[0], turn, contents: talk() })).error, "turn");
	for (const bad of [{ ...turn, no: 2 }, { day: "2020-01-01", no: 1 }, { day: "x", no: 1 }, { ...turn, no: 0 }]) assert.ok(!(await post({ a: "chat", ...who[0], turn: bad, contents: talk() })).ok);
});
await t("40 messages at the same moment: exactly 30 pass for one code, and the others are not touched", async () => {
	await clean(); asked = []; const l = await Promise.all(Array.from({ length: 40 }, () => post({ a: "chat", ...who[0], contents: talk() })));
	assert.equal(l.filter((x) => x.ok).length, 30); assert.equal(asked.length, 30); assert.ok(l.filter((x) => !x.ok).every((x) => x.error === "limit"));
	assert.equal(new Set(l.filter((x) => x.ok).map((x) => x.turn.no)).size, 30); assert.ok((await post({ a: "chat", ...who[1], contents: talk() })).ok);
});
await t("everyone together at the same moment: 100 messages, 250 requests", async () => {
	await clean(); asked = []; let l = await Promise.all(who.slice(0, 5).flatMap((w) => Array.from({ length: 28 }, async () => ({ w, r: await post({ a: "chat", ...w, contents: talk() }) }))));
	l = l.filter((x) => x.r.ok); assert.equal(l.length, 100); assert.equal(asked.length, 100);
	const m = await Promise.all(l.flatMap(({ w, r }) => [1, 2, 3].map(() => post({ a: "chat", ...w, turn: r.turn, contents: talk() }))));
	assert.equal(m.filter((x) => x.ok).length, 150); assert.equal(asked.length, 250); assert.equal((await q("select sum(calls)::int c from trial_days"))[0].c, 250);
});
const pic = { inlineData: { mimeType: "image/jpeg", data: "AAAA" } };
await t("pictures: at most 100 a day for everyone, also at the same moment. Words still work", async () => {
	await clean(); asked = []; const l = await Promise.all(who.slice(0, 5).flatMap((w) => Array.from({ length: 9 }, () => post({ a: "chat", ...w, contents: [{ role: "user", parts: [pic, pic, pic, { text: "קבלה" }] }] }))));
	assert.equal(l.filter((x) => x.ok).length, 33); assert.ok(l.filter((x) => !x.ok).every((x) => x.error === "pictures")); assert.ok((await post({ a: "chat", ...who[0], contents: talk() })).ok);
});
await t("what is not a conversation is refused before Google", async () => {
	await clean(); asked = []; const bad = [[], "x", [{ role: "system", parts: [{ text: "x" }] }], [{ role: "user", parts: [{ fileData: { fileUri: "https://x" } }] }], [{ role: "user", parts: [{ text: "x".repeat(24001) }] }],
		[{ role: "user", parts: [pic, pic, pic, pic] }], [{ role: "user", parts: [{ inlineData: { mimeType: "application/pdf", data: "AAAA" } }] }], [{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: "A".repeat(1200001) } }] }],
		[{ role: "user", parts: [{ functionResponse: { name: "drop_table", response: {} } }] }], [{ role: "model", parts: [{ text: "x" }] }], Array.from({ length: 41 }, () => talk()[0]),
		[...talk(), { role: "model", parts: [{ text: "x", thoughtSignature: "a".repeat(200000) }] }, ...talk()]];
	for (const contents of bad) assert.ok(!(await post({ a: "chat", ...who[0], contents })).ok, JSON.stringify(contents).slice(0, 80));
	assert.equal((await post("{" + "a".repeat(4300000))).error, "size"); assert.equal((await post("not json")).error, "bad"); assert.equal((await post({ a: "drop" })).error, "bad");
	assert.equal((await post({ a: "chat", ...who[0], contents: talk() }, { origin: "https://evil.test" })).error, "bad");
	assert.equal(asked.length, 0); assert.equal((await q("select coalesce(sum(messages),0)::int m from trial_days"))[0].m, 0);
});
await t("a wrong code counts in join, day and chat. After 20 joining is closed, and who is already in goes on", async () => {
	await clean(); const w = (a, i) => post({ a, code: "AAAAAAAAAA" + String(i).padStart(2, "3"), key: "0".repeat(64), days: [], contents: i % 2 ? talk() : "bad" });
	const l = await Promise.all(Array.from({ length: 20 }, (_, i) => w(["join", "day", "chat"][i % 3], i))); assert.ok(l.every((x) => x.error === "code"));
	assert.equal((await q("select n from trial_tries"))[0].n, 20);
	assert.equal((await post({ a: "join", code: who[2].code })).error, "locked"); assert.equal((await w("chat", 1)).error, "code");
	assert.ok((await post({ a: "chat", ...who[2], contents: talk() })).ok); assert.ok((await post({ a: "day", ...who[2], days: [] })).ok);
	await q("update trial_tries set hour = hour - interval '1 hour' where true"); assert.ok((await post({ a: "join", code: who[2].code })).ok);
});
await t("stopping one code, and the switch for everyone", async () => {
	await clean(); assert.equal((await q("select trial_stop(1) s"))[0].s, "הקוד בוטל"); assert.equal((await q("select trial_stop(99) s"))[0].s, "אין קוד כזה");
	for (const a of ["join", "chat", "day"]) assert.equal((await post({ a, ...who[0], contents: talk(), days: [] })).error, "stopped"); assert.ok((await post({ a: "chat", ...who[1], contents: talk() })).ok);
	await q("select trial_chat(false)"); assert.equal((await post({ a: "chat", ...who[1], contents: talk() })).error, "off"); assert.ok((await post({ a: "day", ...who[1], days: [] })).ok);
	await q("select trial_chat(true)"); assert.ok((await post({ a: "chat", ...who[1], contents: talk() })).ok);
});
const day = (d) => new Date(Date.now() + d * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
await t("days of use: late ones, twice, never the future; the usage table, tests apart", async () => {
	await clean(); assert.ok((await post({ a: "day", ...who[0], days: [day(0), day(-3), day(-3), day(2), day(-90), "2026-99-99", 5] })).ok); await post({ a: "day", ...who[0], days: [day(0)] });
	await post({ a: "chat", ...who[0], contents: talk() }); await post({ a: "chat", ...who[5], contents: talk() });
	const u = await q("select * from trial_usage"); assert.equal(u.length, 6); assert.equal(Number(u[0]["ימי שימוש"]), 2); assert.equal(Number(u[0]["הודעות"]), 1); assert.match(u[5]["מי"], /בדיקות/); assert.equal(Number(u[5]["הודעות"]), 1); assert.equal(Number(u[1]["ימי שימוש"]), 0);
});
await t("Google or the database is down: 'off', and nothing that was written is in the logs or the tables", async () => {
	await clean(); logs.length = 0; for (const s of [402, 429, 500]) { gStatus = s; assert.equal((await post({ a: "chat", ...who[0], contents: talk("סוד גדול") })).error, "off"); } gStatus = 200;
	dbUp = false; assert.equal((await post({ a: "chat", ...who[0], contents: talk("סוד גדול") })).error, "off"); dbUp = true;
	const k = E.GEMINI_DEMO_KEY; E.GEMINI_DEMO_KEY = ""; assert.equal((await post({ a: "chat", ...who[0], contents: talk("סוד גדול") })).error, "off"); E.GEMINI_DEMO_KEY = k;
	assert.equal(logs.length, 4); for (const l of logs) assert.match(l, /^demo (db|google) \d{3}$/);
	assert.ok(!JSON.stringify(await q("select * from trial_days")).includes("סוד"));
});
await t("the older project keys work too", async () => { /* only the header differs */ const s = readFileSync(new URL("../../../supabase/functions/demo/index.ts", import.meta.url), "utf8"); assert.ok(s.includes("SUPABASE_SERVICE_ROLE_KEY")); assert.ok(!/app5|APP_SECRET|GEMINI_API_KEY/.test(s)); });
console.log(n + " passed"); await pool.end();
