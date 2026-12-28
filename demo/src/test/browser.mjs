// The trial in a real browser, next to the app itself. PG=postgres://... node test/browser.mjs [part of a name, or 1/3 for one third of the checks]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP, enter, FN, open, pool, q, ready, SITE, state, wel } from "./browser-lib.mjs";
await q("delete from trial_days where true; delete from trial_tries where true; delete from trial_codes where true; update trial_settings set chat_on=true where id=1");
const codes = (await q("select * from trial_make_codes()")).map((x) => x["הקוד"]);
const [part, of] = /^\d+\/\d+$/.test(process.argv[2] ?? "") ? process.argv[2].split("/").map(Number) : [];
let n = 0, bad = 0, at = 0; const t = async (name, f) => {
	if (of ? at++ % of !== part - 1 : process.argv[2] && !name.includes(process.argv[2])) return;
	Object.assign(state, { up: true, google: [], asked: [], bodies: [], outside: [], missing: [], app5: [], fn: undefined }); await q("delete from trial_days where true; delete from trial_tries where true; update trial_codes set active=true where true");
	const b = await open(name.startsWith("Safari") ? { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1" } : {}); try { await f(b); assert.deepEqual(b.errors, []); n++; console.log("ok   " + name); }
	catch (e) { bad++; console.log("FAIL " + name + "\n" + e.stack.slice(0, 900) + "\n" + b.errors.slice(0, 4).join("\n")); for (const [i, p] of b.ctx.pages().entries()) await p.screenshot({ path: `/tmp/fail-${i}.png` }).catch(() => {}); }
	await b.browser.close();
};
const dump = (p, pre) => p.evaluate((x) => Object.fromEntries(Object.keys(localStorage).filter((k) => x === null ? !k.startsWith("orion-demo") : k.startsWith(x)).sort().map((k) => [k, localStorage.getItem(k)])), pre);
const inApp = async (b, o) => { const p = await b.page("demo/index.html", APP); await p.waitForSelector("#wel h2"); await enter(p, o?.code ?? codes[0], o); await ready(p); return p; };
const say = async (p, text) => { await p.evaluate((x) => DEMO.say(x), text); };
const S = (p) => p.evaluate(() => JSON.parse(DS.getItem("db:app_state") || "[]").find((x) => x.user_id === "me")?.state);
const logs = (s) => Object.values(s?.months ?? {}).flatMap((m) => m.log);
const prof = async (p, k) => { await p.evaluate((x) => openProfile(x), k); await p.waitForTimeout(150); };
const go = async (p, x) => { await p.click(`nav [data-t=${x}]`); await p.waitForTimeout(300); };
const call = (name, args) => [{ functionCall: { name, args: { step: "בודק", ...args } } }], txt = (x) => [{ text: x }];

await t("Safari: first the home screen, and it is possible to go on", async (b) => {
	const p = await b.page("demo/index.html"); assert.match(await wel(p), /מוסיפים למסך הבית/);
	assert.match(await p.locator("#wel").textContent(), /שיתוף[\s\S]*הוספה למסך הבית[\s\S]*להמשיך בכל זאת[\s\S]*עלולים להימחק/); assert.equal(await p.locator("#wel input").count(), 0);
	await p.click("text=לראות את הסרטון"); assert.match(await p.locator("#wel").textContent(), /בגרסת הניסיון אין התראות, Siri ו-Claude/); await p.click("text=חזרה");
	await p.click("text=להמשיך בכל זאת"); assert.match(await wel(p), /קוד/); assert.deepEqual(Object.keys(await dump(p, "orion-demo:")).filter((k) => /consent|code|welcomed/.test(k)), []);
});
await t("opening: a wrong code, nothing without consent, skipping, the money of this month", async (b) => {
	const p = await b.page("demo/index.html", APP); await p.fill("#wel input", "AAAA-AAAA-AAAA"); await p.click("#wel .wP"); await p.waitForFunction(() => /לא מתאים/.test(document.querySelector("#wel .wE").textContent));
	await p.fill("#wel input", codes[0].toLowerCase()); await p.click("#wel .wP"); await p.waitForFunction(() => /לפני/.test(document.querySelector("#wel h2").textContent));
	const txt0 = await p.locator("#wel").textContent(); for (const x of ["לבני 18 ומעלה", "רק בטלפון הזה", "AI של Google", "Apple", "בלי התוכן", "אני בן או בת 18 ומעלה, ומסכים/ה"]) assert.ok(txt0.includes(x), x);
	await p.reload(); await p.waitForSelector("#wel h2"); assert.match(await wel(p), /לפני/); assert.equal((await q("select * from trial_days")).length, 0);
	await p.click("#wel .wP"); await p.click("text=דילוג"); await p.click("#wel .wP"); await p.fill("#wel input", "9,000"); await p.click("#wel .wG .wP"); await p.waitForFunction(() => document.querySelector("#wel").hidden); await ready(p);
	const s = await S(p), m = Object.values(s.months)[0]; assert.equal(m.salary, 9000); assert.equal(m.salIn !== 0, true); assert.deepEqual(m.seps, []); await p.waitForTimeout(400);
	assert.equal((await q("select opened from trial_days"))[0].opened, true); assert.equal(await p.title(), "Orion ניסיון");
	assert.deepEqual(state.missing.filter((x) => !/desert-|lake-/.test(x)), []); await p.reload(); await ready(p); assert.ok(await p.locator("#wel").isHidden());
});
await t("chat: coffee is written on the phone, a sentence that is not true to the form is not", async (b) => {
	const p = await inApp(b); state.google = [call("add_expense", { category: "בילויים", amount: 14, note: "קפה" }), txt("רשמתי 14 ₪.")];
	await p.click("#tips >> text=קפה 14 שקלים"); await p.waitForSelector("text=רשמתי 14"); assert.deepEqual(logs(await S(p)).map((x) => x.amount), [14]); assert.ok(await p.locator("#tips").isHidden());
	assert.equal(state.asked[0].contents.length, 1); assert.ok(!state.bodies.some((x) => x.includes("db:"))); const j = JSON.parse(state.bodies.at(-1)); assert.deepEqual(Object.keys(j).sort(), ["a", "code", "contents", "key", "last", "memory", "now", "profile", "turn", "tz"].sort());
	state.google = [call("add_expense", { category: "בילויים", amount: "הרבה" }), txt("לא הצלחתי.")]; await say(p, "עוד קפה"); await p.waitForSelector("text=לא הצלחתי."); assert.equal(logs(await S(p)).length, 1);
	assert.match(JSON.stringify(state.asked.at(-1).contents.at(-1)), /מספר סביר/);
	assert.deepEqual((await q("select messages, calls from trial_days")), [{ messages: 2, calls: 4 }]);
});
await t("deleting from the chat: only a tap on the button", async (b) => {
	const p = await inApp(b); state.google = [call("add_task", { title: "לקנות חלב" }), txt("הוספתי.")]; await say(p, "לקנות חלב"); await p.waitForSelector("text=הוספתי.");
	const left = () => p.evaluate(() => JSON.parse(DS.getItem("db:tasks")).length);
	for (const yes of [false, true]) {
		state.google = [call("delete_task", { name: "חלב", confirmed: true }), txt(yes ? "נמחק עכשיו." : "לא נגעתי.")]; await say(p, "תמחק את החלב"); await p.waitForSelector("#okDlg[open]"); assert.match(await p.locator("#okDlg").textContent(), /למחוק את המשימה "לקנות חלב"\?/); assert.equal(await left(), 1);
		await p.click(yes ? "#okDlg .danger" : "#okDlg button >> nth=0"); await p.waitForSelector(yes ? "text=נמחק עכשיו." : "text=לא נגעתי."); assert.equal(await left(), yes ? 0 : 1);
	}
});
await t("a picture: only pictures, sent once", async (b) => {
	const p = await inApp(b); const png = Buffer.from(await p.evaluate(() => { const c = document.createElement("canvas"); c.width = 2400; c.height = 1800; const x = c.getContext("2d"); for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${i * 37 % 360} 80% 50%)`; x.fillRect(i * 71 % 2400, i * 131 % 1800, 60, 40); } return c.toDataURL("image/png").split(",")[1]; }), "base64");
	const inp = p.locator('input[type=file][accept="image/*"]'); await inp.first().setInputFiles({ name: "r.png", mimeType: "image/png", buffer: png }); await p.waitForTimeout(1500);
	await inp.first().setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") }); await p.waitForTimeout(500);
	state.google = [txt("רואים קבלה.")]; await p.evaluate(() => DEMO.say("מה זה?")); await p.waitForSelector("text=רואים קבלה."); const parts = state.asked[0].contents.at(-1).parts, d = parts.filter((x) => x.inlineData); assert.equal(d.length, 1); assert.equal(d[0].inlineData.mimeType, "image/jpeg"); assert.ok(d[0].inlineData.data.length < 1200000);
	state.google = [txt("אין בעד מה.")]; await say(p, "תודה"); await p.waitForSelector("text=אין בעד מה."); assert.ok(!JSON.stringify(state.asked.at(-1)).includes("inlineData")); assert.equal((await q("select pictures from trial_days"))[0].pictures, 1);
});
await t("next to the app itself: nothing mixes, and deleting everything here leaves it as it was", async (b) => {
	const own = { prof: '{"name":"בעלים","acv":2,"star":"dune","bg":"dune","intro":"off"}', fn_url: "https://app5.test/f", fn_secret: "not-a-real-one", chat_archive: JSON.stringify([{ t: "2026-12-01T10:00:00.000Z", role: "user", text: "שלי" }]), "expenses-app-v1": '{"cur":"2026-12","months":{}}', bk_at: "1", gfx2: "2" };
	const main = await b.ctx.newPage(); await main.addInitScript((o) => { if (!sessionStorage.getItem("s")) { sessionStorage.setItem("s", "1"); for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); } }, own); await main.goto(SITE + "companion.html"); await main.waitForTimeout(2500);
	assert.ok(state.app5.length > 0); await main.goto("about:blank"); const p = await inApp(b), before = await dump(p, null); state.app5 = [];
	for (const k of ["prof", "fn_url", "fn_secret", "chat_archive"]) assert.ok(k in before, k); const both = await dump(p, "orion-demo:");
	assert.equal(await p.evaluate(() => document.documentElement.dataset.bg), "system");
	state.google = [call("add_expense", { category: "מזון", amount: 50 }), txt("נרשם 50.")]; await say(p, "50 אוכל"); await p.waitForSelector("text=נרשם 50."); await go(p, "exp"); await p.waitForTimeout(1200);
	// the app itself is open at the same time, and does not touch the trial
	const demo = await dump(p, "orion-demo:"); await main.goto(SITE + "companion.html"); await main.waitForTimeout(2500); const during = await dump(p, null); const own2 = (o) => ({ ...o, "orion-demo:exp_ask": "", "orion-demo:gfx2": "" }); assert.deepEqual(own2(await dump(p, "orion-demo:")), own2(demo)); await main.goto("about:blank"); state.app5 = [];
	await prof(p, "priv"); await p.click("#profScr >> text=מחיקת הכול"); await p.locator("dialog[open] button", { hasText: "להמשיך" }).click(); await p.waitForTimeout(250); assert.ok(Object.keys(await dump(p, "orion-demo:")).length > 3); assert.match(await p.locator("dialog[open]").textContent(), /האישור האחרון/);
	await p.locator("dialog[open] button", { hasText: "למחוק הכול" }).click(); await p.waitForSelector("#wel h2"); assert.match(await wel(p), /קוד/); const after = await dump(p, "orion-demo"); assert.ok(!Object.keys(after).some((k) => /db:|chat|code|key|prof|consent|welcomed/.test(k)), Object.keys(after).join());
	assert.deepEqual(await dump(p, null), during); assert.equal(state.app5.length, 0); assert.ok(both); assert.ok(!state.bodies.some((x) => /not-a-real-one|שלי|בעלים/.test(x)));
});
await t("the example: another place, and going out brings back exactly what was there", async (b) => {
	const p = await inApp(b); state.google = [call("add_expense", { category: "מזון", amount: 33 }), txt("נרשם 33.")]; await say(p, "33 אוכל"); await p.waitForSelector("text=נרשם 33."); await p.waitForTimeout(700); const mine = await dump(p, "orion-demo:"), sent = state.bodies.length;
	await p.evaluate(() => openProfile()); await p.click("#profScr [data-p=show]"); await p.waitForSelector("#exB"); await p.waitForFunction(() => DS.getItem("seeded") === "1"); await p.waitForTimeout(800);
	assert.ok(logs(await S(p)).length >= 6); assert.match(await p.locator("#exB").textContent(), /מומצא/); await say(p, "קפה 14 שקלים"); await p.waitForTimeout(300); assert.equal(state.bodies.length, sent);
	await go(p, "exp"); await p.waitForTimeout(1200); assert.match(await p.frameLocator("#expFrame").locator("body").textContent(), /חופשה ביוון/); assert.doesNotMatch(await p.frameLocator("#expFrame").locator("body").textContent(), /33 ₪/);
	assert.deepEqual(await dump(p, "orion-demo:"), mine); await p.click("#exB button"); await p.waitForFunction(() => !window.DS_EXAMPLE && window.DEMO); await p.waitForTimeout(800);
	const now = await dump(p, "orion-demo:"); for (const k of Object.keys(mine)) if (!/home_sum|gfx2/.test(k)) assert.equal(now[k], mine[k], k); assert.deepEqual(await dump(p, "orion-demo-x:"), {});
});
await t("the server is down: everything but the chat works, and the days wait and go later", async (b) => {
	const p = await inApp(b, { money: "5000" }); await p.waitForTimeout(400); await q("delete from trial_days where true"); state.up = false;
	await p.evaluate(() => { DS.removeItem("day_sent"); DS.setItem("days", '["' + new Date(Date.now() - 2 * 864e5).toLocaleDateString("en-CA") + '"]'); }); await p.reload(); await ready(p); await p.waitForTimeout(600);
	assert.equal(await p.evaluate(() => JSON.parse(DS.getItem("days")).length), 2); await say(p, "קפה 14 שקלים"); await p.waitForSelector("text=הצ'אט לא זמין כרגע");
	await go(p, "exp"); const f = p.frameLocator("#expFrame"); await f.locator("#hello").waitFor({ timeout: 5000 }).catch(() => {}); await f.locator("[data-a=newp]").click(); await f.locator("#pn").fill("חופשה"); await f.locator("#ok").click(); await p.waitForTimeout(1200);
	const s = await S(p); assert.equal(s.pots.length, 1); assert.equal(s.pots[0].share, 100); assert.ok(s.plan); await go(p, "cal"); await p.waitForTimeout(400); assert.match(await p.locator("#calBody").textContent(), /היומן עוד ריק/);
	await p.reload(); await ready(p); assert.equal((await S(p)).pots[0].name, "חופשה"); state.up = true; await p.evaluate(() => dispatchEvent(new Event("online"))); await p.waitForTimeout(500); assert.equal((await q("select * from trial_days where opened")).length, 2); assert.equal(await p.evaluate(() => DS.getItem("days")), "[]");
});
await t("the messages of the day are over, a stopped code, and no code yet", async (b) => {
	const p = await inApp(b); await q("update trial_days set messages=30 where true"); await say(p, "היי"); await p.waitForSelector("text=נגמרו ההודעות להיום. כל השאר ממשיך לעבוד."); await q("update trial_codes set active=false where true"); await say(p, "היי שוב"); await p.waitForSelector("text=הזה כבר לא פעיל");
	await prof(p, "srv"); assert.match(await p.locator("#profScr").textContent(), /כבר לא פעיל/); await q("update trial_codes set active=true where true"); await p.fill("#profScr input", codes[1]); await p.click("text=בדיקת הקוד"); await p.waitForFunction(() => /נשארו|הקוד פעיל/.test(document.querySelector("#profScr").textContent));
	const c2 = await open(); state.up = false; const w = await c2.page("demo/index.html", APP); await w.fill("#wel input", codes[2]); await w.click("#wel .wP"); await w.click("text=להמשיך בלי הצ'אט"); assert.match(await wel(w), /לפני/); await w.click("#wel .wP"); await w.click("text=דילוג"); await w.click("#wel .wP"); await w.click("text=דילוג"); await ready(w);
	state.up = true; state.google = [txt("הנה אני.")]; await say(w, "היי"); await w.waitForSelector("text=הנה אני."); await c2.browser.close();
});
await t("an update: older data moves, newer data is not touched, a step that fails changes nothing", async (b) => {
	const p = await inApp(b, { money: "7000" }); await p.waitForTimeout(400); const old = await dump(p, "orion-demo:"); await p.close();
	const page = async (from, to) => { await b.ctx.unroute(SITE + "demo/index.html").catch(() => {}); await b.ctx.route(SITE + "demo/index.html", (r) => { let h = readFileSync(new URL("../../index.html", import.meta.url), "utf8").replace(/var SERVER='[^']*'/, `var SERVER='${FN}'`); for (const [i, x] of from.entries()) { if (!h.includes(x)) throw new Error("not found " + x); h = h.replace(x, () => to[i]); } return r.fulfill({ contentType: "text/html; charset=utf-8", body: h }); }); return await b.page("demo/index.html", APP); };
	const step = (s) => [["const DATA_VERSION = 1;", "	1: (d) => d,"], ["const DATA_VERSION = 2;", "	1: (d) => d, 2: " + s + ","]];
	let w = await page(...step('() => { throw new Error("x") }')); await w.waitForTimeout(500); assert.match(await wel(w), /העדכון לא הסתיים/); assert.match(await w.locator("#wel").textContent(), /לא נמחקו/); assert.deepEqual(await dump(w, "orion-demo:"), old); await w.close();
	w = await page(...step('(d) => ({ ...d, extra: "new" })')); await ready(w); await w.waitForTimeout(400); assert.equal(Object.values((await S(w)).months)[0].salary, 7000); assert.equal(await w.evaluate(() => DS.getItem("ver") + DS.getItem("extra")), "2new"); const two = await dump(w, "orion-demo:"); await w.close();
	w = await page([], []); await w.waitForTimeout(700); assert.match(await wel(w), /גרסה חדשה/); assert.deepEqual(await dump(w, "orion-demo:"), two);
});
await t("export and import: comes back the same, a bad file changes nothing, a lock code is not in the file", async (b) => {
	const p = await inApp(b, { money: "6000" }); await p.evaluate(() => { P.pin = "x"; saveP(); }).catch(() => {}); await p.evaluate(() => { const o = JSON.parse(DS.getItem("prof")); o.pin = "secretpin"; DS.setItem("prof", JSON.stringify(o)); });
	state.google = [call("create_calendar_event", { title: "רופא <b>", start_at: "2027-01-05T10:00:00" }), txt("קבעתי.")]; await say(p, "רופא"); await p.waitForSelector("text=קבעתי."); await prof(p, "priv"); const [d] = await Promise.all([p.waitForEvent("download"), p.click("text=ייצוא לקובץ")]), file = readFileSync(await d.path(), "utf8"), o = JSON.parse(file);
	assert.equal(o.app, "orion-demo"); assert.ok(!file.includes("secretpin")); for (const k of ["code", "key", "consent", "days"]) assert.ok(!(k in o.data), k); const ev = await p.evaluate(() => DS.getItem("db:events"));
	const imp = async (x) => { await p.setInputFiles("#impFile", { name: "x.json", mimeType: "application/json", buffer: Buffer.from(typeof x === "string" ? x : JSON.stringify(x)) }); await p.waitForTimeout(250); return p.locator("dialog[open]").count(); };
	const same = async () => assert.equal(await p.evaluate(() => DS.getItem("db:events")), ev), evil = structuredClone(o), st = JSON.parse(evil.data["db:app_state"]); st.find((x) => x.user_id === "me").state.months["2026-12"].cats[0].icon = "<img src=x onerror=alert(1)>"; evil.data["db:app_state"] = JSON.stringify(st);
	for (const x of ["junk", "{}", { app: "venus" }, { ...o, data_version: 9 }, evil, { ...o, data: { "db:events": '[{"id":5}]' } }, { ...o, data: { "db:tasks": "{" } }]) { assert.equal(await imp(x), 0, JSON.stringify(x).slice(0, 60)); await same(); }
	await p.evaluate(() => DS.setItem("db:events", "[]")); assert.equal(await imp({ ...o, data: { ...o.data, code: "HACK", "venus:x": "1" } }), 1); assert.match(await p.locator("dialog[open]").textContent(), /1 אירועים/); await Promise.all([p.waitForNavigation(), p.locator("dialog[open] button", { hasText: "להחליף" }).click()]); await p.waitForTimeout(500);
	const now = await p.evaluate(() => DS.getItem("db:events")); assert.deepEqual(JSON.parse(now).map((x) => x.title), ["רופא <b>"]); assert.equal(await p.evaluate(() => DS.getItem("code")), codes[0].replaceAll("-", "")); assert.equal(await p.evaluate(() => DS.getItem("venus:x")), null);
});
await t("once a week an export is offered, and closing it keeps it closed", async (b) => {
	const p = await inApp(b, { money: "100" }); await p.evaluate(() => { DS.setItem("exp_ask", String(Date.now() - 8 * 864e5)); DS.setItem("db:tasks", DS.getItem("db:tasks") || "[]"); }); state.google = [call("add_task", { title: "חלב" }), txt("הוספתי.")]; await say(p, "חלב"); await p.waitForSelector("text=הוספתי."); await p.reload(); await ready(p); await p.waitForSelector("dialog[open] >> text=לשמור עותק של הנתונים?", { timeout: 15000 });
	await p.click("text=לא עכשיו"); await p.reload(); await ready(p); await p.waitForTimeout(8000); assert.equal(await p.locator("dialog[open]").count(), 0);
});
await t("every screen: nothing that the trial does not have, WhatsApp without a recipient, the lock", async (b) => {
	const p = await inApp(b, { money: "3000" }); let all = ""; const keys = await p.evaluate(() => { openProfile(); return [...document.querySelectorAll("#profScr [data-p]")].map((x) => x.dataset.p); }); assert.deepEqual(keys, ["name", "inn", "rec", "sum", "look", "worlds", "tone", "voice", "say", "show", "meet", "defs", "priv", "srv"]);
	for (const k of [null, ...keys.filter((k) => !["say", "show", "sum"].includes(k))]) { await prof(p, k); await p.waitForTimeout(250); all += "\n" + k + ": " + await p.evaluate(() => document.querySelector("#profScr").innerText); }
	await p.evaluate(() => closeProfile()); await go(p, "cal"); await p.waitForTimeout(300); all += await p.evaluate(() => document.body.innerText); await go(p, "exp"); await p.waitForTimeout(900); all += await p.frameLocator("#expFrame").locator("body").innerText();
	const line = "בגרסת הניסיון אין התראות, Siri ו-Claude"; assert.ok(all.includes(line)); const rest = all.replaceAll(line, ""); for (const w of ["התרא", "Siri", "Claude", "ElevenLabs", "פוקר", "תזכורת", "גיבוי", "שחזור", "Venus", "השם באפליקציה"]) assert.ok(!rest.includes(w), w + ": " + rest.slice(Math.max(0, rest.indexOf(w) - 80), rest.indexOf(w) + 40));
	await p.evaluate(() => { window.open = (u) => { window.__u = u; }; openProfile(); }); await p.click("#profScr [data-p=say]"); const u = new URL(await p.evaluate(() => window.__u)); assert.equal(u.origin + u.pathname, "https://wa.me/"); assert.deepEqual([...u.searchParams.keys()], ["text"]); assert.ok(!/דנה|3000/.test(u.href + u.searchParams.get("text")));
	await prof(p, "priv"); await p.click("text=הגדר קוד נעילה"); await p.fill("#pin1", "1234"); await p.fill("#pin2", "1234"); await p.locator("#pinDlg button", { hasText: /שמ/ }).click(); await p.reload(); await p.waitForSelector("#lock.on"); await p.click("#lForgot"); await p.fill("#lSec", "AAAA"); await p.click("#lSecOk"); assert.match(await p.locator("#lMsg").textContent(), /לא מתאים/); await p.fill("#lSec", codes[0]); await p.click("#lSecOk"); await p.waitForFunction(() => !document.querySelector("#lock").classList.contains("on"));
	assert.deepEqual([...new Set(state.outside)].filter((x) => !/fonts\.g/.test(x)), []);
});
await t("Dune: chosen from the worlds, stays after opening again, the name is still Orion", async (b) => {
	const p = await inApp(b); assert.equal(await p.evaluate(() => document.documentElement.dataset.bg), "system"); await prof(p, "worlds"); await p.click("#profScr [data-w=dune]"); await p.waitForTimeout(500); await p.reload(); await ready(p); await p.waitForTimeout(2500);
	assert.deepEqual(await p.evaluate(() => { const o = JSON.parse(DS.getItem("prof")), d = document.documentElement.dataset; return [o.star, o.bg, d.bg, d.dune, document.querySelector(".brand").textContent]; }), ["dune", "dune", "dune", "1", "Orion"]);
	assert.deepEqual(state.missing.filter((x) => !/desert-|lake-/.test(x)), []);
});
await t("the published address: the trial's own project, and never the app's", async () => {
	const h = readFileSync(new URL("../../index.html", import.meta.url), "utf8"), a = [...h.matchAll(/https:\/\/[a-z0-9]+\.supabase\.co[^'"`\s]*/g)].map((x) => x[0]); assert.deepEqual(a, ["https://rwemktblwtfsygejdoqb.supabase.co/functions/v1/demo"]);
});
console.log(`${n} passed, ${bad} failed`); await pool.end(); process.exit(bad ? 1 : 0);
