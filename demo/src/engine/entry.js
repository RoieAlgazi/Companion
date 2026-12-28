// app5's own logic, running on the phone. build.mjs swaps config.ts, siri.ts, claude.ts, push.ts and voice.ts for stubs.js
import { handler } from "../../../supabase/functions/app5/index.ts";
import { chargeDue, homeSummary, norm, runTool, setTz } from "../../../supabase/functions/app5/core.ts";
import { migrate, DATA_VERSION } from "./migrate.js";
import { sb } from "./stubs.js";

const NOT_HERE = /^(notify_(?!get)|quick_|claude_|backup_|settings_last|tts)/;
// the summaries write sums with the currency of the settings, which app5 reads from the notification settings
export async function currency() {
	let cur = "₪"; try { cur = JSON.parse(globalThis.DS.getItem("prof") || "{}").cur || cur; } catch { /* the usual one */ }
	const { data } = await sb.from("notify_settings").select("settings").eq("user_id", "me").maybeSingle();
	if ((data?.settings?.cur ?? "₪") !== cur) await sb.from("notify_settings").upsert({ user_id: "me", settings: { cur } });
}
// what the page used to send to the server
export async function api(body) {
	if (NOT_HERE.test(body.action ?? "") || body.stream) throw new Error("זה לא קיים בגרסת הניסיון");
	if (/^summary_/.test(body.action ?? "")) await currency();
	const r = await handler(new Request("https://phone.invalid/", { method: "POST", body: JSON.stringify(body) }));
	const j = await r.json();
	if (!r.ok) { const e = new Error(j.error || "שגיאה"); e.status = r.status; throw e; }
	return j;
}
export { chat, check, isDelete, target, shorten, LIMITS } from "./chat.js";
export { exportData, putFile, readFile } from "./file.js";
export { migrate, DATA_VERSION, runTool, chargeDue, setTz, homeSummary, norm };
