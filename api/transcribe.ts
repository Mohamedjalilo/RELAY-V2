/**
 * Speech-to-text proxy (Vercel Function). Gemini only converts audio to text. It makes no clinical decision:
 * the transcript goes back to the browser, where fixed rules fill the form and the paramedic checks every field.
 * The Gemini key lives in the GEMINI_API_KEY environment variable on the server and never reaches the browser.
 * Audio is not stored or logged by this code. Google's own handling of API data is governed by its terms.
 */
// Preferred models first. Google retires model names over time, so if all of these fail with 404 the proxy asks the API
// which models this key can use and picks a "flash" model that supports generateContent.
const MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"]; // Lite first: far larger free daily quota (about 500 vs 20 requests on this key) // aliases Google keeps pointing at a current model
let discovered: string | null = null; // last model that worked
let discoveredList: string[] | null = null;

/** Flash models this key can call, stable versions before preview/experimental ones (preview models often have no free quota). */
async function discoverModels(key: string): Promise<string[]> {
  if (discoveredList) return discoveredList;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
    if (!r.ok) return [];
    const j: any = await r.json();
    const names: string[] = (j.models ?? [])
      .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent") && /flash/i.test(m.name) && !/image|tts|live|embedding|thinking|audio-dialog/i.test(m.name))
      .map((m: any) => String(m.name).replace(/^models\//, ""));
    const rank = (n: string) => (/preview|exp/i.test(n) ? 1 : 0);
    names.sort((x, y) => rank(x) - rank(y) || y.localeCompare(x));
    discoveredList = names.slice(0, 10);
    return discoveredList;
  } catch { return []; }
}

const MAX_B64_CHARS = 1_600_000; // about 1.2 MB of audio, roughly 60 s of compressed speech
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;
const hits = new Map<string, number[]>(); // best-effort limiter: resets when the instance restarts

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function GET(request?: Request) {
  const key = process.env.GEMINI_API_KEY;
  const base = { ok: true, service: "relay-transcribe", configured: Boolean(key) };
  // ?models=1 lists the flash model names this key can use (names only), for troubleshooting.
  if (key && request && new URL(request.url).searchParams.get("models") === "1") return json({ ...base, models: await discoverModels(key), lastWorking: discovered });
  return json(base);
}

export async function POST(request: Request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return json({ ok: false, error: "Transcription is not configured on this server." }, 503);

  const ip = (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) return json({ ok: false, error: "Too many requests. Wait a minute." }, 429);
  hits.set(ip, [...recent, now]);

  let body: { audio_b64?: string; mime_type?: string; lang?: string };
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
  const audio = body.audio_b64 ?? "";
  const mime = body.mime_type ?? "audio/webm";
  const lang = body.lang === "ar" ? "ar" : "en";
  if (!audio || audio.length > MAX_B64_CHARS) return json({ ok: false, error: "Audio missing or too long (about 60 seconds maximum)." }, 413);
  if (!/^audio\/(webm|ogg|mp4|mpeg|wav|x-wav|aac|flac)/.test(mime)) return json({ ok: false, error: "Unsupported audio type." }, 415);

  const prompt =
    "Transcribe this ambulance paramedic radio handover exactly as spoken. " +
    (lang === "ar" ? "The speaker uses Egyptian Arabic, possibly with English medical terms. " : "The speaker uses English. ") +
    "Write all numbers as digits (for example blood pressure 90 over 60 becomes 90 over 60). " +
    "Keep medical terms, drug names and abbreviations such as BP, SpO2, GCS, ETA. " +
    "Do not add, summarise, correct or explain anything. If the audio is silent or unintelligible, output an empty string. " +
    "Output only the transcript.";

  let lastError = "Transcription failed.";
  const tried = new Set<string>();
  const queue = [...(discovered ? [discovered] : []), ...MODELS];
  let expanded = false;
  while (queue.length || !expanded) {
    if (!queue.length) { expanded = true; queue.push(...(await discoverModels(key))); continue; }
    const model = queue.shift()!;
    if (tried.has(model)) continue;
    tried.add(model);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: mime, data: audio } }, { text: prompt }] }],
          generationConfig: { temperature: 0 },
        }),
      });
      if (!r.ok) {
        let detail = "";
        try { detail = ((await r.json()) as any)?.error?.message ?? ""; } catch { /* ignore */ }
        lastError = `Gemini ${r.status} on ${model}${detail ? ": " + detail.slice(0, 160) : ""}`;
        continue;
      }
      discovered = model;
      const data: any = await r.json();
      const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("").trim();
      return json({ ok: true, transcript: text, model });
    } catch { lastError = "Upstream unreachable."; }
  }
  return json({ ok: false, error: lastError }, 502);
}
