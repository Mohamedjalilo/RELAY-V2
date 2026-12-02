/**
 * Measures the core claim: how much of what the paramedic SAID arrives correctly on the ED card, and whether anything is invented.
 * Usage: tsx src/eval/evaluate_handover.ts --data data/handover_test.txt --out public/handover_results.json
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { extractFromTranscript } from "../engine/extract";
import { FIELDS, parseHandoverSet, sameValue, type Field } from "./handoverset";
import { wilson } from "./stats";

const args = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const dataPath = arg("data", "data/handover_test.txt");
const outPath = arg("out", "public/handover_results.json");
if (!existsSync(dataPath)) { console.log(`No ${dataPath}; skipping handover evaluation.`); process.exit(0); }

const text = readFileSync(dataPath, "utf8");
const cases = parseHandoverSet(text);
let stated = 0, correct = 0, wrong = 0, missed = 0, invented = 0, notStated = 0;
const perField: Record<string, { stated: number; correct: number; wrong: number; missed: number; invented: number }> = {};
const errors: any[] = [];
for (const f of FIELDS) perField[f] = { stated: 0, correct: 0, wrong: 0, missed: 0, invented: 0 };

for (const c of cases) {
  const x = extractFromTranscript(c.transcript) as any;
  const got: Record<Field, unknown> = {
    ageYears: x.ageYears, sex: x.sex, sbp: x.sbp, dbp: x.dbp, hr: x.hr, rr: x.rr, spo2: x.spo2, tempC: x.tempC, avpu: x.avpu, gcs: x.gcs,
    etaMinutes: x.etaMinutes, allergies: x.allergies, medications: x.medications,
  };
  for (const f of FIELDS) {
    const e = c.expected[f];
    const g = got[f];
    const pf = perField[f];
    if (e !== undefined) {
      stated++; pf.stated++;
      if (g === undefined) { missed++; pf.missed++; errors.push({ case: c.id, field: f, expected: e, got: null, kind: "missed" }); }
      else if (sameValue(f, e, g)) { correct++; pf.correct++; }
      else { wrong++; pf.wrong++; errors.push({ case: c.id, field: f, expected: e, got: g, kind: "wrong value" }); }
    } else {
      notStated++;
      if (g !== undefined) { invented++; pf.invented++; errors.push({ case: c.id, field: f, expected: null, got: g, kind: "invented" }); }
    }
  }
}

const out = {
  meta: {
    dataset: dataPath,
    datasetSha256: createHash("sha256").update(text).digest("hex"),
    cases: cases.length,
    note: "Transcripts written by a clinician (the author) without the extractor being changed afterwards. See docs/RULES.md for the freeze commit.",
  },
  fieldsStated: stated,
  captured: wilson(correct, stated),
  wrongValue: wilson(wrong, stated),
  missed: wilson(missed, stated),
  invented: wilson(invented, notStated),
  perField,
  errors,
};
writeFileSync(outPath, JSON.stringify(out, null, 2));
const p = (k: { p: number | null }) => (k.p === null ? "n/a" : (k.p * 100).toFixed(1) + "%");
console.log(`Wrote ${outPath}: ${cases.length} handovers, ${stated} stated fields. Captured ${p(out.captured)}, wrong ${p(out.wrongValue)}, missed ${p(out.missed)}, invented ${p(out.invented)} of ${notStated} unstated.`);
