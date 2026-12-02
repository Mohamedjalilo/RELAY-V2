/**
 * Parser for the handover test set (data/handover_test.txt), written by a clinician in plain text:
 *
 *   ### 1
 *   Transcript: Male, 67 years old, BP 82 over 50 ...
 *   Age: 67
 *   Sex: M
 *   BP: 82/50
 *   HR: 128
 *   RR: -            <- "-" or a missing line means "not said in the transcript"
 *   SpO2: 91
 *   Temp: 39.2
 *   AVPU: V
 *   GCS: 13
 *   ETA: 7
 *   Allergies: penicillin
 *   Medications: metformin
 */
export const FIELDS = ["ageYears", "sex", "sbp", "dbp", "hr", "rr", "spo2", "tempC", "avpu", "gcs", "etaMinutes", "allergies", "medications"] as const;
export type Field = (typeof FIELDS)[number];
export interface HandoverCase { id: string; transcript: string; expected: Partial<Record<Field, string | number>> }

const KEY: Record<string, Field | "bp"> = {
  age: "ageYears", sex: "sex", bp: "bp", hr: "hr", rr: "rr", spo2: "spo2", temp: "tempC", avpu: "avpu", gcs: "gcs", eta: "etaMinutes",
  allergies: "allergies", medications: "medications",
};
const NUMERIC = new Set<Field>(["ageYears", "sbp", "dbp", "hr", "rr", "spo2", "tempC", "gcs", "etaMinutes"]);

export function parseHandoverSet(text: string): HandoverCase[] {
  const out: HandoverCase[] = [];
  for (const block of text.split(/^###\s*/m).slice(1)) {
    const lines = block.split(/\r?\n/);
    const c: HandoverCase = { id: lines[0].trim(), transcript: "", expected: {} };
    for (const line of lines.slice(1)) {
      const m = line.match(/^\s*([A-Za-z0-9]+)\s*:\s*(.*)$/);
      if (!m) continue;
      const k = m[1].toLowerCase();
      const v = m[2].trim();
      if (k === "transcript") { c.transcript = v; continue; }
      const f = KEY[k];
      if (!f || v === "" || v === "-") continue;
      if (f === "bp") {
        const b = v.match(/(\d+)\s*\/\s*(\d+)/);
        if (b) { c.expected.sbp = Number(b[1]); c.expected.dbp = Number(b[2]); }
        continue;
      }
      c.expected[f] = NUMERIC.has(f) ? Number(v) : f === "sex" || f === "avpu" ? v.toUpperCase().slice(0, 1) : v;
    }
    if (c.transcript) out.push(c);
  }
  return out;
}

/** Text fields count as correct when every word of the expected value appears in the extracted value (case-insensitive). */
// Scoring rules fixed before any result was seen: "none" matches any way of saying none; Arabic letter variants are unified.
const NONE = /\b(none|nil|nkda|no known|no allerg|no regular|not on any)\b|لا\s*يوجد|مفيش|ولا\s*حاجة|لا\s*توجد/i;
const arNorm = (s: string) => s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
export function sameValue(f: Field, expected: string | number, got: unknown): boolean {
  if (got === undefined || got === null || got === "") return false;
  if (NUMERIC.has(f)) return Math.abs(Number(got) - Number(expected)) < 0.05;
  if (f === "sex" || f === "avpu") return String(got).toUpperCase() === String(expected).toUpperCase();
  if (String(expected).toLowerCase() === "none") return NONE.test(String(got));
  const g = arNorm(String(got));
  return arNorm(String(expected)).split(/[\s,،]+/).filter(Boolean).every((w) => g.includes(w));
}
