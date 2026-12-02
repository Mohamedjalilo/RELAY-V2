import { useEffect, useState } from "react";
import { HandoverResults } from "./Handover";

type CI = { p: number | null; lo: number | null; hi: number | null };
const pct = (c: CI) => (c.p === null ? "n/a" : `${(c.p * 100).toFixed(1)}%`);
const ci = (c: CI) => (c.p === null ? "" : `(${(c.lo! * 100).toFixed(0)}-${(c.hi! * 100).toFixed(0)})`);

function Cell({ c }: { c: CI }) {
  return <td className="px-2 py-1.5 text-right tabular-nums">{pct(c)} <span className="text-[11px] text-slate-500">{ci(c)}</span></td>;
}

export function EvalPanel() {
  const [d, setD] = useState<any>(null);
  const [state, setState] = useState<"loading" | "missing" | "ok">("loading");
  const [open, setOpen] = useState<string | null>(null);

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

      <HandoverResults />

      <div className="rounded-xl border border-slate-300 bg-white p-5">
        <h2 className="text-lg font-bold">What was measured</h2>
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
      </div>

      {esi.ch10 && (
        <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white p-5">
          <h2 className="text-lg font-bold">ESI handbook cases (with paramedic-style observations)</h2>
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
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white p-5">
        <h2 className="text-lg font-bold">Comparison</h2>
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
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white p-5">
        <h2 className="text-lg font-bold">Nurse ESI vs Relay level</h2>
        <table className="mt-2 w-full text-sm">
          <thead className="text-left text-xs text-slate-500"><tr><th className="px-2 py-1"> </th>{["CRITICAL", "ELEVATED", "ROUTINE", "INSUFFICIENT_DATA"].map((h) => <th key={h} className="px-2 py-1 text-right">{h.replace("_", " ")}</th>)}</tr></thead>
          <tbody>
            {Object.entries(d.confusionNurseEsiByRelayLevel).map(([k, row]: any) => (
              <tr key={k} className="border-t border-slate-100"><td className="px-2 py-1.5 font-semibold">{k}</td>{["CRITICAL", "ELEVATED", "ROUTINE", "INSUFFICIENT_DATA"].map((h) => <td key={h} className="px-2 py-1.5 text-right tabular-nums">{row[h]}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>

      {d.outcome && (
        <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white p-5">
          <h2 className="text-lg font-bold">Nurse, Relay, and what actually happened</h2>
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
        </div>
      )}

      <div className="rounded-xl border border-slate-300 bg-white p-5">
        <h2 className="text-lg font-bold">Pre-hospital stress test</h2>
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
      </div>

      <div className="rounded-xl border border-slate-300 bg-white p-5">
        <h2 className="text-lg font-bold">Open the failures</h2>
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
      </div>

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
