// Builds the trial (demo/) from the app itself: npm ci && npm run build, inside demo/src.
// It only reads companion.html, expenses.html and app5. Every change to a page is a replacement that must match
// exactly once, so when the app changes in a way the trial does not know, the build stops instead of guessing.
import * as esbuild from "esbuild";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { trialTools } from "./tools.mjs";
import { SERVER } from "./server.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../.."), APP5 = ROOT + "/supabase/functions/app5";
const OUT = resolve(process.env.DEMO_OUT ?? HERE + "/..");
const read = (f) => readFileSync(f, "utf8"), hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 10);
export function once(s, a, b, why = "") {
	const n = s.split(a).length - 1;
	if (n !== 1) throw new Error(`build: expected once, found ${n} times${why ? " (" + why + ")" : ""}: ${String(a).slice(0, 160)}`);
	return s.replace(a, () => b);
}

// 1. the tool list of the trial, for the server and for the check on the phone
const t = await esbuild.build({ entryPoints: [APP5 + "/tools.ts"], bundle: true, format: "esm", write: false });
const { DECL, STEP } = await import("data:text/javascript;base64," + Buffer.from(t.outputFiles[0].contents).toString("base64"));
mkdirSync(ROOT + "/supabase/functions/demo", { recursive: true });
if (!process.env.DEMO_OUT) writeFileSync(ROOT + "/supabase/functions/demo/tools.js", trialTools(DECL, STEP));

// 2. money.js: an exact copy, so a later change in the app does not reach the friends by itself
const money = read(APP5 + "/money.js"), moneyUrl = "./money.js?v=" + hash(money);
mkdirSync(OUT, { recursive: true });
writeFileSync(OUT + "/money.js", money);

// 3. app5's logic for the phone
const swap = {
	name: "trial",
	setup(b) {
		const stub = HERE + "/engine/stubs.js";
		b.onResolve({ filter: /\/(config|siri|claude|push|voice)\.ts$/ }, () => ({ path: stub }));
		b.onResolve({ filter: /money\.js$/ }, () => ({ path: moneyUrl, external: true }));
		b.onResolve({ filter: /^(https?:|npm:|jsr:|node:)/ }, (a) => { throw new Error("build: app5 loads something from outside: " + a.path); });
		b.onLoad({ filter: /app5\/index\.ts$/ }, (a) => {
			let s = read(a.path);
			const from = s.indexOf("// ---------- pictures and documents the user attached"), to = s.indexOf("\nDeno.serve(async (req) => {");
			if (from < 0 || to < from) throw new Error("build: the chat part of app5/index.ts moved");
			s = s.slice(0, from) + 'const chat = async (..._: any[]): Promise<string> => { throw new Error("not here"); };' + s.slice(to); // the trial has its own chat
			s = once(s, "\nDeno.serve(async (req) => {", "\nexport const handler = (async (req: Request) => {");
			return { contents: s, loader: "ts", resolveDir: APP5 };
		});
		b.onLoad({ filter: /app5\/core\.ts$/ }, (a) => ({ // no ready-made topic of its own for new months
			contents: once(read(a.path), 'cats: defCats(), seps: [{ id: "poker", name: "פוקר", icon: "♠️", amount: 0 }], log', "cats: defCats(), seps: [], log"), loader: "ts", resolveDir: APP5,
		}));
	},
};
const e = await esbuild.build({ entryPoints: [HERE + "/engine/entry.js"], bundle: true, format: "esm", target: "safari16.4", minify: true, charset: "utf8", legalComments: "none", write: false, plugins: [swap] });
const engine = e.outputFiles[0].text;
if (/\bDeno\b|esm\.sh|supabase\.co/.test(engine)) throw new Error("build: something of the server is left in the engine");
writeFileSync(OUT + "/engine.js", engine);

// 4. the two pages
const { pages } = await import(pathToFileURL(HERE + "/page.mjs"));
for (const [name, text] of Object.entries(pages({ read, once, root: ROOT, here: HERE, moneyUrl, engineUrl: "./engine.js?v=" + hash(engine), server: process.env.DEMO_SERVER ?? SERVER }))) {
	writeFileSync(OUT + "/" + name, text);
	console.log(name.padEnd(22), Math.round(text.length / 1024) + " KB");
}
console.log("engine.js".padEnd(22), Math.round(engine.length / 1024) + " KB");
