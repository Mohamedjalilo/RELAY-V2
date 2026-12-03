import { useEffect, useState } from "react";
import { HandoverResults } from "./Handover";

type CI = { p: number | null; lo: number | null; hi: number | null };
const pct = (c: CI) => (c.p === null ? "n/a" : `${(c.p * 100).toFixed(1)}%`);
const ci = (c: CI) => (c.p === null ? "" : `(${(c.lo! * 100).toFixed(0)}-${(c.hi! * 100).toFixed(0)})`);

function Cell({ c }: { c: CI }) {
  return <td className="px-2 py-1.5 text-right tabular-nums">{pct(c)} <span className="text-[11px] text-slate-500">{ci(c)}</span></td>;
}


/** One step of the evaluation story: what was tested, what it showed, and what we did next. */
function Step({ n, tag, title, children }: { n: number; tag: string; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-white">{n}</span>
      <div className="min-w-0 text-sm text-slate-800">
        <div className="font-bold">{title} <span className="ms-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">{tag}</span></div>
        <div className="mt-0.5 text-slate-700">{children}</div>
      </div>
    </li>
  );
}

const TERMS: [string, string][] = [
  ["MIMIC-IV-ED (Demo)", "A public, de-identified database of emergency-department visits from Beth Israel Deaconess Medical Center in Boston, published by MIT's Laboratory for Computational Physiology on PhysioNet. It is widely used in clinical machine-learning research. We use its open demo subset. It holds triage vitals, a short complaint text and the nurse's ESI level."],
  ["ESI (Emergency Severity Index)", "A five-level triage scale used in many US emergency departments: 1 is most urgent, 5 least. A triage nurse assigns it. Here \"high acuity\" means ESI 1 or 2, and that is the label Relay is checked against. The nurse's level is a judgement, not ground truth."],
  ["ESI Implementation Handbook v4", "The training handbook published by AHRQ, a US federal health agency. It contains practice cases with expert-assigned ESI answers, which makes it a reference with known answers. The case text is not redistributed here; the repository holds only the adapter and results."],
  ["Development set vs held-out set", "A development set is data we looked at while writing or changing rules, so its numbers are optimistic. A held-out set is opened only after the rules are frozen, so its numbers are the honest ones."],
  ["Freeze commit", "A git commit hash recorded before a dataset was opened. `git diff <hash> HEAD -- <file>` shows any later change to that file."],
  ["Sensitivity (strict)", "Of the patients who really were ESI 1-2, the share Relay flagged. If Relay refused to decide (abstained), that counts as a miss."],
  ["Confident miss", "Relay said ROUTINE on a patient who was ESI 1-2. This is the worst error type."],
  ["Over-triage", "Share of ESI 3-5 patients that Relay flagged anyway."],
  ["Abstain / INSUFFICIENT_DATA", "Relay returns an explicit \"cannot decide\" when core values are missing or implausible, instead of guessing."],
  ["NEWS2", "National Early Warning Score 2, a UK Royal College of Physicians score computed from vitals. Used here as a baseline."],
  ["Shock Index", "Heart rate divided by systolic blood pressure. Used here as a baseline."],
  ["95% Wilson interval", "A range for a proportion that accounts for sample size. Wide ranges mean the sample is small and differences may be chance."],
  ["Acceptance checks", "Code that accepts an AI-proposed field only if its quote is in the transcript, its number is in the quote and the value is plausible. The AI proposes; the checks and the rules decide."],
];

/** Collapsible section: title and one plain sentence stay visible; the tables open under "For details". */
function Fold({ title, gist, children }: { title: string; gist: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border border-slate-300 bg-white">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 p-4">
        <span><span className="block text-base font-bold">{title}</span><span className="mt-0.5 block text-sm text-slate-600">{gist}</span></span>
        <span className="shrink-0 rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 group-open:bg-slate-100">For details</span>
      </summary>
      <div className="overflow-x-auto border-t border-slate-200 p-5">{children}</div>
    </details>
  );
}

export function EvalPanel() {
  const [d, setD] = useState<any>(null);
  const [state, setState] = useState<"loading" | "missing" | "ok">("loading");
  const [open, setOpen] = useState<string | null>(null);
  const [hr, setHr] = useState<any>(null);
  useEffect(() => { fetch(`${import.meta.env.BASE_URL}handover_results.json`).then((r) => (r.ok ? r.json() : null)).then(setHr).catch(() => setHr(null)); }, []);

  const [esi, setEsi] = useState<{ ch9?: any; ch10?: any }>({});
  useEffect(() => {
    Promise.all(["esi_ch9_results.json", "esi_ch10_results.json"].map((f) => fetch(`${import.meta.env.BASE_URL}${f}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)))
      .then(([ch9, ch10]) => setEsi({ ch9, ch10 }));
  }, []);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}evaluation_results.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { setD(j); setState("ok"); })
      .catch(() => setState("missing"));
  }, []);

  if (state === "loading") return <p className="p-6 text-sm text-slate-600">Loading evaluation…</p>;
  if (state === "missing")
    return (
      <div className="rounded-xl border border-slate-300 bg-white p-6 text-sm">
        <b>No evaluation file found.</b> Run <code className="rounded bg-slate-100 px-1">npm run eval</code> to produce <code className="rounded bg-slate-100 px-1">public/evaluation_results.json</code>.
      </div>
    );

  const m = d.meta;
  const sens = d.methods.find((x: any) => x.id === "relay_critical_plus_elevated");
  const news = d.methods.find((x: any) => x.id === "baseline_news2_ge5");
  const failureSets: [string, string, any[]][] = [
    ["relayMissedHighAcuity", "Relay called ROUTINE on a nurse-assigned ESI 1-2 patient (a miss)", d.failures.relayMissedHighAcuity],
    ["relayAbstainedOnHighAcuity", "Relay refused to call an ESI 1-2 patient (abstained)", d.failures.relayAbstainedOnHighAcuity],
    ["baselineNews2CaughtRelayDidNot", "NEWS2 caught an ESI 1-2 patient that Relay did not flag", d.failures.baselineNews2CaughtRelayDidNot],
    ["relayFalseAlarmsOnLowAcuity", "Relay flagged an ESI 4-5 patient (false alarm)", d.failures.relayFalseAlarmsOnLowAcuity],
  ];

  return (
    <div className="space-y-5">
      {m.synthetic && <div className="rounded-lg border-2 border-red-600 bg-red-50 p-3 text-sm font-bold text-red-800">SYNTHETIC TEST DATA. These numbers are meaningless.</div>}

      <div className="rounded-xl border-2 border-slate-800 bg-white p-5">
        <h2 className="text-lg font-bold">Summary</h2>
        <p className="mt-1 text-sm text-slate-700">Three measurements, each recomputed from committed data and code. Every section below opens under "For details". Intervals are 95% Wilson intervals and are wide.</p>
        <ol className="mt-3 space-y-3 text-sm text-slate-800">
          {hr?.rules && hr?.ai && (
            <li><b>1. Does what the paramedic said reach the ED card?</b> On {hr.meta.cases} written handovers ({hr.rules.fieldsStated} stated fields, English and Egyptian Arabic), fixed rules captured {pct(hr.rules.captured)} and Gemini proposals that passed the acceptance checks captured {pct(hr.ai.captured)}. Wrong values: {pct(hr.rules.wrongValue)} vs {pct(hr.ai.wrongValue)}. Invented values (filled but never said): {hr.rules.invented.p === 0 && hr.ai.invented.p === 0 ? "none for either" : `${pct(hr.rules.invented)} vs ${pct(hr.ai.invented)}`}. The checks blocked {hr.meta.ai.rejectedByChecks} AI proposals before scoring.</li>
          )}
          <li><b>2. Do the triage rules flag patients the nurse later called ESI 1-2?</b> On {m.rowsEvaluated} stays ({m.dataset}), flagged {pct(sens.sensitivityStrict)} of them (an abstention counts as a miss), with {pct(sens.criticalUnderTriage)} confident misses and {pct(sens.overTriage)} of ESI 3-5 patients flagged. NEWS2 {"\u2265"} 5 flagged {pct(news.sensitivityStrict)}.</li>
          <li><b>3. What happens when a vital is missing?</b> With one vital removed, Relay turned an alarming case into ROUTINE {d.stress.drop.relayAlarmedToRoutine} of {d.stress.drop.trials} times; NEWS2 did so {d.stress.drop.news2AlarmedToNegative} times and Shock Index {d.stress.drop.siAlarmedToNegative} times. Relay does this by design: a ROUTINE call requires complete core vitals.</li>
        </ol>
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900"><b>What this does not show:</b> small samples; the handover set is 25 typed transcripts by one person (speech-to-text is not measured); triage data is ED vitals from one US hospital, adults only, with a nurse's judgement as the reference. Relay supports the ED nurse; it does not replace the nurse's decision. See "Limits of this evaluation" at the bottom.</p>
      </div>

      <div className="rounded-xl border border-slate-300 bg-white p-5">
        <h2 className="text-lg font-bold">The path of the evaluation</h2>
        <p className="mt-1 text-sm text-slate-700">The first test went badly. What we changed afterwards, and how we kept each later test honest, is the part to check. Terms are explained at the bottom of the page.</p>
        <ol className="mt-4 space-y-4">
          <Step n={1} tag="rules frozen" title="Write the rules, then freeze them">Thresholds come from published conventions (ESI danger-zone vitals, NEWS2 bands, shock index) and are labelled "project's choice" where they are not from a guideline. They were committed (<code>0625901</code>) before any evaluation data was opened. Table with sources: <code>docs/RULES.md</code>.</Step>
          <Step n={2} tag="test 1 · MIMIC-IV-ED" title="First test on real ED data: weak">
            MIMIC-IV-ED is a well-known public emergency-department database (MIT / PhysioNet). On {m.rowsEvaluated} adult stays the rules flagged {pct(sens.sensitivityStrict)} of the patients the nurse later called ESI 1-2, with {pct(sens.criticalUnderTriage)} confident misses and {pct(sens.overTriage)} over-triage. NEWS2 {"\u2265"} 5 flagged {pct(news.sensitivityStrict)}. We did not tune the rules to this result.
          </Step>
          <Step n={3} tag="finding" title="Why: the data lacks what a paramedic sees">MIMIC holds triage vitals and a short complaint, not observations such as skin colour, sweating or work of breathing, and it is a very sick sample, so most "over-triage" is ESI 3 patients. Our reading of the misses: the rules ignored information that a paramedic would report.</Step>
          <Step n={4} tag="test 2 · ESI handbook ch. 9 · development set" title="Add observations and negation, using the handbook's practice cases">
            ESI Implementation Handbook v4 (AHRQ, a US federal health agency) has practice cases with expert answers. Chapter 9 was our development set: rules v2.1 were written while looking at it.
            {esi.ch9 && <> Sensitivity went from {pct(esi.ch9.v2_0.sensitivityStrict)} to {pct(esi.ch9.current.sensitivityStrict)}. Optimistic by construction, because we looked at these cases.</>}
          </Step>
          <Step n={5} tag="test 3 · ESI handbook ch. 10 · held-out" title="Freeze, then open a chapter we had never looked at">
            v2.1 was frozen (<code>707c3cf</code>) before chapter 10 was opened.
            {esi.ch10 && <> On the held-out cases sensitivity went from {pct(esi.ch10.v2_0.sensitivityStrict)} to {pct(esi.ch10.current.sensitivityStrict)} {ci(esi.ch10.current.sensitivityStrict)}, confident misses from {pct(esi.ch10.v2_0.confidentMisses)} to {pct(esi.ch10.current.confidentMisses)}, over-triage unchanged at {pct(esi.ch10.current.overTriage)}. The direction is right, but with {esi.ch10.current.nPositive} high-acuity cases the intervals overlap, so this is not proof of improvement.</>}
          </Step>
          <Step n={6} tag="review fix" title="External review found a safety bug; fixed and everything re-run">After chapter 10 was opened, a reviewer showed that a negation word ("no", "denies") could cancel a match in a different phrase. v2.1.1 limits a negation to its own phrase. All evaluations were re-run and gave identical numbers. The extractor also stopped reading a date such as 12/04 as a blood pressure (<code>212a84c</code>).</Step>
          <Step n={7} tag="test 4 · fault injection" title="Remove or corrupt one vital and see what the system does">
            In {d.stress.drop.trials} trials with one vital removed, Relay turned an alarming case into ROUTINE {d.stress.drop.relayAlarmedToRoutine} times; NEWS2 {d.stress.drop.news2AlarmedToNegative}, Shock Index {d.stress.drop.siAlarmedToNegative}. Relay refuses to give a ROUTINE call without complete core vitals; unit tests check this.
          </Step>
          <Step n={8} tag="test 5 · handover extraction" title="Does what the paramedic said reach the card?">
            {hr?.rules && hr?.ai ? <>Prompt and acceptance checks were frozen (<code>7123683</code>) before the {hr.meta.cases} test cases were written, and scoring rules were fixed before any AI answer was collected. Rules captured {pct(hr.rules.captured)}; Gemini proposals that passed the checks captured {pct(hr.ai.captured)}, with no wrong or invented values, and the checks blocked {hr.meta.ai.rejectedByChecks} proposals. Typed transcripts only; speech-to-text is not measured.</> : <>Results are loading.</>}
          </Step>
        </ol>
      </div>

      <HandoverResults />

      <Fold title="What was measured" gist="Can vitals and chief complaint flag patients the ED nurse later triaged ESI 1-2? The four headline rates.">
        <p className="mt-1 text-sm text-slate-700">
          Can Relay flag patients that the ED triage nurse later assigned <b>ESI 1 or 2</b>, using only vitals and chief complaint? Reference standard: the nurse-assigned ESI in <b>{m.dataset}</b>.
          {" "}{m.rowsEvaluated} stays evaluated ({sens.nPos} positives = {pct({ p: d.reference.prevalenceEsi12, lo: null, hi: null })}), {m.rowsExcludedNoAcuity} excluded for missing acuity. This sample is very sick: ESI 1: {d.acuityDistribution["1"] ?? 0}, ESI 2: {d.acuityDistribution["2"] ?? 0}, ESI 3: {d.acuityDistribution["3"] ?? 0}, ESI 4: {d.acuityDistribution["4"] ?? 0}, ESI 5: {d.acuityDistribution["5"] ?? 0}, so "over-triage" here almost always means an ESI 3 patient. Rules were fixed before this data was opened and not tuned on it.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Sensitivity (abstain = miss)", sens.sensitivityStrict],
            ["Confident misses of ESI 1-2", sens.criticalUnderTriage],
            ["ESI 3-5 flagged (over-triage)", sens.overTriage],
            ["Sent to human review (abstained)", sens.abstention],
          ].map(([l, c]: any) => (
            <div key={l} className="rounded-lg bg-slate-50 p-3">
              <div className="text-2xl font-extrabold tabular-nums">{pct(c)}</div>
              <div className="text-[11px] text-slate-500">95% CI {ci(c)}</div>
              <div className="mt-1 text-xs font-semibold text-slate-700">{l}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500">Shown for the sensitive operating point (CRITICAL or ELEVATED = flag). NEWS2 ≥ 5 baseline: sensitivity {pct(news.sensitivityStrict)}, over-triage {pct(news.overTriage)}.</p>
      </Fold>

      {esi.ch10 && (
        <Fold title="ESI handbook cases (with paramedic-style observations)" gist="A second, small test with observations MIMIC does not have (skin colour, work of breathing), split into development and held-out chapters.">
          <p className="mt-1 text-sm text-slate-700">MIMIC has no observations such as skin colour or work of breathing. The ESI v4 handbook cases do. Rules v2.1 added observations while looking at chapter 9 (practice cases), were frozen, and only then was chapter 10 (competency cases) opened as a held-out test. Positive = handbook answer ESI 1 or 2. Children are out of scope.</p>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th className="px-2 py-1">Set</th><th className="px-2 py-1">Rules</th><th className="px-2 py-1 text-right">Sensitivity (strict)</th><th className="px-2 py-1 text-right">Confident misses</th><th className="px-2 py-1 text-right">ESI 3-5 flagged</th><th className="px-2 py-1 text-right">Abstained</th></tr></thead>
            <tbody>
              {([["ch9", "Chapter 9 (development)"], ["ch10", "Chapter 10 (held-out test)"]] as const).flatMap(([k, l]) => esi[k] ? ([["v2_0", "v2.0"], ["current", "v2.1.1"]] as const).map(([v, vl]) => (
                <tr key={k + v} className={`border-t border-slate-100 ${k === "ch10" && v === "current" ? "bg-sky-50 font-semibold" : ""}`}><td className="px-2 py-1.5">{l} · n={esi[k][v].nPositive + esi[k][v].nNegative}</td><td className="px-2 py-1.5">{vl}</td><Cell c={esi[k][v].sensitivityStrict} /><Cell c={esi[k][v].confidentMisses} /><Cell c={esi[k][v].overTriage} /><Cell c={esi[k][v].abstained} /></tr>
              )) : [])}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">v2.1.1 (a negation safety fix made after chapter 10 was opened) gives exactly the same results as v2.1 on both chapters. Chapter 9 numbers are optimistic because the rules were written on them; the drop from chapter 9 to chapter 10 shows that. Chapter 10 has only {esi.ch10.current.nPositive} ESI 1-2 adult cases, so intervals are very wide. Handbook text is not redistributed; see README to reproduce.</p>
        </Fold>
      )}

      <Fold title="Comparison" gist="Relay's rules next to NEWS2, Shock Index and other baselines, on the same stays.">
        <table className="mt-2 w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr><th className="px-2 py-1">Method</th><th className="px-2 py-1 text-right">Sensitivity (strict)</th><th className="px-2 py-1 text-right">Confident misses</th><th className="px-2 py-1 text-right">Over-triage</th><th className="px-2 py-1 text-right">Abstains</th><th className="px-2 py-1 text-right">Share flagged</th></tr>
          </thead>
          <tbody>
            {d.methods.map((x: any) => (
              <tr key={x.id} className="border-t border-slate-100" title={x.describe}>
                <td className="px-2 py-1.5 font-semibold">{x.label}</td>
                <Cell c={x.sensitivityStrict} /><Cell c={x.criticalUnderTriage} /><Cell c={x.overTriage} /><Cell c={x.abstention} /><Cell c={x.flagged} />
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-500">Brackets are 95% Wilson intervals. Hover a row for its definition. Baselines treat missing values as normal; Relay abstains. "Post hoc" baselines were added after the first results to compare methods that flag more patients. Reading guide: a method that flagged a random {pct(sens.flagged)} of patients would catch about {pct(sens.flagged)} of ESI 1-2 patients, so compare "Sensitivity" with "Share flagged".</p>
      </Fold>

      <Fold title="Nurse ESI vs Relay level" gist="Cross-table: the nurse's ESI level against the level Relay gave the same stay.">
        <table className="mt-2 w-full text-sm">
          <thead className="text-left text-xs text-slate-500"><tr><th className="px-2 py-1"> </th>{["CRITICAL", "ELEVATED", "ROUTINE", "INSUFFICIENT_DATA"].map((h) => <th key={h} className="px-2 py-1 text-right">{h.replace("_", " ")}</th>)}</tr></thead>
          <tbody>
            {Object.entries(d.confusionNurseEsiByRelayLevel).map(([k, row]: any) => (
              <tr key={k} className="border-t border-slate-100"><td className="px-2 py-1.5 font-semibold">{k}</td>{["CRITICAL", "ELEVATED", "ROUTINE", "INSUFFICIENT_DATA"].map((h) => <td key={h} className="px-2 py-1.5 text-right tabular-nums">{row[h]}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </Fold>

      {d.outcome && (
        <Fold title="Nurse, Relay, and what actually happened" gist="The same comparison against the real outcome (admitted or sent home), because the nurse's ESI is a judgement.">
          <p className="mt-1 text-sm text-slate-700">The nurse's ESI is a judgement, not truth. Here all three are compared with the real outcome: was the patient admitted (or transferred) or sent home?</p>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th className="px-2 py-1">Who flagged</th><th className="px-2 py-1 text-right">Admitted patients caught</th><th className="px-2 py-1 text-right">Sent-home patients flagged</th><th className="px-2 py-1 text-right">Ambulance arrivals: admitted caught</th></tr></thead>
            <tbody>
              {([["nurseEsi12", "Nurse (ESI 1-2)"], ["relaySensitive", "Relay (CRITICAL or ELEVATED)"], ["anyAbnormalVital", "Any abnormal vital (NEWS2 >= 1)"]] as const).map(([k, l]) => (
                <tr key={k} className="border-t border-slate-100"><td className="px-2 py-1.5 font-semibold">{l}</td><Cell c={d.outcome.all[k].sensitivityForAdmission} /><Cell c={d.outcome.all[k].homeFlagged} /><Cell c={d.outcome.ambulanceArrivals[k].sensitivityForAdmission} /></tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            {([["bothFlag", "Both flagged"], ["nurseOnly", "Only the nurse"], ["relayOnly", "Only Relay"], ["neither", "Neither"]] as const).map(([k, l]) => (
              <div key={k} className="rounded-lg bg-slate-50 p-3"><div className="text-xs font-semibold text-slate-600">{l}</div><div className="text-lg font-extrabold">{d.outcome.agreement[k].admitted} / {d.outcome.agreement[k].n}</div><div className="text-[11px] text-slate-500">admitted</div></div>
            ))}
          </div>
          {d.outcome.secondReaderPostHoc && (
            <div className="mt-3 rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm">
              <b>Relay as a second reader (post hoc):</b> nurse alone caught {pct(d.outcome.secondReaderPostHoc.nurseAlone.admittedCaught)} of admitted patients; nurse <i>or</i> Relay caught {pct(d.outcome.secondReaderPostHoc.nurseOrRelay.admittedCaught)} {ci(d.outcome.secondReaderPostHoc.nurseOrRelay.admittedCaught)}. That is {d.outcome.secondReaderPostHoc.extraAdmittedCaught} more admitted patients, at the cost of flagging {d.outcome.secondReaderPostHoc.extraHomeFlagged} more who went home (sent-home flagged {pct(d.outcome.secondReaderPostHoc.nurseAlone.homeFlagged)} → {pct(d.outcome.secondReaderPostHoc.nurseOrRelay.homeFlagged)}). Analysis chosen after seeing the results.
            </div>
          )}
          <p className="mt-2 text-xs text-slate-500">{d.outcome.all.n} stays with a known outcome ({d.outcome.ambulanceArrivals.n} arrived by ambulance). Admission is an imperfect outcome: people are admitted for non-medical reasons too.</p>
        </Fold>
      )}

      <Fold title="Pre-hospital stress test" gist="What happens when one vital is removed or replaced with garbage: Relay never turns it into ROUTINE; simple scores often do.">
        <p className="mt-1 text-sm text-slate-700">{d.stress.description}</p>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-slate-500"><tr><th className="px-2 py-1">Perturbation</th><th className="px-2 py-1 text-right">Trials</th><th className="px-2 py-1 text-right">Relay: alarmed → ROUTINE</th><th className="px-2 py-1 text-right">NEWS2: alarmed → negative</th><th className="px-2 py-1 text-right">Shock Index: alarmed → negative</th></tr></thead>
          <tbody>
            {(["drop", "garbage"] as const).map((k) => (
              <tr key={k} className="border-t border-slate-100">
                <td className="px-2 py-1.5 font-semibold">{k === "drop" ? "Value missing" : "Value garbage"}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{d.stress[k].trials}</td>
                <td className="px-2 py-1.5 text-right font-bold tabular-nums">{d.stress[k].relayAlarmedToRoutine}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{d.stress[k].news2AlarmedToNegative}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{d.stress[k].siAlarmedToNegative}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-500">Zero for Relay is by design (a ROUTINE call needs complete core vitals), and unit tests check it. The point is the contrast: simple scores quietly turn a lost value into reassurance. {d.dataQuality.completeCoreCases} of {m.rowsEvaluated} stays had all four core vitals and were used in the stress test.</p>
      </Fold>

      <Fold title="Open the failures" gist="Every case where Relay missed, abstained or raised a false alarm, so each one can be checked.">
        <div className="mt-2 flex flex-wrap gap-2">
          {failureSets.map(([key, label, list]) => (
            <button key={key} onClick={() => setOpen(open === key ? null : key)} className={`rounded-md border px-3 py-1.5 text-left text-xs font-semibold ${open === key ? "border-sky-700 bg-sky-50" : "border-slate-300 hover:bg-slate-50"}`}>
              {label} <span className="text-slate-500">({list.length}{list.length >= 12 ? "+" : ""})</span>
            </button>
          ))}
        </div>
        {failureSets.filter(([k]) => k === open).map(([k, , list]) => (
          <ul key={k} className="mt-3 space-y-2 text-sm">
            {list.length === 0 && <li className="text-slate-600">None in this dataset.</li>}
            {list.map((c: any) => (
              <li key={c.stayId} className="rounded-md bg-slate-50 p-2">
                <div className="font-mono text-xs text-slate-500">stay {c.stayId} · nurse ESI {c.nurseEsi} · Relay {c.relayLevel}</div>
                <div>Complaint: {c.complaint || "none"}</div>
                <div className="text-xs text-slate-600">HR {c.vitals.hr ?? "?"}, RR {c.vitals.rr ?? "?"}, SpO2 {c.vitals.spo2 ?? "?"}, BP {c.vitals.sbp ?? "?"}/{c.vitals.dbp ?? "?"}, T {c.vitals.tempC ?? "?"}</div>
                {c.relayMissing.length > 0 && <div className="text-xs text-violet-800">Missing: {c.relayMissing.join(", ")}</div>}
              </li>
            ))}
          </ul>
        ))}
      </Fold>

      <Fold title="Terms and sources" gist="What each term and dataset means, and where it comes from.">
        <dl className="space-y-2 text-sm">
          {TERMS.map(([t, x]) => <div key={t}><dt className="font-semibold">{t}</dt><dd className="text-slate-700">{x}</dd></div>)}
        </dl>
      </Fold>

      <details className="rounded-xl border border-slate-300 bg-white p-4 text-sm text-slate-700">
        <summary className="cursor-pointer font-semibold">Limits of this evaluation</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>{m.rowsEvaluated} stays: intervals are wide, differences between methods are not proven.</li>
          <li>ED triage vitals, not ambulance vitals. Adults only. One US hospital. Reference is a nurse's judgement.</li>
          <li>Relay does not predict ESI levels. No consciousness field in this dataset.</li>
          <li>Relay got only vitals and a short nurse-written complaint, not the paramedic's observations (skin colour, sweating, work of breathing). The results may understate Relay in real use.</li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">Dataset SHA-256 <span className="font-mono">{m.datasetSha256.slice(0, 16)}…</span> · rules v{m.rulesVersion} · seed {m.seed}</p>
      </details>
    </div>
  );
}
