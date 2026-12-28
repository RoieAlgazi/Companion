// The whole site on its real address, without the network: files from this folder, the real function of the trial, a stand-in for Google.
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import pg from "pg";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
export const ROOT = new URL("../../../", import.meta.url).pathname, SITE = "https://roiealgazi.github.io/Companion/", FN = "https://trial.test/demo";
const TYPE = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", mp4: "video/mp4", json: "application/json", webmanifest: "application/manifest+json" };
export const state = { up: true, google: [], asked: [], bodies: [], outside: [], missing: [], app5: [] };
const E = { SUPABASE_URL: "https://db.test", SUPABASE_SECRET_KEYS: '{"default":"k"}', GEMINI_DEMO_KEY: "g" };
globalThis.Deno = { env: { get: (k) => E[k] } };
pg.types.setTypeParser(1082, (v) => v);
export const pool = new pg.Pool({ connectionString: process.env.PG }), q = async (s) => (await pool.query(s)).rows;
globalThis.fetch = async (url, o) => {
	const b = JSON.parse(o.body), k = Object.keys(b);
	if (String(url).startsWith("https://db.test/")) return Response.json((await pool.query(`select public.${String(url).split("/").pop()}(${k.map((x, i) => `${x} => $${i + 1}`)}) r`, k.map((x) => b[x]))).rows[0].r);
	state.asked.push(b); const parts = state.google.shift() ?? [{ text: "בסדר." }];
	return Response.json({ candidates: [{ content: { parts: typeof parts === "function" ? parts(b) : parts } }] });
};
const { handler } = await import("../../../supabase/functions/demo/index.ts");
export async function open(opt = {}) {
	const browser = await chromium.launch(), ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 }, locale: "he-IL", timezoneId: "Asia/Jerusalem", isMobile: true, hasTouch: true, ...opt });
	const errors = [];
	await ctx.route("**/*", async (r) => {
		const u = new URL(r.request().url()), at = u.origin + u.pathname;
		if (at === FN) {
			if (!state.up) return r.abort();
			const m = r.request().method(), body = r.request().postData(); if (body) state.bodies.push(body);
			const x = await handler(new Request(FN, { method: m, headers: { origin: "https://roiealgazi.github.io" }, ...(m === "POST" ? { body } : {}) }));
			return r.fulfill({ status: x.status, headers: Object.fromEntries(x.headers), body: await x.text() });
		}
		if (u.hostname === "app5.test") { state.app5.push(r.request().postData()); return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: {} }); }
		if (!at.startsWith(SITE)) { state.outside.push(at); return r.abort(); }
		const f = ROOT + decodeURIComponent(at.slice(SITE.length));
		if (!existsSync(f) || !statSync(f).isFile()) { state.missing.push(at); return r.fulfill({ status: 404, body: "" }); }
		let b = readFileSync(f); if (f.endsWith("/demo/index.html")) b = b.toString().replace(/var SERVER='[^']*'/, `var SERVER='${state.fn ?? FN}'`);
		if (f.endsWith("/demo/index.html") && !b.includes("var SERVER='" + (state.fn ?? FN))) throw new Error("server address not set");
		return r.fulfill({ status: 200, contentType: TYPE[f.split(".").pop()] ?? "application/octet-stream", body: b });
	});
	const page = async (url, before) => { const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/Failed to load|net::/.test(m.text())) errors.push(m.text()); }); if (before) await p.addInitScript(before); await p.goto(SITE + url); return p; };
	return { browser, ctx, page, errors };
}
export const APP = () => { try { Object.defineProperty(navigator, "standalone", { get: () => true }); } catch { /* there */ } }; // opened from the icon
export const wel = (p) => p.locator("#wel h2").textContent();
export async function enter(p, code, { name = "דנה", money = "" } = {}) {
	await p.fill("#wel input", code); await p.click("#wel .wP"); await p.waitForFunction(() => /לפני/.test(document.querySelector("#wel h2")?.textContent));
	await p.click("#wel .wP"); await p.fill("#wel input", name); await p.click("#wel .wP"); await p.click("#wel .wP");
	if (money) await p.fill("#wel input", money); await p.click("#wel .wG .wP"); await p.waitForFunction(() => document.querySelector("#wel").hidden);
}
// the opening animation waits for a tap when it has sound, and a second tap ends it
export async function ready(p) {
	for (let i = 0; i < 60; i++) {
		await p.waitForTimeout(300);
		if (await p.evaluate(() => !!window.DEMO && !window.INTRO_ON && !document.documentElement.classList.contains("pre"))) return;
		await p.evaluate(() => { if (window.INTRO_ON) document.querySelector("#introC")?.click(); });
	}
	throw new Error("the opening animation did not end");
}
