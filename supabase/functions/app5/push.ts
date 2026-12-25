// Web Push: signs, encrypts and sends one message to the phone (RFC 8291, RFC 8292).
// The private key is made here once and is kept only in the Supabase Vault. It is never shown or logged.
import { sb } from "./config.ts";

export type Sub = { endpoint: string; p256dh: string; auth: string };
export type Sent = "ok" | "gone" | "retry" | "failed";

const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...a: Uint8Array[]) => {
	const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
	let i = 0;
	for (const x of a) { o.set(x, i); i += x.length; }
	return o;
};
const EC = { name: "ECDSA", namedCurve: "P-256" }, DH = { name: "ECDH", namedCurve: "P-256" };

// only real push services, so a wrong address can never make the server call something else
const HOSTS = /^(.+\.push\.apple\.com|fcm\.googleapis\.com|.+\.push\.services\.mozilla\.com|.+\.notify\.windows\.com)$/;
// deno-lint-ignore no-explicit-any
export function readSub(s: any): Sub | null {
	try {
		const u = new URL(s.endpoint), p256dh = String(s.keys.p256dh), auth = String(s.keys.auth);
		if (u.protocol !== "https:" || !HOSTS.test(u.hostname) || s.endpoint.length > 2000) return null;
		return un64(p256dh).length === 65 && un64(auth).length === 16 ? { endpoint: s.endpoint, p256dh, auth } : null;
	} catch { return null; }
}

// ---------- secrets, from the Vault ----------
async function rpc(name: string, args = {}) {
	const { data, error } = await sb.rpc(name, args);
	if (error) throw new Error(error.message);
	return data;
}
let vapid: Promise<{ key: CryptoKey; pub: string }> | null = null;
function keys() {
	return vapid ??= (async () => {
		let raw = await rpc("push_vapid");
		if (!raw) {
			const k = await crypto.subtle.generateKey(EC, true, ["sign", "verify"]) as CryptoKeyPair;
			raw = await rpc("push_vapid", { p_new: JSON.stringify(await crypto.subtle.exportKey("jwk", k.privateKey)) }); // the first one saved wins
		}
		const { kty, crv, x, y, d } = JSON.parse(raw);
		return {
			key: await crypto.subtle.importKey("jwk", { kty, crv, x, y, d }, EC, false, ["sign"]),
			pub: b64u(join(new Uint8Array([4]), un64(x), un64(y))),
		};
	})().catch((e) => { vapid = null; throw e; });
}
export const publicKey = async () => (await keys()).pub;

// the scheduled job has its own secret, which opens nothing but the check itself
export async function cronAllowed(req: Request) {
	const got = req.headers.get("x-cron-secret") ?? "";
	return got.length >= 32 && got.length <= 200 && await rpc("push_cron_ok", { p_secret: got }) === true;
}

// ---------- encryption ----------
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
	const k = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
	return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, k, len * 8));
}
export async function encrypt(sub: Sub, text: string) {
	const ua = un64(sub.p256dh), salt = crypto.getRandomValues(new Uint8Array(16));
	const mine = await crypto.subtle.generateKey(DH, true, ["deriveBits"]) as CryptoKeyPair;
	const as = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
	const theirs = await crypto.subtle.importKey("raw", ua as BufferSource, DH, false, []);
	const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256));
	const ikm = await hkdf(un64(sub.auth), shared, join(enc.encode("WebPush: info\0"), ua, as), 32);
	const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
	const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
	const key = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
	const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource }, key, join(enc.encode(text), new Uint8Array([2])) as BufferSource));
	return join(salt, new Uint8Array([0, 0, 16, 0, as.length]), as, body); // record size 4096
}
async function token(endpoint: string) {
	const { key, pub } = await keys(), part = (o: unknown) => b64u(enc.encode(JSON.stringify(o)));
	const head = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://roiealgazi.github.io/Companion/" });
	return `vapid t=${head}.${b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head)))}, k=${pub}`;
}

// ok: accepted. gone: the subscription is dead. retry: surely not accepted, may be tried again.
// failed: refused, or nobody knows if it was accepted. It is not tried again, so nothing is ever sent twice
export async function send(sub: Sub, message: unknown, ttl: number, urgent: boolean): Promise<Sent> {
	const body = await encrypt(sub, JSON.stringify(message)), auth = await token(sub.endpoint);
	try {
		const r = await fetch(sub.endpoint, {
			method: "POST", body, signal: AbortSignal.timeout(15000),
			headers: { Authorization: auth, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(Math.max(60, Math.round(ttl))), Urgency: urgent ? "high" : "normal" },
		});
		if (r.ok) { await r.body?.cancel(); return "ok"; }
		console.error("push:", r.status, (await r.text()).slice(0, 200));
		return r.status === 404 || r.status === 410 ? "gone" : r.status === 429 || r.status >= 500 ? "retry" : "failed";
	} catch (e) {
		console.error("push:", String((e as Error).message ?? e));
		return "failed";
	}
}
