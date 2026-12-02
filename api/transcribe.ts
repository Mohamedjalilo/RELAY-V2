/**
 * Speech and form-fill proxy (Vercel Function). The Gemini key lives in the GEMINI_API_KEY environment variable on the
 * server and never reaches the browser. Audio and text are not stored or logged by this code; Google's handling of API
 * data is governed by its terms.
 *
 * Gemini does two jobs only: (1) write down what the paramedic said, (2) PROPOSE form fields, each with a quote copied
 * from the transcript. It makes no clinical decision. The browser checks every proposal (quote must be in the
 * transcript, number must be in the quote, value must be plausible) and the fixed rules decide the triage level.
 *
 * Tasks:
 *   audio  (default) {audio_b64, mime_type, lang}  -> {transcript, fields}   one call per recording, saves quota
 *   text             {transcript, lang}            -> {fields}               typed or pasted handover
 *   verify           {transcript, lang}            -> {fields}               "Double check": an independent second read,
 *                                                                            stronger model first, different prompt
 */
const MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"]; // Lite first: far larger free daily quota on this key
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

export const PROMPT_VERSION = "fill-1.0";
const FIELDS = [
  "age_years", "sex", "hr", "rr", "spo2", "sbp", "dbp", "temp_c", "gcs", "avpu", "eta_minutes",
  "complaint", "findings", "treatment", "allergies", "medications", "background",
];
const FIELD_GUIDE =
  "Fields: age_years; sex (M or F, only if a sex word is spoken: man, woman, male, female, راجل, ست...); hr (heart rate / pulse); rr (respiratory rate); " +
  "spo2 (oxygen saturation %); sbp and dbp (blood pressure, for example 90 over 60 gives sbp 90 and dbp 60); temp_c (temperature in Celsius; " +
  "if it was said in Fahrenheit convert to Celsius with one decimal and quote the Fahrenheit words); gcs (3-15); avpu (A alert, V responds to voice, " +
  "P responds to pain, U unresponsive); eta_minutes (minutes until arrival); complaint (chief complaint and mechanism, short, in the speaker's language); " +
  "findings (examination findings and injuries); treatment (treatment given by the crew); allergies (write 'none known' only if the speaker says no known allergies); " +
  "medications (regular medications); background (past medical history).";
const FILL_RULES =
  "Rules: Fill a field ONLY if the speaker clearly stated it. Never guess, infer, calculate or use medical knowledge to add anything. " +
  "Do not infer sex from a name or from pregnancy. Leave out any field that was not stated. " +
  "For every field give quote: the shortest span copied EXACTLY, character for character, from the transcript, that contains the value. " +
  "Numbers in value must be digits. If two different values were said for one field, use the last one. Never include personal names, phone numbers or ID numbers.";

const SCHEMA_FIELDS = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: { field: { type: "STRING", enum: FIELDS }, value: { type: "STRING" }, quote: { type: "STRING" } },
    required: ["field", "value", "quote"],
  },
};
const SCHEMA_AUDIO = { type: "OBJECT", properties: { transcript: { type: "STRING" }, fields: SCHEMA_FIELDS }, required: ["transcript", "fields"] };
const SCHEMA_TEXT = { type: "OBJECT", properties: { fields: SCHEMA_FIELDS }, required: ["fields"] };

function langLine(lang: string) {
  return lang === "ar" ? "The speaker uses Egyptian Arabic, possibly with English medical terms. " : "The speaker uses English. ";
}
export function buildPrompt(task: "audio" | "text" | "verify", lang: string): string {
  if (task === "audio")
    return (
      "You receive an ambulance paramedic's spoken handover to the emergency department. " + langLine(lang) +
      "Step 1, transcript: write down exactly what was said, in the language spoken. Write all numbers as digits. Keep medical terms, drug names " +
      "and abbreviations such as BP, SpO2, GCS, ETA. Do not add, summarise, correct or explain anything. If the audio is silent or unintelligible, " +
      "transcript is an empty string and fields is empty. Step 2, fields: fill the handover form from your transcript. " + FIELD_GUIDE + " " + FILL_RULES
    );
  if (task === "text")
    return "Below is an ambulance paramedic's handover to the emergency department. " + langLine(lang) + "Fill the handover form from it. " + FIELD_GUIDE + " " + FILL_RULES;
  return (
    "You are the second, independent checker of an ambulance handover form. " + langLine(lang) +
    "Read the transcript below slowly, word by word, and fill the form again from scratch. Pay special attention to numbers, to which number " +
    "belongs to which vital sign, to corrections the speaker made, and to negations (for example 'no chest pain' is not a complaint of chest pain). " +
    FIELD_GUIDE + " " + FILL_RULES
  );
}

const MAX_B64_CHARS = 1_600_000; // about 1.2 MB of audio, roughly 60 s of compressed speech
const MAX_TEXT = 6000;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;
const hits = new Map<string, number[]>(); // best-effort limiter: resets when the instance restarts

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function GET(request?: Request) {
  const key = process.env.GEMINI_API_KEY;
  const base = { ok: true, service: "relay-transcribe", configured: Boolean(key), promptVersion: PROMPT_VERSION };
  if (key && request && new URL(request.url).searchParams.get("models") === "1") return json({ ...base, models: await discoverModels(key), lastWorking: discovered });
  return json(base);
}

export async function POST(request: Request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return json({ ok: false, error: "AI is not configured on this server." }, 503);

  const ip = (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) return json({ ok: false, error: "Too many requests. Wait a minute." }, 429);
  hits.set(ip, [...recent, now]);

  let body: { task?: string; audio_b64?: string; mime_type?: string; lang?: string; transcript?: string };
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON." }, 400); }
  const task = body.task === "text" || body.task === "verify" ? body.task : "audio";
  const lang = body.lang === "ar" ? "ar" : "en";

  let parts: unknown[];
  if (task === "audio") {
    const audio = body.audio_b64 ?? "";
    const mime = body.mime_type ?? "audio/webm";
    if (!audio || audio.length > MAX_B64_CHARS) return json({ ok: false, error: "Audio missing or too long (about 60 seconds maximum)." }, 413);
    if (!/^audio\/(webm|ogg|mp4|mpeg|wav|x-wav|aac|flac)/.test(mime)) return json({ ok: false, error: "Unsupported audio type." }, 415);
    parts = [{ inline_data: { mime_type: mime, data: audio } }, { text: buildPrompt("audio", lang) }];
  } else {
    const text = String(body.transcript ?? "").trim();
    if (!text || text.length > MAX_TEXT) return json({ ok: false, error: "Transcript missing or too long." }, 413);
    parts = [{ text: buildPrompt(task, lang) + "\n\nTRANSCRIPT:\n" + text }];
  }

  let lastError = "AI request failed.";
  const tried = new Set<string>();
  const order = task === "verify" ? [...MODELS].reverse() : MODELS; // second reader: stronger model first, falls back on quota errors
  const queue = [...(discovered && task !== "verify" ? [discovered] : []), ...order];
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
          contents: [{ parts }],
          generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: task === "audio" ? SCHEMA_AUDIO : SCHEMA_TEXT },
        }),
      });
      if (!r.ok) {
        let detail = "";
        try { detail = ((await r.json()) as any)?.error?.message ?? ""; } catch { /* ignore */ }
        lastError = `Gemini ${r.status} on ${model}${detail ? ": " + detail.slice(0, 160) : ""}`;
        continue;
      }
      if (task !== "verify") discovered = model;
      const data: any = await r.json();
      const raw = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("").trim();
      let out: any;
      try { out = JSON.parse(raw); } catch { lastError = `Unreadable answer from ${model}.`; continue; }
      const fields = Array.isArray(out?.fields) ? out.fields.filter((f: any) => f && typeof f.field === "string").map((f: any) => ({ field: f.field, value: String(f.value ?? ""), quote: String(f.quote ?? "") })) : [];
      return json({ ok: true, task, model, promptVersion: PROMPT_VERSION, ...(task === "audio" ? { transcript: String(out?.transcript ?? "").trim() } : {}), fields });
    } catch { lastError = "Upstream unreachable."; }
  }
  return json({ ok: false, error: lastError }, 502);
}
