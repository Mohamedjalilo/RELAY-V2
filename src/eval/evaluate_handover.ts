/**
 * Measures the core claim: how much of what the paramedic SAID arrives correctly on the ED card, and whether anything is invented.
 * Two methods on the same frozen test set:
 *   rules - the deterministic extractor (src/engine/extract.ts), run here;
 *   AI    - Gemini proposals collected once from the live server and committed (data/handover_ai_cache.json), then put through
 *           the same acceptance checks the app uses (src/engine/aifill.ts validateAiItems). Re-scoring is reproducible offline.
 * Usage: tsx src/eval/evaluate_handover.ts --data data/handover_test.txt --ai data/handover_ai_cache.json --out public/handover_results.json
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { extractFromTranscript } from "../engine/extract";
import { validateAiItems, type AiItem } from "../engine/aifill";
import { FIELDS, parseHandoverSet, sameValue, type Field, type HandoverCase } from "./handoverset";
import { wilson } from "./stats";

const args = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const dataPath = arg("data", "data/handover_test.txt");
const aiPath = arg("ai", "data/handover_ai_cache.json");
const outPath = arg("out", "public/handover_results.json");
if (!existsSync(dataPath)) { console.log(`No ${dataPath}; skipping handover evaluation.`); process.exit(0); }

const text = readFileSync(dataPath, "utf8");
const cases = parseHandoverSet(text);
type Got = Partial<Record<Field, unknown>>;

function score(name: string, get: (c: HandoverCase) => Got | null) {
  let stated = 0, correct = 0, wrong = 0, missed = 0, invented = 0, notStated = 0, scored = 0;
  const perField: Record<string, { stated: number; correct: number; wrong: number; missed: number; invented: number }> = {};
  const errors: any[] = [];
  for (const f of FIELDS) perField[f] = { stated: 0, correct: 0, wrong: 0, missed: 0, invented: 0 };
  for (const c of cases) {
    const got = get(c);
    if (!got) continue;
    scored++;
    for (const f of FIELDS) {
      const e = c.expected[f];
      const g = got[f] === "" ? undefined : got[f];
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
  return { method: name, casesScored: scored, fieldsStated: stated, captured: wilson(correct, stated), wrongValue: wilson(wrong, stated), missed: wilson(missed, stated), invented: wilson(invented, notStated), perField, errors };
}

const rules = score("rules", (c) => {
  const x = extractFromTranscript(c.transcript) as any;
  return { ageYears: x.ageYears, sex: x.sex, sbp: x.sbp, dbp: x.dbp, hr: x.hr, rr: x.rr, spo2: x.spo2, tempC: x.tempC, avpu: x.avpu, gcs: x.gcs, etaMinutes: x.etaMinutes, allergies: x.allergies, medications: x.medications };
});

let ai: ReturnType<typeof score> | null = null;
let aiMeta: any = null;
if (existsSync(aiPath)) {
  const cache = JSON.parse(readFileSync(aiPath, "utf8"));
  aiMeta = { file: aiPath, sha256: createHash("sha256").update(readFileSync(aiPath)).digest("hex"), promptVersion: cache.promptVersion, models: cache.models, collectedAt: cache.collectedAt, datasetSha256: cache.datasetSha256 };
  let rejectedTotal = 0;
  ai = score("AI (Gemini proposals after acceptance checks)", (c) => {
    const r = cache.cases?.[c.id];
    if (!r || !Array.isArray(r.fields)) return null;
    const { values, rejected } = validateAiItems(c.transcript, r.fields as AiItem[]);
    rejectedTotal += rejected.length;
    return { ...values } as Got;
  });
  aiMeta.rejectedByChecks = rejectedTotal;
}

const out = {
  meta: {
    dataset: dataPath,
    datasetSha256: createHash("sha256").update(text).digest("hex"),
    cases: cases.length,
    note: "Transcripts drafted with AI assistance, reviewed and edited by an ED clinician (the author), written after the extractor freeze (212a84c) and the AI prompt freeze (fill-1.0). See docs/RULES.md.",
    ai: aiMeta,
  },
  rules,
  ai,
};
writeFileSync(outPath, JSON.stringify(out, null, 2));
const p = (k: { p: number | null }) => (k.p === null ? "n/a" : (k.p * 100).toFixed(1) + "%");
for (const m of [rules, ai]) if (m) console.log(`${m.method}: ${m.casesScored} handovers, ${m.fieldsStated} stated fields. Captured ${p(m.captured)}, wrong ${p(m.wrongValue)}, missed ${p(m.missed)}, invented ${p(m.invented)}.`);
