/**
 * RELAY v2 evaluation.
 *
 * Task: from information a paramedic could have BEFORE arrival (vitals + chief complaint), flag patients whom the
 * emergency triage nurse later assigned ESI 1 or 2. Reference standard = the nurse-assigned ESI ("acuity") in
 * MIMIC-IV-ED triage.csv. Rules are frozen in src/engine/rules.ts and are NOT tuned on this data.
 *
 * Usage: tsx src/eval/evaluate.ts --data data/triage.csv --out public/evaluation_results.json [--synthetic] [--seed 20261204]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { assess, cleanVitals, RULES_VERSION } from "../engine/rules";
import { assess as assessV20 } from "../engine/rules_v2_0";
import { baselineNews2Ge5, baselineShockIndex, news2 } from "../engine/baselines";
import type { Assessment, Vitals } from "../engine/types";
import { loadStays, loadTriage, type EdRow } from "./mimic";
import { mulberry32, wilson } from "./stats";

const args = process.argv.slice(2);
const arg = (k: string, d?: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const dataPath = arg("data", "data/triage.csv")!;
const outPath = arg("out", "public/evaluation_results.json")!;
const SEED = Number(arg("seed", "20261204"));
const synthetic = args.includes("--synthetic");
const staysPath = arg("stays");

const csvText = readFileSync(dataPath, "utf8");
const sha256 = createHash("sha256").update(csvText).digest("hex");
const allRows = loadTriage(csvText);
const rows = allRows.filter((r) => r.acuity !== null);
const EVAL_OPTS = { assumeAdult: true, consciousnessAvailable: false } as const;

type Pred = "pos" | "neg" | "abstain";
interface Method {
  id: string;
  label: string;
  describe: string;
  postHoc?: boolean; // added after the first results were seen, to make the comparison fairer
  predict: (r: EdRow, a: Assessment, a_noCC: Assessment) => Pred;
}

const methods: Method[] = [
  {
    id: "relay_critical_plus_elevated",
    label: "Relay v2.1 (CRITICAL or ELEVATED = flag)",
    describe: "Sensitive operating point. ROUTINE = negative. INSUFFICIENT_DATA = abstain (human review).",
    predict: (_r, a) => (a.level === "CRITICAL" || a.level === "ELEVATED" ? "pos" : a.level === "ROUTINE" ? "neg" : "abstain"),
  },
  {
    id: "relay_v2_0_sensitive",
    label: "Relay v2.0 (CRITICAL or ELEVATED), frozen first version",
    describe: "Rules v2.0.0 as first evaluated, kept for comparison.",
    predict: (r) => { const a = assessV20({ vitals: r.vitals, complaint: r.complaint }, EVAL_OPTS); return a.level === "CRITICAL" || a.level === "ELEVATED" ? "pos" : a.level === "ROUTINE" ? "neg" : "abstain"; },
  },
  {
    id: "relay_critical_only",
    label: "Relay (CRITICAL only = flag)",
    describe: "Specific operating point. ELEVATED and ROUTINE = negative. INSUFFICIENT_DATA = abstain.",
    predict: (_r, a) => (a.level === "CRITICAL" ? "pos" : a.level === "INSUFFICIENT_DATA" || a.level === "OUT_OF_SCOPE" ? "abstain" : "neg"),
  },
  {
    id: "relay_vitals_only",
    label: "Relay, vitals only (no complaint text)",
    describe: "Same as the sensitive operating point with chief-complaint matching switched off.",
    predict: (_r, _a, b) => (b.level === "CRITICAL" || b.level === "ELEVATED" ? "pos" : b.level === "ROUTINE" ? "neg" : "abstain"),
  },
  {
    id: "baseline_news2_ge5",
    label: "Baseline: NEWS2 >= 5",
    describe: "Standard early-warning score (RCP 2017, SpO2 scale 1, assumes room air and alert). Missing values score 0.",
    predict: (r) => (baselineNews2Ge5(cleanVitals(r.vitals).clean) ? "pos" : "neg"),
  },
  {
    id: "baseline_shock_index_ge1",
    label: "Baseline: Shock Index >= 1.0",
    describe: "HR/SBP >= 1.0. Missing HR or SBP counts as negative.",
    predict: (r) => (baselineShockIndex(cleanVitals(r.vitals).clean) ? "pos" : "neg"),
  },
  // The three baselines below were added AFTER seeing the first results, because NEWS2 >= 5 and Shock Index >= 1.0 flag very few
  // patients and so are not a fair comparison for a method that flags many. They are labelled post hoc in the output.
  {
    id: "baseline_news2_ge3",
    label: "Baseline: NEWS2 >= 3 (post hoc)",
    describe: "Lower NEWS2 threshold, added after seeing the first results to compare methods that flag more patients.",
    postHoc: true,
    predict: (r) => (news2(cleanVitals(r.vitals).clean) >= 3 ? "pos" : "neg"),
  },
  {
    id: "baseline_news2_ge1",
    label: "Baseline: NEWS2 >= 1, any abnormal vital (post hoc)",
    describe: "Flags any patient with at least one abnormal NEWS2 component. Added after seeing the first results.",
    postHoc: true,
    predict: (r) => (news2(cleanVitals(r.vitals).clean) >= 1 ? "pos" : "neg"),
  },
  {
    id: "baseline_danger_zone",
    label: "Baseline: ESI danger-zone vital (post hoc)",
    describe: "HR > 100 or RR > 20 or SpO2 < 92 (adult ESI v4 danger-zone vitals). Added after seeing the first results.",
    postHoc: true,
    predict: (r) => {
      const v = cleanVitals(r.vitals).clean;
      return (v.hr !== undefined && v.hr > 100) || (v.rr !== undefined && v.rr > 20) || (v.spo2 !== undefined && v.spo2 < 92) ? "pos" : "neg";
    },
  },
];

const isPos = (r: EdRow) => r.acuity === 1 || r.acuity === 2;

function metrics(preds: Pred[]) {
  let tp = 0, fn = 0, posAbs = 0, fp = 0, tn = 0, negAbs = 0;
  rows.forEach((r, i) => {
    const p = preds[i];
    if (isPos(r)) p === "pos" ? tp++ : p === "neg" ? fn++ : posAbs++;
    else p === "pos" ? fp++ : p === "neg" ? tn++ : negAbs++;
  });
  const nPos = tp + fn + posAbs;
  const nNeg = fp + tn + negAbs;
  const n = rows.length;
  return {
    n, nPos, nNeg, tp, fn, abstainedPositives: posAbs, fp, tn, abstainedNegatives: negAbs,
    sensitivityStrict: wilson(tp, nPos), // abstained positives count as misses
    criticalUnderTriage: wilson(fn, nPos), // positives the method confidently called negative
    overTriage: wilson(fp, nNeg), // ESI 3-5 flagged
    abstention: wilson(posAbs + negAbs, n),
    ppv: wilson(tp, tp + fp),
    flagged: wilson(tp + fp, n),
  };
}

// ---------- run ----------
const assessments = rows.map((r) => assess({ vitals: r.vitals, complaint: r.complaint }, EVAL_OPTS));
const assessmentsNoCC = rows.map((r) => assess({ vitals: r.vitals }, EVAL_OPTS));
const results = methods.map((m) => {
  const preds = rows.map((r, i) => m.predict(r, assessments[i], assessmentsNoCC[i]));
  return { id: m.id, label: m.label, describe: m.describe, postHoc: m.postHoc === true, ...metrics(preds), _preds: preds };
});

// Confusion: nurse ESI x Relay level
const LEVELS = ["CRITICAL", "ELEVATED", "ROUTINE", "INSUFFICIENT_DATA", "OUT_OF_SCOPE"] as const;
const confusion: Record<string, Record<string, number>> = {};
for (const esi of [1, 2, 3, 4, 5]) confusion[`ESI ${esi}`] = Object.fromEntries(LEVELS.map((l) => [l, 0]));
rows.forEach((r, i) => confusion[`ESI ${r.acuity}`][assessments[i].level]++);

// ---------- data quality ----------
const missingCounts: Record<string, number> = { hr: 0, rr: 0, spo2: 0, sbp: 0, dbp: 0, tempC: 0 };
const implausibleCounts: Record<string, number> = { hr: 0, rr: 0, spo2: 0, sbp: 0, dbp: 0, tempC: 0 };
for (const r of rows) {
  const { clean } = cleanVitals(r.vitals);
  for (const k of Object.keys(missingCounts) as (keyof Vitals)[]) {
    const raw = r.vitals[k];
    if (raw === undefined) missingCounts[k]++;
    else if ((clean as any)[k] === undefined) implausibleCounts[k]++;
  }
}
const acuityDist: Record<string, number> = {};
for (const r of allRows) acuityDist[String(r.acuity)] = (acuityDist[String(r.acuity)] ?? 0) + 1;

// ---------- stress tests (seeded) ----------
const CORE = ["hr", "rr", "spo2", "sbp"] as const;
const completeIdx = rows.map((_, i) => i).filter((i) => {
  const { clean } = cleanVitals(rows[i].vitals);
  return CORE.every((k) => clean[k] !== undefined);
});
const rng = mulberry32(SEED);
const GARBAGE = [0, -1, 999, Number.NaN, 9999];
type Stress = { trials: number; relayAlarmedToRoutine: number; relayRefusedOrAlarmed: number; news2AlarmedToNegative: number; siAlarmedToNegative: number; alarmedTrials: number };
const mk = (): Stress => ({ trials: 0, relayAlarmedToRoutine: 0, relayRefusedOrAlarmed: 0, news2AlarmedToNegative: 0, siAlarmedToNegative: 0, alarmedTrials: 0 });
const dropTest = mk();
const garbageTest = mk();
const alarmed = (a: Assessment) => a.level === "CRITICAL" || a.level === "ELEVATED";
for (const i of completeIdx) {
  const r = rows[i];
  const baseA = assessments[i];
  const cleanBase = cleanVitals(r.vitals).clean;
  const newsBase = baselineNews2Ge5(cleanBase);
  const siBase = baselineShockIndex(cleanBase);
  for (const k of CORE) {
    for (const mode of ["drop", "garbage"] as const) {
      const v: Vitals = { ...r.vitals };
      if (mode === "drop") delete (v as any)[k];
      else (v as any)[k] = GARBAGE[Math.floor(rng() * GARBAGE.length)];
      const t = mode === "drop" ? dropTest : garbageTest;
      const a = assess({ vitals: v, complaint: r.complaint }, EVAL_OPTS);
      t.trials++;
      if (alarmed(baseA)) t.alarmedTrials++;
      if (alarmed(baseA) && a.level === "ROUTINE") t.relayAlarmedToRoutine++;
      if (a.level !== "ROUTINE") t.relayRefusedOrAlarmed++;
      // baselines see the same corrupted vitals. They do NOT clean implausible values in the garbage test, as a naive implementation would not.
      const bv = mode === "garbage" ? v : cleanVitals(v).clean;
      if (newsBase && !baselineNews2Ge5(bv)) t.news2AlarmedToNegative++;
      if (siBase && !baselineShockIndex(bv)) t.siAlarmedToNegative++;
    }
  }
}

// ---------- failure case lists ----------
const sensitiveIdx = results.findIndex((r) => r.id === "relay_critical_plus_elevated");
const sensPreds = (results[sensitiveIdx] as any)._preds as Pred[];
const newsPreds = (results.find((r) => r.id === "baseline_news2_ge5") as any)._preds as Pred[];
const brief = (i: number) => ({
  stayId: rows[i].stayId,
  nurseEsi: rows[i].acuity,
  complaint: rows[i].complaint,
  vitals: rows[i].vitals,
  relayLevel: assessments[i].level,
  relayReasons: assessments[i].reasons.map((x) => x.text),
  relayMissing: assessments[i].missing,
  dataQualityFlags: assessments[i].dataQualityFlags,
});
const cap = <T,>(a: T[], n = 12) => a.slice(0, n);
const failures = {
  relayMissedHighAcuity: cap(rows.map((_, i) => i).filter((i) => isPos(rows[i]) && sensPreds[i] === "neg").map(brief)),
  relayAbstainedOnHighAcuity: cap(rows.map((_, i) => i).filter((i) => isPos(rows[i]) && sensPreds[i] === "abstain").map(brief)),
  baselineNews2CaughtRelayDidNot: cap(rows.map((_, i) => i).filter((i) => isPos(rows[i]) && newsPreds[i] === "pos" && sensPreds[i] !== "pos").map(brief)),
  relayFalseAlarmsOnLowAcuity: cap(rows.map((_, i) => i).filter((i) => (rows[i].acuity ?? 0) >= 4 && sensPreds[i] === "pos").map(brief)),
};

// ---------- three-way view: nurse ESI, Relay, and what actually happened (edstays.csv disposition) ----------
let outcome: any = null;
if (staysPath) {
  const st = loadStays(readFileSync(staysPath, "utf8"));
  const sensPredsAll = (results.find((r) => r.id === "relay_critical_plus_elevated") as any)._preds as Pred[];
  const anyAbn = (results.find((r) => r.id === "baseline_news2_ge1") as any)._preds as Pred[];
  type Row3 = { nurse: boolean; relay: Pred; base: Pred; admitted: boolean; ambulance: boolean };
  const joined: Row3[] = [];
  rows.forEach((r, i) => {
    const s = st.get(r.stayId);
    if (!s) return;
    const d = s.disposition;
    const admitted = d === "ADMITTED" || d === "TRANSFER" ? true : d === "HOME" ? false : null;
    if (admitted === null) return; // left, eloped, other: outcome unknown, excluded
    joined.push({ nurse: isPos(r), relay: sensPredsAll[i], base: anyAbn[i], admitted, ambulance: s.arrival === "AMBULANCE" });
  });
  const judge = (sel: (x: Row3) => boolean, sub: Row3[]) => {
    const a = sub.filter((x) => x.admitted), h = sub.filter((x) => !x.admitted);
    return { sensitivityForAdmission: wilson(a.filter(sel).length, a.length), homeFlagged: wilson(h.filter(sel).length, h.length), nAdmitted: a.length, nHome: h.length };
  };
  const summarize = (sub: Row3[]) => ({
    n: sub.length,
    nurseEsi12: judge((x) => x.nurse, sub),
    relaySensitive: judge((x) => x.relay === "pos", sub),
    anyAbnormalVital: judge((x) => x.base === "pos", sub),
  });
  const cell = (nurse: boolean, relay: boolean) => {
    const c = joined.filter((x) => x.nurse === nurse && (x.relay === "pos") === relay);
    return { n: c.length, admitted: c.filter((x) => x.admitted).length };
  };
  outcome = {
    source: "edstays.csv disposition. ADMITTED or TRANSFER = admitted; HOME = discharged; left/eloped/other excluded.",
    all: summarize(joined),
    ambulanceArrivals: summarize(joined.filter((x) => x.ambulance)),
    // Post hoc (idea came after seeing results): Relay as a second reader next to the nurse.
    secondReaderPostHoc: (() => {
      const a = joined.filter((x) => x.admitted), h = joined.filter((x) => !x.admitted);
      const either = (x: Row3) => x.nurse || x.relay === "pos";
      return {
        nurseAlone: { admittedCaught: wilson(a.filter((x) => x.nurse).length, a.length), homeFlagged: wilson(h.filter((x) => x.nurse).length, h.length) },
        nurseOrRelay: { admittedCaught: wilson(a.filter(either).length, a.length), homeFlagged: wilson(h.filter(either).length, h.length) },
        extraAdmittedCaught: a.filter((x) => !x.nurse && x.relay === "pos").length,
        extraHomeFlagged: h.filter((x) => !x.nurse && x.relay === "pos").length,
      };
    })(),
    agreement: {
      bothFlag: cell(true, true),
      nurseOnly: cell(true, false),
      relayOnly: cell(false, true),
      neither: cell(false, false),
      note: "Relay 'abstain' is counted as not flagged here.",
    },
  };
}

const out = {
  meta: {
    project: "RELAY v2",
    rulesVersion: RULES_VERSION,
    seed: SEED,
    synthetic,
    dataset: synthetic
      ? "SYNTHETIC FIXTURE (invented rows for testing the pipeline; not patient data; numbers are meaningless)"
      : "MIMIC-IV-ED Demo v2.2, triage.csv",
    datasetFile: dataPath,
    datasetSha256: sha256,
    rowsInFile: allRows.length,
    rowsEvaluated: rows.length,
    rowsExcludedNoAcuity: allRows.length - rows.length,
    positiveDefinition: "nurse-assigned ESI (acuity) = 1 or 2",
    evalAssumptions: [
      "MIMIC-IV-ED has adults only, so age is not supplied (assumeAdult).",
      "triage.csv has no consciousness field, so AVPU/GCS are not required for a ROUTINE call here (consciousnessAvailable=false). The app requires it.",
      "Temperature in triage.csv is Fahrenheit and was converted to Celsius.",
      "Vitals are ED triage measurements, not pre-hospital measurements.",
      "Rules were frozen before this data was opened and were not tuned on it.",
      "Baselines see vitals only. Relay's complaint matching is part of Relay.",
    ],
    node: process.version,
  },
  acuityDistribution: acuityDist,
  reference: {
    prevalenceEsi12: (results[0] as any).nPos / rows.length,
    note: "A method that flags a random share f of patients catches about f of the ESI 1-2 patients. Compare each method's flagged share with its sensitivity.",
  },
  methods: results.map(({ _preds, ...m }) => m),
  confusionNurseEsiByRelayLevel: confusion,
  dataQuality: { missingCounts, implausibleCounts, completeCoreCases: completeIdx.length },
  stress: {
    description:
      "Each complete case is perturbed one core vital at a time (HR, RR, SpO2, SBP). 'drop' deletes the value. 'garbage' replaces it with 0, -1, 999, NaN or 9999. Baselines receive the same perturbed values; Relay discards implausible values as missing.",
    drop: dropTest,
    garbage: garbageTest,
  },
  failures,
  outcome,
};
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`Wrote ${outPath}  (rows evaluated: ${rows.length}, positives: ${(results[0] as any).nPos})`);
for (const m of results) {
  const f = (x: { p: number | null }) => (x.p === null ? "n/a" : (x.p * 100).toFixed(1) + "%");
  console.log(`${m.label.padEnd(46)} sens(strict) ${f(m.sensitivityStrict)}  under-triage ${f(m.criticalUnderTriage)}  over-triage ${f(m.overTriage)}  abstain ${f(m.abstention)}`);
}
