import { normalizeDigits } from "./redact";
import { wordsToDigits } from "./numberwords";
import type { Avpu } from "./types";

/**
 * Rule-based extraction of structured fields from a spoken or typed handover (English and Egyptian Arabic).
 * Deterministic: same transcript in, same fields out. It is NOT a language model. It only fills a field when the
 * transcript states it, never guesses, and every filled field is shown to the paramedic for confirmation.
 */
export interface Extracted {
  ageYears?: number;
  sex?: "M" | "F";
  hr?: number; rr?: number; spo2?: number; sbp?: number; dbp?: number; tempC?: number; gcs?: number;
  avpu?: Avpu;
  etaMinutes?: number;
  allergies?: string;
  medications?: string;
  complaint: string; // transcript with the matched vital-sign phrases removed
  hits: { key: string; label: string; value: string; snippet: string }[];
}

const FILL = String.raw`[\s:=]*(?:is|of|at|about|around|حوالي|نحو|تقريبا|تقريباً)?[\s:=]*`;
const NUM = String.raw`(\d{1,3}(?:\.\d)?)`;

export function extractFromTranscript(raw: string): Extracted {
  let text = wordsToDigits(normalizeDigits(raw ?? "").replace(/٫/g, "."));
  const out: Extracted = { complaint: "", hits: [] };
  const spans: [number, number][] = [];
  const hit = (key: string, label: string, value: string, m: RegExpExecArray) => {
    out.hits.push({ key, label, value, snippet: m[0].trim() });
    spans.push([m.index, m.index + m[0].length]);
  };
  const first = (re: RegExp) => { re.lastIndex = 0; return re.exec(text); };

  // blood pressure "90 over 60", "90/60", "90 على 60"
  let m = first(/(?:blood\s*pressure|\bbp\b|pressure|(?:ال)?ضغط(?:ه|ها)?)?[\s:=]*(\d{2,3})\s*(?:over|\/|على|علي)\s*(\d{2,3})/i);
  if (m && Number(m[1]) > Number(m[2]) && Number(m[1]) >= 40 && Number(m[1]) <= 300 && Number(m[2]) >= 15 && Number(m[2]) <= 200) { out.sbp = Number(m[1]); out.dbp = Number(m[2]); hit("bp", "BP", `${m[1]}/${m[2]}`, m); }

  const num = (key: "hr" | "rr" | "spo2" | "gcs", label: string, words: string, lo: number, hi: number) => {
    const re = new RegExp(`(?:${words})${FILL}${NUM}`, "i");
    const r = first(re);
    if (r) { const v = Number(r[1]); if (v >= lo && v <= hi) { out[key] = v; hit(key, label, String(v), r); } }
  };
  num("hr", "HR", String.raw`heart\s*rate|pulse|\bhr\b|نبض(?:ه|ها)?|النبض`, 20, 300);
  num("rr", "RR", String.raw`respiratory\s*rate|resp\s*rate|breathing\s*rate|respirations?|\brr\b|(?<!ضيق\s)(?<!ضيق\s\s)(?:معدل\s*)?(?:ال)?تنفس(?:ه|ها)?`, 4, 80);
  num("spo2", "SpO2", String.raw`spo2|sp\s*o2|o2\s*sat(?:uration)?|oxygen\s*(?:saturation|sat)?|saturation|\bsats?\b|(?:ال)?[أا]كسجين(?:ه|ها)?|(?:ال)?تشبع(?:ه|ها)?`, 50, 100);
  num("gcs", "GCS", String.raw`gcs|glasgow(?:\s*coma\s*(?:scale|score))?|جلاسكو|غلاسكو`, 3, 15);

  // temperature (C or F)
  const tm = first(new RegExp(`(?:temp(?:erature)?|(?:ال)?حرار[ةه](?:ته|تها)?|fever of)${FILL}${NUM}`, "i"));
  if (tm) {
    let t = Number(tm[1]);
    if (t >= 80 && t <= 115) t = Math.round(((t - 32) * 5) / 9 * 10) / 10; // Fahrenheit
    if (t >= 25 && t <= 45) { out.tempC = t; hit("tempC", "Temp", String(t), tm); }
  }

  // age
  const am =
    first(/(?:عنده|عندها|عمره|عمرها|سنه|سنها)?\s*(\d{1,3})\s*(?:-|\s)?\s*(?:years?|yrs?|y\/?o|yo|سن[هة]|عام)(?:\s*old)?/i) ||
    first(/(?:age|aged|عمره|عمرها|سنه|سنها)\s*(?:is|of|:)?\s*(\d{1,3})/i);
  if (am) { const a = Number(am[1]); if (a >= 0 && a <= 120) { out.ageYears = a; hit("age", "Age", String(a), am); } }

  // sex (only when stated)
  const sm = first(/\b(male|man|gentleman|boy)\b|(?<![a-z])(?:راجل|رجل|ولد|ذكر)(?![؀-ۿ])/i);
  const fm = first(/\b(female|woman|lady|girl)\b|(?<![a-z])(?:ست|سيدة|بنت|أنثى|انثى)(?![؀-ۿ])/i);
  if (sm && !fm) { out.sex = "M"; hit("sex", "Sex", "M", sm); }
  else if (fm && !sm) { out.sex = "F"; hit("sex", "Sex", "F", fm); }

  // consciousness (negations first)
  const u = first(/unresponsive|unconscious|no response|not responding|مش بيرد|فاقد(?:ة)?\s*الوعي|غايب(?:ة)?\s*عن\s*الوعي/i);
  const p = first(/responds?\s*(?:only\s*)?to\s*pain|pain\s*only|يستجيب\s*للألم|بيستجيب\s*للألم/i);
  const v = first(/responds?\s*(?:only\s*)?to\s*(?:voice|verbal)|voice\s*only|بيستجيب\s*للصوت|يستجيب\s*للصوت|بيرد\s*على\s*الصوت/i);
  const a = first(/(?<!not\s)(?<!un)\b(?:alert|awake|conscious)\b|(?<!مش\s)(?:واعي|واعية|صاحي|صاحية|فايق|فايقة)/i);
  if (u) { out.avpu = "U"; hit("avpu", "AVPU", "U", u); }
  else if (p) { out.avpu = "P"; hit("avpu", "AVPU", "P", p); }
  else if (v) { out.avpu = "V"; hit("avpu", "AVPU", "V", v); }
  else if (a) { out.avpu = "A"; hit("avpu", "AVPU", "A", a); }

  // ETA
  const em =
    first(/(?:eta|arriving in|arrive in|there in|minutes? out)\D{0,8}(\d{1,2})(?:\s*(?:min|minutes))?/i) ||
    first(/(\d{1,2})\s*(?:min|minutes)\s*(?:away|out)/i) ||
    first(/(?:هنوصل|وصول|هنكون عندكم)\s*(?:بعد|خلال|في)?\s*(\d{1,2})\s*(?:دقيقه|دقيقة|دقائق|د)/i);
  if (em) { const e = Number(em[1]); if (e >= 0 && e <= 120) { out.etaMinutes = e; hit("eta", "ETA", `${e} min`, em); } }

  // allergies and medications, only when explicitly stated
  const al = first(/(?:allergic to|allergy to|allergies:?)\s+([^.,;\n]{2,40})|(?:حساسية من|عنده حساسية من|عندها حساسية من)\s+([^.،؛\n]{2,30})/i);
  if (al) { out.allergies = (al[1] ?? al[2]).trim(); hit("allergies", "Allergies", out.allergies, al); }
  const me = first(/(?:takes|taking|medications?:?|بياخد|بتاخد|بياخدوا|يتناول)\s+([^.;\n،]{2,60})/i);
  if (me) { out.medications = me[1].trim(); hit("medications", "Medications", out.medications, me); }

  // complaint = what is left after removing matched phrases
  let rest = text;
  [...spans].sort((x, y) => y[0] - x[0]).forEach(([s, e]) => { rest = rest.slice(0, s) + " " + rest.slice(e); });
  out.complaint = rest.replace(/\s+/g, " ").replace(/(\s*[,،.;]\s*){2,}/g, ". ").replace(/^[\s,،.;]+|[\s,،.;]+$/g, "").trim();
  return out;
}

export const SAMPLE_TRANSCRIPTS = {
  en: "Male, 67 years old, found drowsy at home with fever and confusion for two days. Blood pressure 82 over 50, pulse 128, respiratory rate 28, oxygen saturation 91 percent, temperature 39.2. Responds to voice only. GCS 13. Allergic to penicillin. Takes metformin and amlodipine. ETA 7 minutes.",
  ar: "راجل عنده 58 سنة، ألم في الصدر بقاله ساعة. الضغط 150 على 95، النبض 96، التنفس 18، الأكسجين 97، الحرارة 36.8. واعي. حساسية من البنسلين. هنوصل بعد 12 دقيقة.",
} as const;
