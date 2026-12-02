import { useEffect, useState } from "react";
import { sha256Hex } from "../engine/aifill";
import { parseHandoverSet } from "../eval/handoverset";
import testSet from "../../data/handover_test.txt?raw";

type CI = { p: number | null; lo: number | null; hi: number | null };
const pct = (c?: CI) => (!c || c.p === null ? "n/a" : `${(c.p * 100).toFixed(1)}%`);
const ci = (c?: CI) => (!c || c.p === null ? "" : `(${(c.lo! * 100).toFixed(0)}-${(c.hi! * 100).toFixed(0)})`);

/** Results card: rules vs AI on the clinician-reviewed handover test set (public/handover_results.json). */
export function HandoverResults() {
  const [d, setD] = useState<any>(null);
  useEffect(() => { fetch(`${import.meta.env.BASE_URL}handover_results.json`).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => setD(null)); }, []);
  if (!d) return <div className="rounded-xl border border-slate-300 bg-white p-5"><h2 className="text-lg font-bold">Handover test</h2><p className="text-sm text-slate-600">Results not published yet.</p><AiCollector /></div>;
  const rows: [string, string][] = [["captured", "Captured correctly"], ["wrongValue", "Wrong value"], ["missed", "Missed"], ["invented", "Invented (filled but not said)"]];
  const methods = [d.rules, d.ai].filter(Boolean);
  return (
    <div className="rounded-xl border border-slate-300 bg-white p-5">
      <h2 className="text-lg font-bold">Handover test: does what was said reach the ED card?</h2>
      <p className="mt-1 text-sm text-slate-700">
        {d.meta.cases} spoken-style handovers (English and Egyptian Arabic, number words, corrections, Fahrenheit, missing items). {d.meta.note}
        {" "}Percentages are of fields actually said ({d.rules.fieldsStated}); "invented" is of fields not said. 95% Wilson intervals.
      </p>
      <table className="mt-3 w-full text-sm">
        <thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-1">Field outcome</th>{methods.map((m: any) => <th key={m.method} className="px-2 text-right">{m.method}</th>)}</tr></thead>
        <tbody>
          {rows.map(([k, l]) => (
            <tr key={k} className="border-b border-slate-100"><td className="py-1.5">{l}</td>
              {methods.map((m: any) => <td key={m.method} className="px-2 text-right tabular-nums">{pct(m[k])} <span className="text-[11px] text-slate-500">{ci(m[k])}</span></td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {d.ai && <p className="mt-2 text-[11px] text-slate-500">AI answers collected once from the live server (prompt {d.meta.ai.promptVersion}, models {String(d.meta.ai.models ?? "")}, {d.meta.ai.collectedAt}) and committed as data/handover_ai_cache.json, so this table re-scores offline. {d.meta.ai.rejectedByChecks} AI proposals were blocked by the acceptance checks before scoring.</p>}
      <details className="mt-2 text-xs"><summary className="cursor-pointer font-semibold">Every error</summary>
        {methods.map((m: any) => (
          <div key={m.method} className="mt-2"><b>{m.method}</b>
            <ul className="mt-1 space-y-0.5 font-mono text-[11px]">{m.errors.map((e: any, i: number) => <li key={i}>case {e.case} · {e.field} · {e.kind} · expected {String(e.expected)} · got {String(e.got)}</li>)}</ul>
          </div>
        ))}
      </details>
      <AiCollector />
    </div>
  );
}

/**
 * Maintainer tool: runs the live AI once on every test case and downloads the answers as data/handover_ai_cache.json.
 * Spaced 6 s apart to stay under the free-tier rate limit. The result is committed so anyone can re-score it offline.
 */
export function AiCollector() {
  const [st, setSt] = useState("");
  const run = async () => {
    const cases = parseHandoverSet(testSet);
    const API = (import.meta.env.VITE_TRANSCRIBE_URL as string | undefined) ?? "/api/transcribe";
    const out: any = { promptVersion: "", models: [] as string[], collectedAt: new Date().toISOString(), datasetSha256: await sha256Hex(testSet), cases: {} };
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      setSt(`Case ${i + 1} of ${cases.length}…`);
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "text", transcript: c.transcript, lang: /[؀-ۿ]/.test(c.transcript) ? "ar" : "en" }) });
          const j = await r.json();
          if (j.ok) { out.cases[c.id] = { fields: j.fields, model: j.model }; out.promptVersion = j.promptVersion; if (!out.models.includes(j.model)) out.models.push(j.model); break; }
          out.cases[c.id] = { error: j.error };
        } catch (e: any) { out.cases[c.id] = { error: String(e?.message ?? e) }; }
        await new Promise((res) => setTimeout(res, 8000));
      }
      await new Promise((res) => setTimeout(res, 6000));
    }
    (window as any).__relayAiCache = out;
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "handover_ai_cache.json"; a.click();
    setSt(`Done: ${Object.values(out.cases).filter((x: any) => x.fields).length} of ${cases.length} answered. File downloaded.`);
  };
  return (
    <details className="mt-3 text-xs text-slate-600"><summary className="cursor-pointer">Maintainer: collect AI answers for the test set (about 3 minutes, uses the live server)</summary>
      <button onClick={run} disabled={!!st && !st.startsWith("Done")} className="mt-2 rounded-md bg-slate-800 px-3 py-1.5 font-bold text-white disabled:opacity-50">Run AI on all test cases</button>
      <span className="ms-2">{st}</span>
    </details>
  );
}
