/**
 * Evaluates Relay against the ESI v4 handbook cases. Positive = handbook answer ESI 1 or 2.
 * Usage: tsx src/eval/evaluate_esi.ts --pdf handbook.pdf --chapter 9|10 --out public/esi_ch9_results.json
 */
import { writeFileSync } from "node:fs";
import { assess as assessCurrent, RULES_VERSION } from "../engine/rules";
import { assess as assessV20 } from "../engine/rules_v2_0";
import type { Assessment } from "../engine/types";
import { adapt, chapterPages, parseCases, pdfColumns } from "./esiHandbook";
import { wilson } from "./stats";

const args = process.argv.slice(2);
const arg = (k: string, d?: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const pdf = arg("pdf")!;
const chapter = arg("chapter", "9")!;
const out = arg("out", `public/esi_ch${chapter}_results.json`)!;

const header = chapter === "9" ? /Chapter 9\. Practice Cases/ : /Chapter 10\. Competency Cases/;
const [a, b] = chapterPages(pdf, header);
const text = pdfColumns(pdf, a, b);
let cases;
if (chapter === "9") cases = parseCases(text, /Practice Cases Answers/);
else {
  // Chapter 10: "Set A Competency Cases", "Set B Competency Cases", then "Set A Competency Cases—Answers", "Set B ...—Answers".
  // (Parser fixed after the first chapter-10 run, which mis-paired Set A texts with Set B answers. Rules were not changed.)
  const caseA = text.search(/Set A Competency Cases\s*\n/), caseB = text.search(/Set B Competency Cases\s*\n/);
  const ansA = text.search(/Set A Competency Cases\W*\n?\s*Answers/), ansB = text.search(/Set B Competency Cases\W*\n?\s*Answers/);
  if ([caseA, caseB, ansA, ansB].some((i) => i < 0) || !(caseA < caseB && caseB < ansA && ansA < ansB)) throw new Error("Chapter 10 layout not recognised");
  cases = [
    ...parseCases(text.slice(caseA, caseB) + "\nANSWERS\n" + text.slice(ansA, ansB), /ANSWERS/, "A"),
    ...parseCases(text.slice(caseB, ansA) + "\nANSWERS\n" + text.slice(ansB), /ANSWERS/, "B"),
  ];
}
const adapted = cases.map(adapt);

const run = (fn: typeof assessCurrent) =>
  adapted.map((c) => fn({ ageYears: c.ageYears, vitals: c.vitals, complaint: c.note }, { assumeAdult: true, consciousnessAvailable: false }));

function score(as: Assessment[]) {
  const inScope = adapted.map((c, i) => ({ c, a: as[i] })).filter((x) => x.a.level !== "OUT_OF_SCOPE");
  const pos = inScope.filter((x) => x.c.esi <= 2), neg = inScope.filter((x) => x.c.esi >= 3);
  const flag = (x: { a: Assessment }) => x.a.level === "CRITICAL" || x.a.level === "ELEVATED";
  const routine = (x: { a: Assessment }) => x.a.level === "ROUTINE";
  return {
    nCases: adapted.length,
    nOutOfScope: adapted.length - inScope.length,
    nPositive: pos.length, nNegative: neg.length,
    sensitivityStrict: wilson(pos.filter(flag).length, pos.length),
    confidentMisses: wilson(pos.filter(routine).length, pos.length),
    overTriage: wilson(neg.filter(flag).length, neg.length),
    abstained: wilson(inScope.filter((x) => x.a.level === "INSUFFICIENT_DATA").length, inScope.length),
    esi1Critical: wilson(inScope.filter((x) => x.c.esi === 1 && x.a.level === "CRITICAL").length, inScope.filter((x) => x.c.esi === 1).length),
    misses: pos.filter((x) => !flag(x)).map((x) => ({ id: x.c.id, esi: x.c.esi, level: x.a.level })),
    falseAlarms: neg.filter(flag).map((x) => ({ id: x.c.id, esi: x.c.esi, level: x.a.level, rules: x.a.reasons.map((r) => r.ruleId) })),
  };
}

const res = {
  meta: {
    source: `ESI v4 Implementation Handbook (AHRQ 2012), chapter ${chapter}, PDF pages ${a}-${b}. Case text is not redistributed.`,
    role: chapter === "9" ? "development set (rules v2.1 were written while looking at these cases)" : "held-out test set (opened only after rules v2.1 were frozen)",
    currentRulesVersion: RULES_VERSION,
    positive: "handbook answer ESI 1 or 2",
    adapterNotes: "See src/eval/esiHandbook.ts. Under-18 cases are out of scope. 'Vital signs within normal limits' is converted to typical normal values.",
    normalVitalsAssumed: adapted.filter((c) => c.normalVitalsAssumed).length,
  },
  v2_0: score(run(assessV20)),
  current: score(run(assessCurrent)),
};
writeFileSync(out, JSON.stringify(res, null, 2));
const p = (c: any) => (c.p === null ? "n/a" : `${(c.p * 100).toFixed(1)}% (${(c.lo * 100).toFixed(0)}-${(c.hi * 100).toFixed(0)})`);
for (const k of ["v2_0", "current"] as const) {
  const s = res[k];
  console.log(`${k.padEnd(8)} n=${s.nCases} outOfScope=${s.nOutOfScope} pos=${s.nPositive} neg=${s.nNegative} | sens ${p(s.sensitivityStrict)} | missesConfident ${p(s.confidentMisses)} | over ${p(s.overTriage)} | abstain ${p(s.abstained)} | ESI1->CRITICAL ${p(s.esi1Critical)}`);
}
