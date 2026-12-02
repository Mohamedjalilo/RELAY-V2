/**
 * Speech-to-text proxy (Vercel Function). Gemini only converts audio to text. It makes no clinical decision:
 * the transcript goes back to the browser, where fixed rules fill the form and the paramedic checks every field.
 * The Gemini key lives in the GEMINI_API_KEY environment variable on the server and never reaches the browser.
 * Audio is not stored or logged by this code. Google's own handling of API data is governed by its terms.
 */
const MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
const MAX_B64_CHARS = 1_600_000; // about 1.2 MB of audio, roughly 60 s of compressed speech
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;
const hits = new Map<string, number[]>(); // best-effort limiter: resets when the instance restarts

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export function GET() {
  return json({ ok: true, service: "relay-transcribe", configured: Boolean(process.env.GEMINI_API_KEY) });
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
  for (const model of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: mime, data: audio } }, { text: prompt }] }],
          generationConfig: { temperature: 0 },
        }),
      });
      if (!r.ok) { lastError = `Upstream ${r.status}`; continue; }
      const data: any = await r.json();
      const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("").trim();
      return json({ ok: true, transcript: text, model });
    } catch { lastError = "Upstream unreachable."; }
  }
  return json({ ok: false, error: lastError }, 502);
}
