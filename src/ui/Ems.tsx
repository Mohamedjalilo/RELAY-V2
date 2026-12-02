import { useMemo, useRef, useState } from "react";
import { buildCard, type HandoffForm } from "../engine/handoff";
import { assess } from "../engine/rules";
import { redact } from "../engine/redact";
import type { Avpu } from "../engine/types";
import { LEVEL_STYLE } from "./levels";
import { EMPTY_FORM, PRESETS } from "./presets";
import { store } from "./store";

const num = (s: string): number | undefined => (s.trim() === "" ? undefined : Number(s));
const show = (n: number | undefined) => (n === undefined || Number.isNaN(n) ? "" : String(n));

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`block text-xs font-semibold text-slate-600 ${wide ? "col-span-2" : ""}`}>
      {label}
      <div className="mt-1 font-normal">{children}</div>
    </label>
  );
}
const input = "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400";

export function EmsPanel() {
  const [form, setForm] = useState<HandoffForm>(EMPTY_FORM);
  const [sentId, setSentId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speechLang, setSpeechLang] = useState<"en-US" | "ar-EG">("en-US");
  const recRef = useRef<any>(null);

  const set = <K extends keyof HandoffForm>(k: K, v: HandoffForm[K]) => { setSentId(null); setForm((f) => ({ ...f, [k]: v })); };
  const setV = (k: string, v: number | string | undefined) => { setSentId(null); setForm((f) => ({ ...f, vitals: { ...f.vitals, [k]: v } })); };

  const live = useMemo(() => assess({ ageYears: form.ageYears, sex: form.sex, vitals: form.vitals, complaint: redact(form.complaint + " " + form.findings).text }), [form]);
  const st = LEVEL_STYLE[live.level];
  const hasName = /\bname\b|اسم/i.test(form.complaint + form.findings + form.other);

  const SR = (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;
  const toggleMic = () => {
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SR();
    rec.lang = speechLang; rec.interimResults = false; rec.continuous = false;
    rec.onresult = (e: any) => set("complaint", (form.complaint ? form.complaint + " " : "") + e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec; setListening(true); rec.start();
  };

  const send = () => {
    const card = buildCard(form);
    store.add({ id: card.id, card, status: "incoming", audit: [{ at: Date.now(), actor: "Paramedic", action: "Reviewed and sent handover" }] });
    setSentId(card.id);
  };

  return (
    <section aria-label="Ambulance paramedic panel" className="rounded-2xl border border-slate-300 bg-white shadow-sm">
      <header className="flex items-center justify-between rounded-t-2xl bg-[#0b2a4a] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2"><span aria-hidden>🚑</span><h2 className="text-sm font-bold tracking-wide">AMBULANCE · Paramedic</h2></div>
        <span className="text-xs text-sky-200">Step 1 of 2: enter, review, send</span>
      </header>
      <div className="space-y-4 p-4">
        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600">Load a published scenario (one click)</div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} title={p.hint} onClick={() => { setSentId(null); setForm(p.form); }}
                className="rounded-full border border-sky-300 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-100">
                {p.title}
              </button>
            ))}
            <button onClick={() => { setSentId(null); setForm(EMPTY_FORM); }} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50">Clear</button>
          </div>
        </div>

        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          There is no name field on purpose. Do not type the patient's name, national ID or phone. Pattern-based scrubbing removes IDs and phones but cannot find a bare name.
        </div>

        <div className="grid grid-cols-4 gap-3">
          <Field label="Age (years)"><input className={input} inputMode="numeric" value={show(form.ageYears)} onChange={(e) => set("ageYears", num(e.target.value))} /></Field>
          <Field label="Sex">
            <select className={input} value={form.sex} onChange={(e) => set("sex", e.target.value as any)}>
              <option value="U">Not reported</option><option value="M">Male</option><option value="F">Female</option>
            </select>
          </Field>
          <Field label="ETA (min)"><input className={input} inputMode="numeric" value={show(form.etaMinutes)} onChange={(e) => set("etaMinutes", num(e.target.value))} /></Field>
          <Field label="AVPU">
            <select className={input} value={form.vitals.avpu ?? ""} onChange={(e) => setV("avpu", (e.target.value || undefined) as Avpu | undefined)}>
              <option value="">Not assessed</option><option value="A">A alert</option><option value="V">V voice</option><option value="P">P pain</option><option value="U">U unresponsive</option>
            </select>
          </Field>
          {([["hr", "HR /min"], ["rr", "RR /min"], ["spo2", "SpO2 %"], ["sbp", "SBP mmHg"], ["dbp", "DBP mmHg"], ["tempC", "Temp °C"], ["gcs", "GCS 3-15"]] as const).map(([k, l]) => (
            <Field key={k} label={l}><input className={input} inputMode="decimal" value={show((form.vitals as any)[k])} onChange={(e) => setV(k, num(e.target.value))} /></Field>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field wide label="Mechanism / complaint">
            <div className="flex gap-2">
              <textarea className={input + " min-h-[52px]"} value={form.complaint} onChange={(e) => set("complaint", e.target.value)} placeholder="What happened, in the paramedic's words" />
              {SR && (
                <div className="flex w-24 shrink-0 flex-col gap-1">
                  <button type="button" onClick={toggleMic} aria-pressed={listening} className={`rounded-md px-2 py-1.5 text-xs font-bold ${listening ? "bg-red-600 text-white" : "bg-slate-800 text-white"}`}>{listening ? "Stop" : "🎙 Dictate"}</button>
                  <select aria-label="Dictation language" className="rounded-md border border-slate-300 text-xs" value={speechLang} onChange={(e) => setSpeechLang(e.target.value as any)}>
                    <option value="en-US">English</option><option value="ar-EG">عربي</option>
                  </select>
                </div>
              )}
            </div>
            {SR && <div className="mt-1 text-[11px] text-slate-500">Dictation uses the browser's speech service, which may send audio to its vendor. Optional.</div>}
          </Field>
          <Field wide label="Injuries / illness findings"><textarea className={input} rows={2} value={form.findings} onChange={(e) => set("findings", e.target.value)} /></Field>
          <Field label="Treatment given"><textarea className={input} rows={2} value={form.treatment} onChange={(e) => set("treatment", e.target.value)} /></Field>
          <Field label="Allergies"><textarea className={input} rows={2} value={form.allergies} onChange={(e) => set("allergies", e.target.value)} /></Field>
          <Field label="Medications"><textarea className={input} rows={2} value={form.medications} onChange={(e) => set("medications", e.target.value)} /></Field>
          <Field label="Background"><textarea className={input} rows={2} value={form.background} onChange={(e) => set("background", e.target.value)} /></Field>
          <Field wide label="Other"><input className={input} value={form.other} onChange={(e) => set("other", e.target.value)} /></Field>
        </div>
        {hasName && <div className="text-xs font-semibold text-red-700">The text mentions a name. Remove it before sending.</div>}

        <div className={`rounded-xl border-2 ${st.ring} p-3`} aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-2.5 py-1 text-sm font-extrabold ${st.bg} ${st.text}`}>{st.label}</span>
            <span className="text-xs text-slate-600">{st.sub}</span>
          </div>
          <ul className="mt-2 space-y-0.5 text-sm text-slate-800">
            {live.reasons.map((r) => <li key={r.ruleId}>• {r.text}</li>)}
            {live.notes.map((n, i) => <li key={i} className="text-slate-600">{n}</li>)}
            {live.dataQualityFlags.map((n, i) => <li key={i} className="text-violet-800">⚠ {n}</li>)}
          </ul>
        </div>

        <button onClick={send} className="w-full rounded-lg bg-sky-700 py-2.5 text-sm font-bold text-white hover:bg-sky-800">
          I reviewed this. Send handover to the ED
        </button>
        {sentId && <div className="rounded-md bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900" role="status">Sent as {sentId}. It now appears on the hospital screen.</div>}
      </div>
    </section>
  );
}
