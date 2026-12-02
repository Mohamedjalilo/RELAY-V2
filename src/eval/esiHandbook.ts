/**
 * Adapter for the ESI v4 Implementation Handbook (AHRQ 2012) practice (ch. 9) and competency (ch. 10) cases.
 * The handbook text is NOT redistributed in this repository. To reproduce: download the free PDF from AHRQ/govinfo and run
 *   tsx src/eval/evaluate_esi.ts --pdf path/to/handbook.pdf
 * which extracts the chapters with `pdftotext` (poppler) column by column.
 *
 * Adapter choices (fixed before chapter 10 was opened):
 * - Vitals are read from the narrative with the frozen extractor plus handbook abbreviations ("T 98.6˚F", "BP 86/40").
 * - "Vital signs (are) within normal limits / normal range / normal for age" is converted to typical normal adult values
 *   (HR 80, RR 16, SpO2 98, SBP 120, DBP 80), because the case states them as normal.
 * - The whole narrative is passed as the paramedic's free-text note (complaint + findings).
 * - Consciousness: "alert" etc. are read by the extractor. When none is stated, consciousness is not required (as in MIMIC).
 * - Patients under 18 are OUT_OF_SCOPE and reported separately, not counted as hits or misses.
 */
import { execFileSync } from "node:child_process";
import { extractFromTranscript } from "../engine/extract";
import type { Vitals } from "../engine/types";

export interface EsiCase { id: string; text: string; esi: number }
export interface AdaptedCase extends EsiCase { ageYears?: number; vitals: Vitals; note: string; normalVitalsAssumed: boolean }

export function pdfColumns(pdf: string, first: number, last: number): string {
  const out: string[] = [];
  for (let p = first; p <= last; p++)
    for (const x of [0, 306])
      out.push(execFileSync("pdftotext", ["-f", String(p), "-l", String(p), "-x", String(x), "-y", "0", "-W", "306", "-H", "792", pdf, "-"], { encoding: "utf8" }));
  return out.join("\n");
}

/** Finds the page range of a chapter by its running header. */
export function chapterPages(pdf: string, header: RegExp): [number, number] {
  const n = Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [pdf], { encoding: "utf8" }))![1]);
  const hits: number[] = [];
  for (let p = 1; p <= n; p++) if (header.test(execFileSync("pdftotext", ["-f", String(p), "-l", String(p), pdf, "-"], { encoding: "utf8" }))) hits.push(p);
  if (!hits.length) throw new Error(`Chapter not found: ${header}`);
  return [hits[0], hits[hits.length - 1]];
}

/** Splits numbered case text and numbered "N. ESI level K" answers. Several answer sets (ch. 10 Set A / Set B) are handled in order. */
export function parseCases(colText: string, answersHeading: RegExp, setPrefix = ""): EsiCase[] {
  const parts = colText.split(answersHeading);
  const casesText = parts[0];
  const answersText = parts.slice(1).join("\n");
  const answers = new Map<string, number>();
  for (const m of answersText.matchAll(/(?:^|\n)\s*(\d{1,3})\.\s*ESI level ([1-5])/g)) if (!answers.has(m[1])) answers.set(m[1], Number(m[2]));
  const cases: EsiCase[] = [];
  const re = /(?:^|\n)\s*(\d{1,3})\.?\s*(?=\n|\s[“"A-Z0-9])/g;
  const marks = [...casesText.matchAll(re)].map((m) => ({ id: m[1], start: m.index! + m[0].length, at: m.index! }));
  // keep marks in strictly increasing numeric order to skip page numbers and stray digits
  const ordered: typeof marks = [];
  for (const m of marks) if (Number(m.id) === (ordered.length ? Number(ordered[ordered.length - 1].id) + 1 : 1)) ordered.push(m);
  ordered.forEach((m, i) => {
    const end = i + 1 < ordered.length ? ordered[i + 1].at : casesText.length;
    const text = casesText.slice(m.start, end).replace(/Chapter \d+\.[^\n]*/g, " ").replace(/\n\s*\d{2,3}\s*\n/g, " ").replace(/\s+/g, " ").trim();
    const esi = answers.get(m.id);
    if (text && esi) cases.push({ id: setPrefix + m.id, text, esi });
  });
  return cases;
}

const NORMAL_VITALS = /vital signs?\s*(?:are\s*)?(?:all\s*)?(?:within normal (?:limits|range)|normal for (?:his|her) age|are normal|WNL)/i;

export function adapt(c: EsiCase): AdaptedCase {
  // handbook abbreviations the radio-speech extractor does not target
  let t = c.text.replace(/\bT\.?\s*(\d{2,3}(?:\.\d)?)\s*˚?\s*F\b/g, "temperature $1").replace(/(\d)\s*˚\s*F/g, "$1");
  t = t.replace(/SpO2\s*(?:on room air|on a non-rebreather|RA)?\s*(?:is|of|was|:|,)?\s*(\d{2,3})/gi, " SpO2 $1 ");
  t = t.replace(/(\d{2,3})\/palp/gi, "$1 over 40"); // palpated SBP only: DBP unknown; placeholder keeps SBP (DBP marked low on purpose)
  const x = extractFromTranscript(t);
  const vitals: Vitals = { hr: x.hr, rr: x.rr, spo2: x.spo2, sbp: x.sbp, dbp: x.dbp, tempC: x.tempC, gcs: x.gcs, avpu: x.avpu };
  let normalVitalsAssumed = false;
  if (NORMAL_VITALS.test(c.text)) {
    normalVitalsAssumed = true;
    vitals.hr ??= 80; vitals.rr ??= 16; vitals.spo2 ??= 98; vitals.sbp ??= 120; vitals.dbp ??= 80;
  }
  const age = /(\d{1,3})\s*[- ]?\s*(?:year|yr)/i.exec(c.text);
  const infant = /\b(\d+)[- ](?:week|day|month)[- ]old/i.test(c.text) || /\bbaby\b|\binfant\b|newborn/i.test(c.text);
  const ageYears = infant ? 0 : age ? Number(age[1]) : undefined;
  return { ...c, ageYears, vitals, note: c.text, normalVitalsAssumed };
}
