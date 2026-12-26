// The server of Claude (MCP). It is separate from app5: a key of Claude opens only the tools in tools.ts, and app5 does not know this key.
// auth.ts decides who gets in. The sign-in is done by Supabase Auth, and its approval screen is connect.html.
import { createMcpHandler } from "npm:@modelcontextprotocol/server@2.6.0";
import { claude, Down, ISSUER, mayApprove, METADATA, RESOURCE } from "./auth.ts";
import { server } from "./tools.ts";

const PAGE = "https://roiealgazi.github.io";
const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (o: unknown, status = 200, more: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: { ...HEADERS, ...more } });
const silent = { debug() {}, info() {}, warn() {}, error() {} }; // the content of a request is never written to the logs
// what this request may do is kept only for this request
const handle = (req: Request, may: { write: boolean }) => createMcpHandler(() => server(may), { responseMode: "json", maxRequestBodySize: 65536, logger: silent, onerror: () => {} }).fetch(req);

Deno.serve(async (req) => {
	const path = new URL(req.url).pathname.replace(/^(\/functions\/v1)?\/claude/, "").replace(/\/+$/, "");
	try {
		// where to sign in. Public, and the same for everybody
		if (path === "/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource") {
			return json({ resource: RESOURCE, resource_name: "Orion", authorization_servers: [ISSUER], bearer_methods_supported: ["header"], scopes_supported: ["email"] });
		}
		if (path === "/connect") {
			const cors = { "Access-Control-Allow-Origin": PAGE, "Access-Control-Allow-Headers": "authorization, content-type, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
			if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
			if (req.method !== "POST" || (req.headers.get("origin") ?? PAGE) !== PAGE) return json({ state: "other" }, 403, cors);
			const b = await req.json().catch(() => null);
			return json({ state: await mayApprove(req, b?.authorization_id) }, 200, cors);
		}
		if (path) return json({ error: "not_found" }, 404);
		if (req.headers.has("origin") && !/^https:\/\/claude\.(ai|com)$/.test(req.headers.get("origin")!)) return json({ error: "forbidden" }, 403);
		const may = await claude(req);
		if (!may) return json({ error: "invalid_token" }, 401, { "WWW-Authenticate": `Bearer ${req.headers.has("authorization") ? 'error="invalid_token", ' : ""}resource_metadata="${METADATA}", scope="email"` });
		return await handle(req, may);
	} catch (e) {
		console.error("claude", e instanceof Down ? e.message : "failed");
		return json({ error: "temporarily_unavailable" }, 503);
	}
});
