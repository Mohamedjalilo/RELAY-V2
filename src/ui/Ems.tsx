import { useEffect, useMemo, useRef, useState } from "react";
import { buildCard, type HandoffForm } from "../engine/handoff";
import { assess } from "../engine/rules";
import { extractFromTranscript, SAMPLE_TRANSCRIPTS, type Extracted } from "../engine/extract";
import { redact } from "../engine/redact";
import type { Avpu } from "../engine/types";
import { LEVEL_STYLE } from "./levels";
import { EMPTY_FORM, PRESETS } from "./presets";
import { store } from "./store";
import { signIn } from "./auth";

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
  // Starts signed in as the demo paramedic so the form is visible at once; "Sign out" shows the sign-in screen.
  const [medic, setMedic] = useState<{ code: string; name: string } | null>(() => signIn("EMS001", "2580"));
  const [code, setCode] = useState("EMS001");
  const [pin, setPin] = useState("2580");
  const [loginErr, setLoginErr] = useState("");
  const [listening, setListening] = useState(false);
  const [speechLang, setSpeechLang] = useState<"en-US" | "ar-EG">("en-US");
  const [transcript, setTranscript] = useState("");
  const [micMsg, setMicMsg] = useState("");
  const [auto, setAuto] = useState<Set<string>>(new Set());
  const [hits, setHits] = useState<Extracted["hits"]>([]);
  const recRef = useRef<any>(null);
  const mediaRef = useRef<{ rec: MediaRecorder; stream: MediaStream; chunks: Blob[] } | null>(null);
  const [serverStt, setServerStt] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const STT_URL = (import.meta.env.VITE_TRANSCRIBE_URL as string | undefined) ?? "/api/transcribe";
  useEffect(() => {
    // Cloud transcription is used only when the server reports it is configured. Otherwise we fall back to the browser's own engine.
    fetch(STT_URL).then((r) => (r.ok ? r.json() : null)).then((j) => setServerStt(Boolean(j?.ok && j?.configured))).catch(() => setServerStt(false));
  }, [STT_URL]);

  const unauto = (k: string) => setAuto((a) => { if (!a.has(k)) return a; const n = new Set(a); n.delete(k); return n; });
  const set = <K extends keyof HandoffForm>(k: K, v: HandoffForm[K]) => { setSentId(null); unauto(k as string); setForm((f) => ({ ...f, [k]: v })); };
  const setV = (k: string, v: number | string | undefined) => { setSentId(null); unauto(k); setForm((f) => ({ ...f, vitals: { ...f.vitals, [k]: v } })); };

  const fillFrom = (text: string) => {
    const x = extractFromTranscript(text);
    const keys = new Set<string>();
    setSentId(null);
    // A new transcript is a new patient: start from an empty form so nothing carries over from the previous one.
    setForm(() => {
      const v: HandoffForm["vitals"] = {};
      const nf: HandoffForm = { ...EMPTY_FORM, vitals: v };
      for (const k of ["hr", "rr", "spo2", "sbp", "dbp", "tempC", "gcs", "avpu"] as const) if (x[k] !== undefined) { (v as any)[k] = x[k]; keys.add(k); }
      if (x.ageYears !== undefined) { nf.ageYears = x.ageYears; keys.add("ageYears"); }
      if (x.sex) { nf.sex = x.sex; keys.add("sex"); }
      if (x.etaMinutes !== undefined) { nf.etaMinutes = x.etaMinutes; keys.add("etaMinutes"); }
      if (x.allergies) { nf.allergies = x.allergies; keys.add("allergies"); }
      if (x.medications) { nf.medications = x.medications; keys.add("medications"); }
      if (x.complaint) { nf.complaint = x.complaint; keys.add("complaint"); }
      return nf;
    });
    setAuto(keys);
    setHits(x.hits);
  };
  const tag = (k: string) => (auto.has(k) ? " !border-amber-500 !bg-amber-50" : "");

  const live = useMemo(() => assess({ ageYears: form.ageYears, sex: form.sex, vitals: form.vitals, complaint: redact(form.complaint + " " + form.findings).text }), [form]);
  const st = LEVEL_STYLE[live.level];
  const hasName = /\bname\b|اسم/i.test(form.complaint + form.findings + form.other);

  const SR = (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;
  const toggleMic = async () => {
    setMicMsg("");
    if (listening) { if (serverStt) mediaRef.current?.rec.stop(); else recRef.current?.stop(); return; }
    if (serverStt) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        const rec = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          setListening(false); setTranscribing(true);
          try {
            const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
            const b64 = await new Promise<string>((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1] ?? ""); fr.readAsDataURL(blob); });
            const r = await fetch(STT_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ audio_b64: b64, mime_type: (rec.mimeType || "audio/webm").split(";")[0], lang: speechLang === "ar-EG" ? "ar" : "en" }) });
            const j = await r.json();
            if (j.ok) { setTranscript(j.transcript); if (j.transcript) fillFrom(j.transcript); else setMicMsg("No speech detected. Try again closer to the microphone."); }
            else setMicMsg(j.error || "Transcription failed. Type or paste the transcript, or use a sample.");
          } catch { setMicMsg("Transcription failed. Type or paste the transcript, or use a sample."); }
          setTranscribing(false);
        };
        mediaRef.current = { rec, stream, chunks };
        rec.start(); setListening(true);
        setTimeout(() => rec.state === "recording" && rec.stop(), 55000); // keep clips short
      } catch { setMicMsg("Microphone is blocked or missing. Type or paste the transcript, or use a sample."); }
      return;
    }
    try {
      const rec = new SR();
      rec.lang = speechLang; rec.interimResults = false; rec.continuous = true;
      rec.onresult = (e: any) => {
        let t = "";
        for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript + " ";
        setTranscript(t.trim());
      };
      rec.onend = () => setListening(false);
      rec.onerror = (e: any) => { setListening(false); setMicMsg(e.error === "not-allowed" || e.error === "service-not-allowed" ? "Microphone is blocked here. Type or paste the transcript, or use a sample." : `Dictation error: ${e.error}`); };
      recRef.current = rec; setListening(true); rec.start();
    } catch { setMicMsg("Dictation is not available here. Type or paste the transcript, or use a sample."); }
  };

  const send = () => {
    const card = buildCard(form);
    store.add({ id: card.id, card, paramedic: medic?.name, status: "incoming", audit: [{ at: Date.now(), actor: medic?.name ?? "Paramedic", action: "Reviewed and sent handover" }] });
    setSentId(card.id);
  };

  if (!medic)
    return (
      <section aria-label="Paramedic sign-in" className="rounded-2xl border border-slate-300 bg-white shadow-sm">
        <header className="flex items-center justify-between rounded-t-2xl bg-[#0b2a4a] px-4 py-2.5 text-white">
          <div className="flex items-center gap-2"><span aria-hidden>🚑</span><h2 className="text-sm font-bold tracking-wide">AMBULANCE · Paramedic sign-in</h2></div>
        </header>
        <form className="mx-auto max-w-sm space-y-3 p-6" onSubmit={(e) => { e.preventDefault(); const u = signIn(code, pin); if (u) { setMedic(u); setLoginErr(""); } else setLoginErr("Wrong code or PIN."); }}>
          <label className="block text-xs font-semibold text-slate-600">Paramedic code<input className={input + " mt-1"} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></label>
          <label className="block text-xs font-semibold text-slate-600">PIN<input className={input + " mt-1"} type="password" value={pin} onChange={(e) => setPin(e.target.value)} /></label>
          {loginErr && <div className="text-xs font-semibold text-red-700">{loginErr}</div>}
          <button className="w-full rounded-lg bg-sky-700 py-2.5 text-sm font-bold text-white hover:bg-sky-800">Sign in</button>
          <p className="text-[11px] text-slate-500">Demo sign-in with the codes prefilled (EMS001 / 2580). Not real security: it only records who sent each handover.</p>
        </form>
      </section>
    );

  return (
    <section aria-label="Ambulance paramedic panel" className="rounded-2xl border border-slate-300 bg-white shadow-sm">
      <header className="flex items-center justify-between rounded-t-2xl bg-[#0b2a4a] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2"><span aria-hidden>🚑</span><h2 className="text-sm font-bold tracking-wide">AMBULANCE · Paramedic</h2></div>
        <span className="flex items-center gap-2 text-xs text-sky-200">{medic.name}<button onClick={() => setMedic(null)} className="rounded border border-sky-300/50 px-1.5 py-0.5 text-[11px] hover:bg-white/10">Sign out</button></span>
      </header>
      <div className="space-y-4 p-4">
        <div className="rounded-xl border border-sky-300 bg-sky-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold text-sky-900">🎙 Voice handover → fields</div>
            <div className="flex items-center gap-1.5">
              {(SR || serverStt) && (
                <>
                  <select aria-label="Dictation language" className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs" value={speechLang} onChange={(e) => setSpeechLang(e.target.value as any)}>
                    <option value="en-US">English</option><option value="ar-EG">عربي (مصري)</option>
                  </select>
                  <button type="button" onClick={toggleMic} aria-pressed={listening} className={`rounded-md px-3 py-1.5 text-xs font-bold ${listening ? "bg-red-600 text-white" : "bg-slate-800 text-white"}`}>{listening ? "■ Stop" : transcribing ? "Transcribing…" : "● Record"}</button>
                </>
              )}
              <button type="button" onClick={() => { setTranscript(SAMPLE_TRANSCRIPTS.en); fillFrom(SAMPLE_TRANSCRIPTS.en); }} className="rounded-md border border-sky-400 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-900">Sample EN</button>
              <button type="button" onClick={() => { setTranscript(SAMPLE_TRANSCRIPTS.ar); fillFrom(SAMPLE_TRANSCRIPTS.ar); }} className="rounded-md border border-sky-400 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-900">Sample عربي</button>
            </div>
          </div>
          <textarea dir="auto" aria-label="Transcript" className={input + " mt-2 min-h-[64px]"} value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder="Speak, type or paste the radio handover. Example: Male 67 years old, BP 82 over 50, pulse 128, oxygen saturation 91…" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" disabled={!transcript.trim()} onClick={() => fillFrom(transcript)} className="rounded-md bg-sky-700 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Fill fields from transcript</button>
            <span className="text-[11px] text-slate-600">Fixed rules fill the fields (no language model decides anything). It fills only what was said. Check every amber field.{serverStt && " Recording is sent to Google Gemini for speech-to-text only."}</span>
          </div>
          {micMsg && <div className="mt-1 text-xs font-semibold text-red-700">{micMsg}</div>}
          {hits.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1" aria-label="Fields filled from transcript">
              {hits.map((h) => <span key={h.key} title={`from: "${h.snippet}"`} className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">{h.label} {h.value}</span>)}
            </div>
          )}
        </div>

        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600">Or load a scenario (one click)</div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} title={p.hint} onClick={() => { setSentId(null); setForm(p.form); setAuto(new Set()); setHits([]); }}
                className="rounded-full border border-sky-300 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-100">
                {p.title}
              </button>
            ))}
            <button onClick={() => { setSentId(null); setForm(EMPTY_FORM); setAuto(new Set()); setHits([]); setTranscript(""); }} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50">Clear</button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3">
          <Field label="Age (years)"><input className={input + tag("ageYears")} inputMode="numeric" value={show(form.ageYears)} onChange={(e) => set("ageYears", num(e.target.value))} /></Field>
          <Field label="Sex">
            <select className={input + tag("sex")} value={form.sex} onChange={(e) => set("sex", e.target.value as any)}>
              <option value="U">Not reported</option><option value="M">Male</option><option value="F">Female</option>
            </select>
          </Field>
          <Field label="ETA (min)"><input className={input + tag("etaMinutes")} inputMode="numeric" value={show(form.etaMinutes)} onChange={(e) => set("etaMinutes", num(e.target.value))} /></Field>
          <Field label="AVPU">
            <select className={input + tag("avpu")} value={form.vitals.avpu ?? ""} onChange={(e) => setV("avpu", (e.target.value || undefined) as Avpu | undefined)}>
              <option value="">Not assessed</option><option value="A">A alert</option><option value="V">V voice</option><option value="P">P pain</option><option value="U">U unresponsive</option>
            </select>
          </Field>
          {([["hr", "HR /min"], ["rr", "RR /min"], ["spo2", "SpO2 %"], ["sbp", "SBP mmHg"], ["dbp", "DBP mmHg"], ["tempC", "Temp °C"], ["gcs", "GCS 3-15"]] as const).map(([k, l]) => (
            <Field key={k} label={l}><input className={input + tag(k)} inputMode="decimal" value={show((form.vitals as any)[k])} onChange={(e) => setV(k, num(e.target.value))} /></Field>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field wide label="Mechanism / complaint">
            <div className="flex gap-2">
              <textarea dir="auto" className={input + " min-h-[52px]" + tag("complaint")} value={form.complaint} onChange={(e) => set("complaint", e.target.value)} placeholder="What happened, in the paramedic's words" />
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Never type a name, national ID or phone number. IDs and phones are scrubbed; names cannot be.</div>
          </Field>
          <Field wide label="Injuries / illness findings"><textarea className={input} rows={2} value={form.findings} onChange={(e) => set("findings", e.target.value)} /></Field>
          <Field label="Treatment given"><textarea className={input} rows={2} value={form.treatment} onChange={(e) => set("treatment", e.target.value)} /></Field>
          <Field label="Allergies"><textarea dir="auto" className={input + tag("allergies")} rows={2} value={form.allergies} onChange={(e) => set("allergies", e.target.value)} /></Field>
          <Field label="Medications"><textarea dir="auto" className={input + tag("medications")} rows={2} value={form.medications} onChange={(e) => set("medications", e.target.value)} /></Field>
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
