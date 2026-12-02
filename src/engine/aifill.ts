import { normalizeDigits } from "./redact";
import { wordsToDigits } from "./numberwords";
import { cleanVitals } from "./rules";
import type { Avpu } from "./types";
import type { Extracted } from "./extract";

/**
 * Checks what the language model proposes before any of it reaches the form.
 * The model only PROPOSES field values. Each proposal must come with a quote copied from the transcript.
 * A proposal is accepted only if (1) the quote really is in the transcript, (2) for numbers, the number is in the quote,
 * and (3) vital signs are in a plausible range. Everything else is rejected and listed for the paramedic.
 * Triage is never done here: the fixed rules in rules.ts decide the level from the accepted values.
 */
export const AI_FIELDS = [
  "age_years", "sex", "hr", "rr", "spo2", "sbp", "dbp", "temp_c", "gcs", "avpu", "eta_minutes",
  "complaint", "findings", "treatment", "allergies", "medications", "background",
] as const;
export type AiField = (typeof AI_FIELDS)[number];
export interface AiItem { field: string; value: string; quote: string }

/** Form keys used by the UI (HandoffForm top level or HandoffForm.vitals). */
export type FormKey =
  | "ageYears" | "sex" | "etaMinutes" | "complaint" | "findings" | "treatment" | "allergies" | "medications" | "background"
  | "hr" | "rr" | "spo2" | "sbp" | "dbp" | "tempC" | "gcs" | "avpu";
export const AI_TO_FORM: Record<AiField, FormKey> = {
  age_years: "ageYears", sex: "sex", hr: "hr", rr: "rr", spo2: "spo2", sbp: "sbp", dbp: "dbp", temp_c: "tempC", gcs: "gcs",
  avpu: "avpu", eta_minutes: "etaMinutes", complaint: "complaint", findings: "findings", treatment: "treatment",
  allergies: "allergies", medications: "medications", background: "background",
};
export const VITAL_KEYS = ["hr", "rr", "spo2", "sbp", "dbp", "tempC", "gcs", "avpu"] as const;
export const FIELD_LABEL: Record<FormKey, string> = {
  ageYears: "Age", sex: "Sex", etaMinutes: "ETA", complaint: "Complaint", findings: "Findings", treatment: "Treatment",
  allergies: "Allergies", medications: "Medications", background: "Background", hr: "HR", rr: "RR", spo2: "SpO2",
  sbp: "SBP", dbp: "DBP", tempC: "Temp", gcs: "GCS", avpu: "AVPU",
};
const NUMERIC = new Set<FormKey>(["ageYears", "etaMinutes", "hr", "rr", "spo2", "sbp", "dbp", "tempC", "gcs"]);

export type FieldValues = Partial<{ [K in FormKey]: K extends "sex" ? "M" | "F" : K extends "avpu" ? Avpu : K extends "complaint" | "findings" | "treatment" | "allergies" | "medications" | "background" ? string : number }>;
export interface Accepted { key: FormKey; value: string | number; quote: string }
export interface Rejected { field: string; value: string; quote: string; reason: string }

/** Lower case, Arabic-Indic digits to ASCII, number words to digits, Arabic letter variants unified, spaces collapsed. */
export function norm(s: string): string {
  return wordsToDigits(normalizeDigits(s ?? "").replace(/٫/g, "."))
    .toLowerCase()
    .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[ً-ْـ]/g, "") // harakat and tatweel
    .replace(/[^\p{L}\p{N}.\/]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function numbersIn(s: string): number[] {
  return (norm(s).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

export function validateAiItems(transcript: string, items: AiItem[]): { values: FieldValues; accepted: Accepted[]; rejected: Rejected[] } {
  const t = norm(transcript);
  const values: FieldValues = {};
  const accepted: Accepted[] = [];
  const rejected: Rejected[] = [];
  const reject = (it: AiItem, reason: string) => rejected.push({ field: it.field, value: String(it.value ?? ""), quote: String(it.quote ?? ""), reason });

  for (const it of items ?? []) {
    if (!it || !(AI_FIELDS as readonly string[]).includes(it.field)) { if (it) reject(it, "unknown field"); continue; }
    const key = AI_TO_FORM[it.field as AiField];
    const raw = String(it.value ?? "").trim();
    const q = norm(String(it.quote ?? ""));
    if (!raw || /^(null|none|n\/a|unknown|not stated)$/i.test(raw)) continue; // nothing proposed
    if (key in values) { reject(it, "field proposed twice"); continue; }
    if (!q || !t.includes(q)) { reject(it, "quote not found in transcript"); continue; }

    let value: string | number;
    if (NUMERIC.has(key)) {
      const n = Number(normalizeDigits(raw).replace(/[^\d.]/g, ""));
      if (!Number.isFinite(n) || raw.replace(/[^\d]/g, "") === "") { reject(it, "not a number"); continue; }
      const inQuote = numbersIn(String(it.quote));
      // Temperature may be converted from Fahrenheit by the model: then the quote must hold the Fahrenheit number.
      const ok = inQuote.includes(n) || (key === "tempC" && inQuote.some((f) => f >= 80 && f <= 115 && Math.abs(((f - 32) * 5) / 9 - n) < 0.15));
      if (!ok) { reject(it, "number not in the quote"); continue; }
      value = n;
    } else if (key === "sex") {
      const s = raw.toUpperCase()[0];
      if (s !== "M" && s !== "F") { reject(it, "sex must be M or F"); continue; }
      value = s;
    } else if (key === "avpu") {
      const a = raw.toUpperCase()[0];
      if (!"AVPU".includes(a)) { reject(it, "AVPU must be A, V, P or U"); continue; }
      value = a;
    } else {
      value = raw.slice(0, 300);
    }
    (values as any)[key] = value;
    accepted.push({ key, value, quote: String(it.quote) });
  }

  if (values.sbp !== undefined && values.dbp !== undefined && values.sbp <= values.dbp) {
    for (const k of ["sbp", "dbp"] as const) {
      const a = accepted.find((x) => x.key === k)!;
      rejected.push({ field: k, value: String(values[k]), quote: a.quote, reason: "systolic not above diastolic" });
      delete values[k];
      accepted.splice(accepted.indexOf(a), 1);
    }
  }
  // Plausibility: the same ranges the rules use. Implausible vitals are not filled.
  const vit: any = {};
  for (const k of ["hr", "rr", "spo2", "sbp", "dbp", "tempC", "gcs"] as const) if (values[k] !== undefined) vit[k] = values[k];
  const { clean } = cleanVitals(vit);
  for (const k of Object.keys(vit) as ("hr" | "rr" | "spo2" | "sbp" | "dbp" | "tempC" | "gcs")[]) {
    if ((clean as any)[k] === undefined) {
      const a = accepted.find((x) => x.key === k)!;
      rejected.push({ field: k, value: String(values[k]), quote: a.quote, reason: "implausible value" });
      delete values[k];
      accepted.splice(accepted.indexOf(a), 1);
    }
  }
  if (values.ageYears !== undefined && (values.ageYears < 0 || values.ageYears > 120)) {
    const a = accepted.find((x) => x.key === "ageYears")!;
    rejected.push({ field: "age_years", value: String(values.ageYears), quote: a.quote, reason: "implausible age" });
    delete values.ageYears; accepted.splice(accepted.indexOf(a), 1);
  }
  if (values.etaMinutes !== undefined && (values.etaMinutes < 0 || values.etaMinutes > 180)) {
    const a = accepted.find((x) => x.key === "etaMinutes")!;
    rejected.push({ field: "eta_minutes", value: String(values.etaMinutes), quote: a.quote, reason: "implausible ETA" });
    delete values.etaMinutes; accepted.splice(accepted.indexOf(a), 1);
  }
  return { values, accepted, rejected };
}

/** The rule-based extractor's result in the same shape, used when the model is unavailable and as a second opinion. */
export function rulesToValues(x: Extracted): { values: FieldValues; accepted: Accepted[] } {
  const values: FieldValues = {};
  const accepted: Accepted[] = [];
  const snip = (k: string) => x.hits.find((h) => h.key === k)?.snippet ?? "";
  const put = (key: FormKey, v: any, hitKey: string) => { if (v === undefined || v === "") return; (values as any)[key] = v; accepted.push({ key, value: v, quote: snip(hitKey) }); };
  put("ageYears", x.ageYears, "age"); put("sex", x.sex, "sex"); put("etaMinutes", x.etaMinutes, "eta");
  put("hr", x.hr, "hr"); put("rr", x.rr, "rr"); put("spo2", x.spo2, "spo2"); put("sbp", x.sbp, "bp"); put("dbp", x.dbp, "bp");
  put("tempC", x.tempC, "tempC"); put("gcs", x.gcs, "gcs"); put("avpu", x.avpu, "avpu");
  put("allergies", x.allergies, "allergies"); put("medications", x.medications, "medications");
  if (x.complaint) { values.complaint = x.complaint; accepted.push({ key: "complaint", value: x.complaint, quote: "" }); }
  return { values, accepted };
}

/** Double check: compare what is in the form now with an independent re-read. */
export interface CheckRow { key: FormKey; form: string; reread: string; status: "match" | "differs" | "only_form" | "only_reread"; quote?: string }
export function compareValues(form: Partial<Record<FormKey, unknown>>, reread: FieldValues, quotes: Partial<Record<FormKey, string>> = {}, keys: FormKey[] = Object.keys(FIELD_LABEL) as FormKey[]): CheckRow[] {
  const s = (v: unknown) => (v === undefined || v === null || (typeof v === "number" && Number.isNaN(v)) || v === "U" ? "" : String(v).trim());
  const rows: CheckRow[] = [];
  for (const key of keys) {
    const a = s(form[key]);
    const b = s((reread as any)[key]);
    if (!a && !b) continue;
    const textField = !NUMERIC.has(key) && key !== "sex" && key !== "avpu";
    let status: CheckRow["status"];
    if (a && b) status = (textField ? similar(a, b) : norm(a) === norm(b)) ? "match" : "differs";
    else status = a ? "only_form" : "only_reread";
    rows.push({ key, form: a, reread: b, status, quote: quotes[key] });
  }
  return rows;
}
/** Free-text fields are worded differently by different readers: treat as matching if most words are shared. */
function similar(a: string, b: string): boolean {
  const wa = new Set(norm(a).split(" ").filter((w) => w.length > 2));
  const wb = new Set(norm(b).split(" ").filter((w) => w.length > 2));
  if (!wa.size || !wb.size) return norm(a) === norm(b);
  let shared = 0;
  wa.forEach((w) => wb.has(w) && shared++);
  return shared / Math.min(wa.size, wb.size) >= 0.5;
}

/** SHA-256 of the exact transcript text (UTF-8), hex. Returns "" where Web Crypto is unavailable. */
export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return "";
  const buf = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
