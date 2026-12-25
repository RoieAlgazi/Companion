// Speech with an ElevenLabs voice. The key is the Supabase secret ELEVENLABS_API_KEY, never in this file.
const HOST = "api.elevenlabs.io";
const why = (t: string) =>
  /quota|credit/i.test(t) ? "quota" : /api.?key|unauthori|permission/i.test(t) ? "bad_key" : /paid|subscri|free.?(user|tier)|upgrade/i.test(t) ? "plan" : /voice/i.test(t) ? "voice" : "failed";

// v4 Turbo works only over a socket
function turbo(key: string, voice: string, text: string): Promise<Uint8Array[]> {
  return new Promise((ok, no) => {
    const ws = new WebSocket(`wss://${HOST}/v1/text-to-dialogue/stream-input?model_id=eleven_v4_turbo&output_format=mp3_44100_128&language_code=he`);
    const out: Uint8Array[] = [];
    const end = (err?: string) => {
      clearTimeout(timer);
      try { ws.close(); } catch { /* closed */ }
      err || !out.length ? no(new Error(err || "no audio")) : ok(out);
    };
    const timer = setTimeout(() => end("timeout"), 9000);
    ws.onopen = () => {
      ws.send(JSON.stringify({ voices: [voice], xi_api_key: key }));
      ws.send(JSON.stringify({ inputs: [{ text: text + " ", voice_id: voice, new_turn: false }] }));
      ws.send(JSON.stringify({ close_socket: true }));
    };
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data));
        if (m.error) return end(JSON.stringify(m));
        if (m.audio) out.push(Uint8Array.from(atob(m.audio), (c) => c.charCodeAt(0)));
        if (m.is_final) end();
      } catch (x) { end(String(x)); }
    };
    ws.onerror = () => end("socket");
    ws.onclose = (e) => end(out.length ? undefined : e.reason || "closed");
  });
}

export async function tts(text: unknown, voice: unknown): Promise<{ audio: BodyInit } | { error: string }> {
  const key = Deno.env.get("ELEVENLABS_API_KEY") ?? "", v = String(voice ?? "");
  const t = String(text ?? "").replace(/[\[\]{}<>]/g, " ").trim().slice(0, 1000);
  if (!key) return { error: "no_key" };
  if (!t || !/^[A-Za-z0-9]{10,40}$/.test(v)) return { error: "voice" };
  try { return { audio: new Blob(await turbo(key, v, t) as BlobPart[]) }; }
  catch (e) {
    const msg = String((e as Error).message), w = why(msg);
    console.log("tts turbo:", w, msg.slice(0, 200));
    if (w !== "failed" && w !== "voice") return { error: w };
  }
  const r = await fetch(`https://${HOST}/v1/text-to-speech/${v}?output_format=mp3_44100_128`, {
    method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text: t, model_id: "eleven_v4", language_code: "he" }), signal: AbortSignal.timeout(15000),
  });
  if (r.ok) return { audio: await r.arrayBuffer() };
  const msg = await r.text();
  console.log("tts v4:", r.status, msg.slice(0, 200));
  return { error: r.status === 401 && why(msg) === "failed" ? "bad_key" : why(msg) };
}
