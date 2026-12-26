// Who is asking. Supabase Auth signs the keys, and here every request is checked again: a real key, of the owner,
// that was given to Claude, and that belongs to the one connection which was allowed in the profile and was not cut.
// Nothing about the key or the request is ever written to the logs.
// deno-lint-ignore-file no-explicit-any
import { createRemoteJWKSet, errors, jwtVerify } from "npm:jose@6.3.1";
import { sb } from "../app5/config.ts";

const BASE = Deno.env.get("SUPABASE_URL")!.replace(/\/+$/, ""), OWNER = (Deno.env.get("ORION_OWNER_ID") ?? "").trim().toLowerCase();
export const ISSUER = `${BASE}/auth/v1`, RESOURCE = `${BASE}/functions/v1/claude`, METADATA = `${RESOURCE}/oauth-protected-resource`;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KEYS = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`), { timeoutDuration: 4000 });

// "down" is not "no": when the check itself could not be done, Claude should try again and not ask to sign in
export class Down extends Error {}

async function claims(req: Request): Promise<any | null> {
	const token = req.headers.get("authorization")?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i)?.[1];
	if (!token || !UUID.test(OWNER)) return null; // without the owner's id nobody gets in
	try {
		const { payload } = await jwtVerify(token, KEYS, { issuer: ISSUER, audience: "authenticated", algorithms: ["ES256", "RS256"], requiredClaims: ["exp", "sub", "session_id"], clockTolerance: 5 });
		return payload.sub === OWNER && payload.role === "authenticated" && UUID.test(String(payload.session_id)) ? payload : null;
	} catch (e) {
		if (e instanceof errors.JWKSTimeout || !(e instanceof errors.JOSEError)) throw new Down("keys");
		return null;
	}
}

// a request of Claude. null = refused
export async function claude(req: Request): Promise<{ write: boolean } | null> {
	const c = await claims(req);
	if (!c || !UUID.test(String(c.client_id))) return null;
	const { data, error } = await sb.rpc("claude_check", { p_owner: OWNER, p_session: c.session_id, p_client: c.client_id });
	if (error) throw new Down("check");
	return data?.ok === true ? { write: data.write === true } : null;
}

// The approval screen asks this right after the owner signed in with the password, before anything is approved
export async function mayApprove(req: Request, id: unknown): Promise<string> {
	const c = await claims(req);
	if (!c || c.client_id) return "user"; // another account, or a key of Claude itself
	if (typeof id !== "string" || !/^[\w-]{10,200}$/.test(id)) return "expired";
	const { data, error } = await sb.rpc("claude_request", { p_auth: id, p_resource: RESOURCE });
	if (error) throw new Down("request");
	return String(data);
}
