import { useEffect, useRef, useState } from "react";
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

const effLevel = (c: CaseRecord): Level => c.overrideLevel ?? c.card.assessment.level;
const arriveAt = (c: CaseRecord) => (c.card.etaMinutes === undefined ? undefined : c.card.createdAt + c.card.etaMinutes * 60000);
/** Green while there is time, amber under 5 minutes, red in the last 2 minutes. */
function etaTone(left: number | undefined) {
  if (left === undefined) return { cls: "bg-slate-100 text-slate-700", label: "ETA not given" };
  if (left <= 0) return { cls: "bg-slate-800 text-white", label: "Arrived" };
  if (left <= 120000) return { cls: "animate-pulse bg-red-600 text-white", label: mmss(left) };
  if (left <= 300000) return { cls: "bg-amber-400 text-slate-900", label: mmss(left) };
  return { cls: "bg-emerald-600 text-white", label: mmss(left) };
}

/** Short two-tone alert made with Web Audio (no sound file). Browsers allow it only after a click on the page. */
let audio: AudioContext | null = null;
function beep() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const t0 = audio.currentTime;
    [0, 0.28, 0.56].forEach((d, i) => {
      const o = audio!.createOscillator(); const g = audio!.createGain();
      o.type = "square"; o.frequency.value = i % 2 ? 660 : 880;
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.15, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.22);
      o.connect(g).connect(audio!.destination); o.start(t0 + d); o.stop(t0 + d + 0.24);
    });
  } catch { /* no audio available */ }
}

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

function CardDetail({ rec, now }: { rec: CaseRecord; now: number }) {
  const { card } = rec;
  const at = arriveAt(rec);
  const tone = etaTone(at === undefined ? undefined : at - now);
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
      <div className={`flex items-center justify-between rounded-xl px-4 py-3 ${tone.cls}`} aria-label="Time to arrival">
        <span className="text-sm font-bold uppercase tracking-wide">{at !== undefined && at > now ? "Arrives in" : ""}</span>
        <span className="font-mono text-4xl font-extrabold tabular-nums sm:text-5xl">{tone.label}</span>
      </div>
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
  const [sound, setSound] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const alerts = cases.filter((c) => effLevel(c) === "CRITICAL" && (arriveAt(c) ?? Infinity) > now - 10 * 60000);
  useEffect(() => {
    // Sound once for each CRITICAL case that arrives while this screen is open (not for cases already there).
    const crit = cases.filter((c) => effLevel(c) === "CRITICAL").map((c) => c.id);
    if (!seen.current) { seen.current = new Set(crit); return; }
    const fresh = crit.filter((id) => !seen.current!.has(id));
    fresh.forEach((id) => seen.current!.add(id));
    if (fresh.length) { setSel(fresh[0]); if (sound) beep(); }
  }, [cases, sound]);
  const activate = (id: string) => store.update(id, (c) => ({
    ...c, resus: { at: Date.now(), by: "ED clinician" },
    audit: [...c.audit, { at: Date.now(), actor: "ED clinician", action: "Activated resus team (demo: no one was called)" }],
  }));

  return (
    <section aria-label="Hospital emergency department panel" className="rounded-2xl border border-slate-300 bg-white shadow-sm">
      <header className="flex items-center justify-between rounded-t-2xl bg-[#14532d] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2"><span aria-hidden>🏥</span><h2 className="text-sm font-bold tracking-wide">HOSPITAL · ED Triage Board</h2></div>
        <span className="flex items-center gap-2 text-xs text-emerald-100">
          <button onClick={() => { const on = !sound; setSound(on); if (on) beep(); }} aria-pressed={sound} className="rounded border border-emerald-200/50 px-1.5 py-0.5 hover:bg-white/10">{sound ? "🔔 Alert sound on" : "🔕 Turn on alert sound"}</button>
        </span>
      </header>
      <div className="space-y-3 p-4">
        {alerts.map((c) => {
          const at = arriveAt(c);
          const left = at === undefined ? undefined : at - now;
          return (
            <div key={c.id} role="alert" className={`rounded-xl border-2 p-3 ${c.resus ? "border-red-300 bg-red-50 text-red-900" : "border-red-700 bg-red-600 text-white shadow-lg"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button onClick={() => setSel(c.id)} className="text-left">
                  <div className="text-lg font-extrabold">🚨 CRITICAL patient incoming</div>
                  <div className="text-sm font-semibold opacity-90">
                    {c.card.imist.I.replace(c.id + ", ", "")} · {left === undefined ? "ETA not given" : left > 0 ? `arrives in ${mmss(left)}` : "arrived"} · {c.card.assessment.reasons.slice(0, 2).map((r) => r.text).join("; ")}
                  </div>
                </button>
                {c.resus
                  ? <span className="rounded-lg bg-white px-3 py-2 text-sm font-extrabold text-red-800">✓ Resus team activated {new Date(c.resus.at).toLocaleTimeString()}</span>
                  : <button onClick={() => activate(c.id)} className="rounded-lg bg-white px-4 py-2.5 text-base font-extrabold text-red-700 hover:bg-red-50">Activate resus team</button>}
              </div>
              {!c.resus && <div className="mt-1 text-[11px] opacity-80">Demo: this button calls no one. It records who decided and when; a real deployment would page the team.</div>}
            </div>
          );
        })}
        {cases.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
            No incoming patients. Load a scenario on the ambulance side and press send.
          </div>
        ) : (
          <div className="space-y-4">
            <ul className="space-y-1.5" aria-label="Incoming patients">
              {cases.map((c) => {
                const at = arriveAt(c);
                const tone = etaTone(at === undefined ? undefined : at - now);
                return (
                  <li key={c.id}>
                    <button onClick={() => setSel(c.id)} className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm ${current?.id === c.id ? "border-sky-600 bg-sky-50" : "border-slate-200 hover:bg-slate-50"}`}>
                      <span className="flex items-center gap-2"><Badge level={effLevel(c)} small /><span className="font-mono text-xs">{c.id}</span></span>
                      <span className="flex items-center gap-1.5 text-xs text-slate-600">
                        {c.status !== "incoming" && c.status}
                        {c.resus && <span title="Resus team activated">🚨</span>}
                        <span className={`rounded px-1.5 py-0.5 font-mono font-bold tabular-nums ${tone.cls}`}>{tone.label}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {current && <CardDetail key={current.id + current.status} rec={current} now={now} />}
            <button onClick={() => { if (confirm("Remove all demo cases?")) store.clear(); }} className="text-xs text-slate-500 underline">Clear demo cases</button>
          </div>
        )}
      </div>
    </section>
  );
}
