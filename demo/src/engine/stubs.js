// What app5 has and the trial does not: the server's secrets, Siri, Claude, ElevenLabs and phone notifications.
import { database } from "./db.js";
export const sb = database({ getItem: (k) => globalThis.DS.getItem(k), setItem: (k, v) => globalThis.DS.setItem(k, v) });
export const CORS = {};
export const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
export const authorized = () => true; // there is no server here: the page calls the code directly
export const gemini = async () => { throw new Error("not in the trial"); }; // the monthly tip is then written by code
const no = async () => ({ error: "זה לא קיים בגרסת הניסיון" });
export const siri = () => ({ handle: no, lost: no, action: no });
export const claudeAction = no, claudeNews = async () => [], claudeTold = async () => {};
export const cronAllowed = async () => false, publicKey = async () => "", readSub = () => null, send = async () => "failed";
export const tts = no;
