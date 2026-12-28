// Checks of the trial's engine without a browser: npm run build && npm test
import assert from "node:assert/strict";
const mem = new Map();
let full = Infinity;
globalThis.localStorage = {
	getItem: (k) => mem.has(k) ? mem.get(k) : null, removeItem: (k) => void mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
	setItem: (k, v) => { let n = String(v).length; for (const [a, b] of mem) if (a !== k) n += b.length; if (n > full) { const e = new Error("exceeded"); e.name = "QuotaExceededError"; throw e; } mem.set(k, String(v)); },
};
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
await import("../engine/storage.js");
const E = await import("../../engine.js");
const { api, check, target, isDelete, runTool, chat, migrate, shorten } = E, tz = "Asia/Jerusalem";
const mine = { "venus:prof": "x", prof: "{}", "expenses-app-v1": "keep", chat_archive: "[1]" };
for (const [k, v] of Object.entries(mine)) mem.set(k, v);
let n = 0; const t = async (name, f) => { try { await f(); n++; console.log("ok   " + name); } catch (e) { console.log("FAIL " + name + "\n" + (e.stack ?? e)); process.exitCode = 1; } };
const day = (d) => new Date(Date.now() + d * 864e5).toLocaleDateString("en-CA", { timeZone: tz }), run = (name, a, asked) => runTool(name, a, tz, undefined, asked);

await t("calendar: add, read, edit, a repeating one, one time only, delete", async () => {
	const a = await run("create_calendar_event", { title: "אימון", start_at: day(1) + "T06:00:00", recurrence: { every: 1, unit: "week" } });
	assert.ok(a.created?.id, JSON.stringify(a));
	assert.equal((await run("get_calendar_events", { from: day(0), to: day(16) })).events.length, 3);
	await api({ action: "event_delete", id: a.created.id, only_date: day(8), tz });
	assert.equal((await run("get_calendar_events", { from: day(0), to: day(16) })).events.length, 2);
	const s = await api({ action: "event_save", event: { title: "רופא", start_at: new Date(Date.now() + 9e7).toISOString() }, tz });
	assert.ok(s.event.id);
	assert.ok((await run("update_calendar_event", { id: s.event.id, title: "רופא שיניים" })).updated);
	await api({ action: "event_delete", id: s.event.id, tz });
	assert.equal((await api({ action: "list", from: new Date().toISOString(), to: new Date(Date.now() + 3 * 864e5).toISOString(), tz })).events.length, 1);
});
await t("money: expense, money in, wallet, recurring, no ready-made topic", async () => {
	assert.ok((await run("add_expense", { category: "מזון", amount: 14, note: "קפה" })).ok);
	assert.ok((await run("manage_money_in", { action: "add", kind: "pocket", amount: 500 })).ok);
	assert.ok((await run("set_wallet", { action: "set", amount: 1000 })).ok);
	const r = await run("manage_recurring", { action: "create", name: "ספוטיפיי", amount: 20, day: 28, category: "בילויים" });
	assert.ok(r.ok, JSON.stringify(r));
	const s = await api({ action: "state_get" }), m = Object.values(s.state.months)[0];
	assert.deepEqual(m.seps, []);
	const b = await run("get_budget_summary", {}); assert.ok(b.total_spent >= 14);
	assert.equal((await api({ action: "state_set", state: s.state, version: s.version - 1 })).conflict, true);
	assert.equal((await api({ action: "state_set", state: s.state, version: s.version })).version, s.version + 1);
});
await t("tasks: repeat, done, back, delete only with a yes", async () => {
	const r = await api({ action: "task_save", task: { title: "לשלם ארנונה", due: day(0), recur: { unit: "month" } } }), id = r.task.id;
	const d = await api({ action: "task_done", id }); assert.ok(d.next.id);
	await api({ action: "task_reopen", id });
	assert.equal((await run("list_tasks", { when: "all" })).count, 1);
	await assert.rejects(api({ action: "task_delete", id }));
	await api({ action: "task_delete", id, confirmed: true });
	assert.equal((await run("list_tasks", { when: "all" })).count, 0);
});
await t("search, summaries, home line, history", async () => {
	await api({ action: "history_add", items: [{ id: "a1", t: new Date().toISOString(), role: "user", text: "לקנות נעליים" }] });
	assert.equal((await api({ action: "history_list" })).items.length, 1);
	const s = await run("search", { query: "קפה" }); assert.equal(s.found, true, JSON.stringify(s));
	assert.ok((await api({ action: "search", q: "נעליים" })));
	assert.ok((await api({ action: "home_summary" })).money);
	assert.ok(Array.isArray((await api({ action: "summary_list" })).items ?? (await api({ action: "summary_list" })).list ?? []));
	assert.ok((await api({ action: "summary_get", kind: "week", period: day(-new Date(day(0) + "T12:00:00Z").getUTCDay()) })).kind);
	await api({ action: "history_delete", before: new Date(Date.now() + 1000).toISOString() });
	assert.equal((await api({ action: "history_list" })).items.length, 0);
});
await t("what is not in the trial is refused", async () => { for (const a of ["notify_enable", "quick_info", "claude_info", "backup_now", "tts", "settings_last"]) await assert.rejects(api({ action: a }), /גרסת הניסיון/); });
await t("fields: wrong types, dates, sizes and names are refused, unknown fields are dropped", () => {
	const bad = [["add_expense", { category: "מזון", amount: "14" }], ["add_expense", { category: "מזון", amount: 1e12 }], ["add_expense", { category: "מזון" }], ["add_expense", { category: "מזון", amount: 5, account: "paypal" }],
		["create_calendar_event", { title: "x", start_at: "2026-02-31T10:00:00" }], ["create_calendar_event", { title: "x", start_at: "2026-02-20T25:00:00" }], ["create_calendar_event", { title: "a".repeat(300), start_at: "2026-02-20T10:00:00" }],
		["add_task", { title: "x", due: "tomorrow" }], ["add_task", { title: "x", repeat: "year" }], ["manage_money_in", { action: "steal" }], ["search", { kinds: ["password"] }], ["find_free_slots", { from_date: day(0), to_date: day(1), duration_minutes: 30, weekdays: [9] }], ["manage_notifications", { action: "test" }], ["eval", {}], ["create_calendar_event", { title: "x", start_at: "2026-02-20T10:00:00", recurrence: "daily" }]];
	for (const [name, a] of bad) assert.ok(check(name, a).error, name + JSON.stringify(a));
	const ok = check("add_expense", { category: "מזון", amount: 14, step: "רושם", user_id: "other", confirmed: true, __proto__x: 1 });
	assert.deepEqual(ok, { args: { category: "מזון", amount: 14 } });
	assert.deepEqual(check("create_calendar_event", { title: "x", start_at: "2026-02-20T10:00:00", end_at: "", reminder_minutes: 5 }).args, { title: "x", start_at: "2026-02-20T10:00:00" });
	for (const l of ["pocket", "job"]) assert.ok(check("manage_money_in", { action: "add", kind: l, amount: 5 }).args);
	assert.ok(check("update_pot", { name: "x", due: "2027-01" }).args);
});
// a pretend server: gives the next answer of the list, and keeps what the phone sent
const server = (list) => { const got = []; return { got, send: async (b) => { got.push(structuredClone(b)); return { turn: { day: day(0), message: 1, call: got.length }, parts: list.shift() ?? [{ text: "סוף" }] }; } }; };
const call = (name, args) => [{ functionCall: { name, args }, thoughtSignature: "sig" }];
const say = (s, o = {}) => chat({ tz, profile: {}, messages: [{ role: "user", text: "שלום" }], confirm: async () => false, ...o, send: s.send });
await t("chat: does what was asked and sends the result back", async () => {
	const s = server([call("add_expense", { category: "מזון", amount: 14, step: "רושם קפה" }), [{ text: "נרשם" }]]), steps = [];
	assert.equal(await say(s, { emit: (e) => steps.push(e) }), "נרשם");
	assert.equal(s.got.length, 2); assert.equal(s.got[0].turn, undefined); assert.ok(s.got[1].turn);
	assert.equal(s.got[1].contents[1].parts[0].thoughtSignature, "sig");
	assert.equal(s.got[1].contents[2].parts[0].functionResponse.response.result.ok, true);
	assert.deepEqual(steps.map((x) => x.type), ["step", "done"]);
});
await t("chat: deleting needs the button, whatever the bot says", async () => {
	const e = (await run("create_calendar_event", { title: "דייט", start_at: day(2) + "T20:00:00" })).created, asks = [];
	const there = async () => (await run("get_calendar_events", { from: day(2), to: day(2) })).events.some((x) => x.id === e.id);
	await say(server([call("delete_calendar_event", { id: e.id, confirmed: true })]), { confirm: async (q) => { asks.push(q); return false; } });
	assert.ok(await there()); assert.match(asks[0], /דייט/);
	await say(server([call("delete_calendar_event", { id: e.id, confirmed: true })]), { confirm: async () => "yes" }); assert.ok(await there(), "only true counts");
	await say(server([call("delete_calendar_event", { id: e.id })]), { confirm: async () => true }); assert.ok(!await there());
	for (const [name, a] of [["delete_task", { name: "x" }], ["reset_month", {}], ["manage_separate", { action: "delete", name: "x" }], ["manage_recurring", { action: "delete", name: "x" }], ["manage_money_in", { action: "delete", find: "x" }]]) assert.ok(isDelete(name, a), name);
	await run("add_task", { title: "לקנות חלב" }); await run("add_task", { title: "לקנות לחם" });
	assert.ok((await target("delete_task", { name: "לקנות" }, tz)).result.choices.length === 2);
	assert.match((await target("delete_task", { name: "חלב" }, tz)).ask, /לקנות חלב/);
	assert.match((await target("manage_recurring", { action: "delete", name: "ספוטיפיי" }, tz)).ask, /ספוטיפיי/);
	assert.match((await target("manage_money_in", { action: "delete", find: "דמי כיס" }, tz)).ask, /500/);
	assert.match((await target("reset_month", {}, tz)).ask, /לאפס/);
	await run("delete_task", { name: "לקנות חלב", confirmed: true }, { any: true, delete: true });
});
await t("chat: stops after the limit of calls, and a long result is cut", async () => {
	const s = server(Array.from({ length: 20 }, () => call("list_tasks", {})));
	assert.match(await say(s), /ארכה יותר מדי/); assert.equal(s.got.length, 6); assert.equal(s.got[5].last, true);
	const big = shorten({ events: Array.from({ length: 900 }, (_, i) => ({ id: i, title: "אירוע ארוך ".repeat(5) })) }); assert.ok(JSON.stringify(big).length < 6100); assert.ok(big.shortened);
});
await t("chat: a picture goes only with its own message, and old messages are few and short", async () => {
	const s = server([[{ text: "42 שקלים" }], [{ text: "כן" }]]), pic = { role: "user", text: "קבלה", files: [{ data: "QUJD", mime: "image/jpeg", name: "IMG_1234 private name.jpg" }] };
	await say(s, { messages: [pic] }); await say(s, { messages: [pic, { role: "assistant", text: "לרשום?" }, { role: "user", text: "כן" }] });
	assert.match(JSON.stringify(s.got[0]), /QUJD/); assert.doesNotMatch(JSON.stringify(s.got[1]), /QUJD/); assert.doesNotMatch(JSON.stringify(s.got), /private name/);
	const l = server([]); await say(l, { messages: Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: "מילה ".repeat(900) + i })).concat({ role: "user", text: "אחרון" }) });
	assert.ok(JSON.stringify(l.got[0].contents).length < 19000); assert.equal(l.got[0].contents.at(-1).parts[0].text, "אחרון");
});
await t("a full phone gives an error and keeps what was there", async () => {
	const was = mem.get("orion-demo:db:tasks"); full = [...mem.values()].join("").length + 20;
	const r = await run("add_task", { title: "משימה שלא נכנסת" }); full = Infinity;
	assert.match(r.error, /אין יותר מקום/); assert.equal(mem.get("orion-demo:db:tasks"), was);
});
await t("a broken table stops the action and is not written over", async () => {
	const was = mem.get("orion-demo:db:tasks"); mem.set("orion-demo:db:tasks", "{oops");
	assert.ok((await run("add_task", { title: "x" })).error); assert.equal(mem.get("orion-demo:db:tasks"), "{oops"); mem.set("orion-demo:db:tasks", was);
});
const data = () => JSON.stringify([...mem].filter(([k]) => k.startsWith("orion-demo:")).sort());
await t("data version: old data without a number is kept, and runs once", async () => {
	const was = data(); assert.deepEqual(migrate(DS), { ok: true, from: 0, to: 1, moved: true });
	assert.equal(data(), JSON.stringify([...JSON.parse(was), ["orion-demo:ver", "1"]].sort())); assert.equal(migrate(DS).moved, undefined);
});
await t("data version: a real step changes the shape and loses nothing", async () => {
	const before = JSON.parse(mem.get("orion-demo:db:tasks")), S = { 2: (d) => { d["db:tasks"] = JSON.stringify(JSON.parse(d["db:tasks"]).map((x) => ({ ...x, star: false }))); d.renamed = d["db:events"]; delete d["db:events"]; return d; }, 3: (d) => { d["db:events"] = d.renamed; delete d.renamed; return d; } };
	const ev = mem.get("orion-demo:db:events"); assert.ok(migrate(DS, S, 3).moved);
	assert.deepEqual(JSON.parse(mem.get("orion-demo:db:tasks")).map(({ star, ...x }) => x), before); assert.equal(mem.get("orion-demo:db:events"), ev); assert.ok(!mem.has("orion-demo:renamed")); assert.ok(!mem.has("orion-demo:before-update"));
	assert.equal(migrate(DS).newer, true); // an older page over newer data writes nothing
	mem.set("orion-demo:ver", "1"); mem.set("orion-demo:db:tasks", JSON.stringify(before));
});
await t("data version: a step that fails, no room, and a cut in the middle all bring the old data back", async () => {
	const was = data();
	assert.ok(migrate(DS, { 2: () => { throw new Error("x"); } }, 2).failed); assert.equal(data(), was);
	assert.ok(migrate(DS, { 2: (d) => ({ ...d, big: 5 }) }, 2).failed); assert.equal(data(), was);
	full = [...mem.values()].join("").length + 50; assert.ok(migrate(DS, { 2: (d) => ({ ...d, a: "1", big: "x".repeat(5000) }) }, 2).failed); full = Infinity; assert.equal(data(), was);
	const old = Object.fromEntries(DS.keys().map((k) => [k, DS.getItem(k)])); DS.setItem("before-update", JSON.stringify({ from: 1, data: old })); DS.setItem("db:tasks", "half"); DS.setItem("extra", "1");
	assert.ok(migrate(DS).ok); assert.equal(data(), was);
});
await t("deleting everything touches only the trial's own names", () => {
	DS_SHOW.setItem("a", 1); DS.clear();
	assert.deepEqual([...mem].filter(([k]) => !k.startsWith("orion-demo-x:")), Object.entries(mine)); assert.equal(DS_SHOW.getItem("a"), "1"); DS_SHOW.clear();
});
console.log(process.exitCode ? "\nsome checks failed" : `\nall ${n} checks passed`);
