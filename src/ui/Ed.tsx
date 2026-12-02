import { useEffect, useState } from "react";
import type { Level } from "../engine/types";
import { LEVEL_STYLE } from "./levels";
import { store, useCases, type CaseRecord, type TranscriptRecord } from "./store";
import { sha256Hex } from "../engine/aifill";

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return now;
}
const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function Badge({ level, small }: { level: Level; small?: boolean }) {
  const s = LEVEL_STYLE[level];
  return <span className={`rounded-md font-extrabold ${s.bg} ${s.text} ${small ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-sm"}`}>{s.label}</span>;
}

function Words({ t }: { t: TranscriptRecord }) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { if (t.sha256) sha256Hex(t.text).then((h) => setOk(h === t.sha256)); }, [t]);
  return (
    <details className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm" open>
      <summary className="cursor-pointer text-xs font-bold text-slate-700">🔒 Paramedic's original words (locked, not editable)</summary>
      <p dir="auto" className="mt-1 whitespace-pre-wrap text-slate-800">{t.text}</p>
      <div className="mt-1 text-[11px] text-slate-500">
        {new Date(t.at).toLocaleTimeString()} · {t.by} · {t.source}
        {t.sha256 && <> · <span className="font-mono" title={t.sha256}>SHA-256 {t.sha256.slice(0, 12)}…</span> {ok === true ? <b className="text-emerald-700">✓ unchanged since locking</b> : ok === false ? <b className="text-red-700">✗ text does not match its fingerprint</b> : null}</>}
      </div>
    </details>
  );
}

function CardDetail({ rec }: { rec: CaseRecord }) {
  const { card } = rec;
  const a = card.assessment;
  const st = LEVEL_STYLE[a.level];
  const [overriding, setOverriding] = useState(false);
  const [lvl, setLvl] = useState<Level>("CRITICAL");
  const [note, setNote] = useState("");
  const log = (fn: (c: CaseRecord) => CaseRecord) => store.update(rec.id, fn);

  const confirm = () => log((c) => ({ ...c, status: "confirmed", audit: [...c.audit, { at: Date.now(), actor: "ED clinician", action: `Confirmed Relay level ${c.card.assessment.level}` }] }));
  const override = () => {
    if (!note.trim()) return;
    log((c) => ({ ...c, status: "overridden", overrideLevel: lvl, note, audit: [...c.audit, { at: Date.now(), actor: "ED clinician", action: `Overrode ${c.card.assessment.level} -> ${lvl}. Reason: ${note.trim()}` }] }));
    setOverriding(false);
  };

  const Row = ({ k, l, v }: { k: string; l: string; v: string }) => (
    <div className="grid grid-cols-[96px_1fr] gap-2 border-b border-slate-100 py-1.5 text-sm"><dt><span className="font-extrabold text-sky-800">{k}</span> <span className="text-[11px] text-slate-500">{l}</span></dt><dd className="text-slate-800">{v}</dd></div>
  );

  return (
    <div className="space-y-3">
      <div className={`rounded-xl border-2 ${st.ring} p-3`}>
        <div className="flex flex-wrap items-center gap-2"><Badge level={a.level} /><span className="text-xs text-slate-600">{st.sub}</span></div>
        <ul className="mt-2 space-y-0.5 text-sm">
          {a.reasons.map((r) => <li key={r.ruleId}><span className="font-mono text-[11px] text-slate-500">{r.ruleId}</span> {r.text}</li>)}
          {a.missing.length > 0 && <li className="font-semibold text-violet-800">Missing or unusable: {a.missing.join(", ")}</li>}
          {a.dataQualityFlags.map((n, i) => <li key={i} className="text-violet-800">⚠ {n}</li>)}
          {a.notes.map((n, i) => <li key={i} className="text-slate-600">{n}</li>)}
        </ul>
        <div className="mt-1 text-[11px] text-slate-500">Rules v{a.rulesVersion}. Screening aid only, not a diagnosis and not an ESI score.</div>
      </div>

      <dl>
        <Row k="I" l="ID" v={card.imist.I} />
        <Row k="M" l="Mechanism" v={card.imist.M} />
        <Row k="I" l="Injuries" v={card.imist.I2} />
        <Row k="S" l="Signs" v={card.imist.S} />
        <Row k="T" l="Treatment" v={card.imist.T} />
        <Row k="A" l="Allergies" v={card.ambo.A} />
        <Row k="M" l="Meds" v={card.ambo.M} />
        <Row k="B" l="Background" v={card.ambo.B} />
        <Row k="O" l="Other" v={card.ambo.O} />
      </dl>
      {rec.edits && rec.edits.length > 0 && (
        <div className="rounded-lg border border-violet-300 bg-violet-50 p-2 text-xs text-violet-900">
          <div className="font-bold">✎ Changed by hand after automatic filling ({rec.edits.length})</div>
          <ul className="mt-0.5 space-y-0.5">{rec.edits.map((e, i) => <li key={i}>{e.field}: {e.filledBy} filled "{e.from || "(empty)"}" → paramedic set "{e.to || "(empty)"}" · {new Date(e.at).toLocaleTimeString()}</li>)}</ul>
        </div>
      )}
      {rec.transcript && <Words t={rec.transcript} />}
      <div className="text-[11px] text-slate-500">IMIST-AMBO handover{rec.paramedic ? `, sent by ${rec.paramedic}` : ""}. {card.redactionSummary}</div>

      <div className="rounded-lg bg-slate-50 p-3">
        {rec.status === "incoming" && !overriding && (
          <div className="flex flex-wrap gap-2">
            <button onClick={confirm} className="rounded-md bg-emerald-700 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-800">Clinician confirm</button>
            <button onClick={() => setOverriding(true)} className="rounded-md border border-slate-400 bg-white px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-100">Override</button>
          </div>
        )}
        {overriding && (
          <div className="space-y-2">
            <select aria-label="Override level" className="w-full rounded-md border border-slate-300 bg-white p-1.5 text-sm" value={lvl} onChange={(e) => setLvl(e.target.value as Level)}>
              <option value="CRITICAL">CRITICAL</option><option value="ELEVATED">ELEVATED</option><option value="ROUTINE">NO HIGH-ACUITY SIGNAL</option>
            </select>
            <textarea aria-label="Override reason" className="w-full rounded-md border border-slate-300 bg-white p-1.5 text-sm" rows={2} placeholder="Reason is required" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex gap-2">
              <button disabled={!note.trim()} onClick={override} className="rounded-md bg-slate-900 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">Save override</button>
              <button onClick={() => setOverriding(false)} className="rounded-md px-3 py-2 text-sm text-slate-600">Cancel</button>
            </div>
          </div>
        )}
        {rec.status !== "incoming" && <div className="text-sm font-semibold text-slate-800">{rec.status === "confirmed" ? "Confirmed by ED clinician" : `Overridden to ${rec.overrideLevel}: ${rec.note}`}</div>}
        <ol className="mt-2 space-y-0.5 text-[11px] text-slate-500">
          {rec.audit.map((e, i) => <li key={i}>{new Date(e.at).toLocaleTimeString()} · {e.actor}: {e.action}</li>)}
        </ol>
      </div>
    </div>
  );
}

export function EdPanel() {
  const cases = useCases();
  const now = useNow();
  const [sel, setSel] = useState<string | null>(null);
  const current = cases.find((c) => c.id === sel) ?? cases[0];

  return (
    <section aria-label="Hospital emergency department panel" className="rounded-2xl border border-slate-300 bg-white shadow-sm">
      <header className="flex items-center justify-between rounded-t-2xl bg-[#14532d] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2"><span aria-hidden>🏥</span><h2 className="text-sm font-bold tracking-wide">HOSPITAL · ED Triage Board</h2></div>
        <span className="text-xs text-emerald-100">Step 2 of 2: receive and decide</span>
      </header>
      <div className="p-4">
        {cases.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
            No incoming patients. Load a scenario on the ambulance side and press send.
          </div>
        ) : (
          <div className="space-y-4">
            <ul className="space-y-1.5" aria-label="Incoming patients">
              {cases.map((c) => {
                const arriveAt = c.card.createdAt + (c.card.etaMinutes ?? 0) * 60000;
                const left = arriveAt - now;
                return (
                  <li key={c.id}>
                    <button onClick={() => setSel(c.id)} className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm ${current?.id === c.id ? "border-sky-600 bg-sky-50" : "border-slate-200 hover:bg-slate-50"}`}>
                      <span className="flex items-center gap-2"><Badge level={c.card.assessment.level} small /><span className="font-mono text-xs">{c.id}</span></span>
                      <span className="text-xs text-slate-600">
                        {c.card.etaMinutes === undefined ? "ETA ?" : left > 0 ? `arrives in ${mmss(left)}` : "arrived"}
                        {c.status !== "incoming" && " · " + c.status}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {current && <CardDetail key={current.id + current.status} rec={current} />}
            <button onClick={() => { if (confirm("Remove all demo cases?")) store.clear(); }} className="text-xs text-slate-500 underline">Clear demo cases</button>
          </div>
        )}
      </div>
    </section>
  );
}
