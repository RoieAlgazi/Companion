import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Connection settings. The real values are stored as Supabase secrets, never in this file.
export const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const SECRET = Deno.env.get("APP_SECRET") ?? "";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-app-secret, x-orion-key, authorization, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

export const authorized = (req: Request) => !!SECRET && req.headers.get("x-app-secret") === SECRET;

export const gemini = (body: unknown, signal?: AbortSignal) =>
  fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify(body),
    signal,
  });
