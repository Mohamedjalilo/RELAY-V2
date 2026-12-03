import { useEffect, useMemo, useRef, useState } from "react";
import { buildCard, type HandoffForm } from "../engine/handoff";
import { assess } from "../engine/rules";
import { extractFromTranscript, SAMPLE_TRANSCRIPTS } from "../engine/extract";
import { redact } from "../engine/redact";
import {
  compareValues, FIELD_LABEL, rulesToValues, sha256Hex, validateAiItems, VITAL_KEYS,
  type Accepted, type CheckRow, type FieldValues, type FormKey, type Rejected,
} from "../engine/aifill";
import type { Avpu } from "../engine/types";
import { LEVEL_STYLE } from "./levels";
import { EMPTY_FORM, PRESETS } from "./presets";
import { store, type FieldEdit, type Provenance, type TranscriptRecord } from "./store";
import { signIn } from "./auth";
import { useLang } from "./i18n";

const num = (s: string): number | undefined => (s.trim() === "" ? undefined : Number(s));
const show = (n: number | undefined) => (n === undefined || Number.isNaN(n) ? "" : String(n));
// 16px text on phones stops the browser zooming in when a field is tapped.
const input = "w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-base text-slate-900 placeholder:text-slate-400 sm:py-1.5 sm:text-sm";
const isVital = (k: FormKey) => (VITAL_KEYS as readonly string[]).includes(k);
const getVal = (f: HandoffForm, k: FormKey): unknown => (isVital(k) ? (f.vitals as any)[k] : (f as any)[k]);
const str = (v: unknown) => (v === undefined || v === null || v === "" || v === "U" || (typeof v === "number" && Number.isNaN(v)) ? "" : String(v));
const arabic = (s: string) => /[؀-ۿ]/.test(s);

const PRESET_AR: Record<string, string> = { shock: "صدمة إنتانية", chest: "ألم صدر، علامات طبيعية", sensor: "عطل في الجهاز", routine: "إصابة بسيطة، بيانات كاملة", child: "طفل 6 سنين" };
type Src = "AI" | "rules";
interface Fill { src: Src; orig: string; quote: string }

function Field({ label, children, wide, badge }: { label: string; children: React.ReactNode; wide?: boolean; badge?: React.ReactNode }) {
  return (
    <label className={`block text-xs font-semibold text-slate-600 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="flex items-center gap-1">{label}{badge}</span>
      <div className="mt-1 font-normal">{children}</div>
    </label>
  );
}

export function EmsPanel({ standalone = false }: { standalone?: boolean }) {
  const { tr } = useLang();
  const [form, setForm] = useState<HandoffForm>(EMPTY_FORM);
  const [sentId, setSentId] = useState<string | null>(null);
  // Starts signed in as the demo paramedic so the form is visible at once; "Sign out" shows the sign-in screen.
  const [medic, setMedic] = useState<{ code: string; name: string } | null>(() => signIn("EMS001", "2580"));
  const [code, setCode] = useState("EMS001");
  const [pin, setPin] = useState("2580");
  const [loginErr, setLoginErr] = useState("");

  const [speechLang, setSpeechLang] = useState<"en-US" | "ar-EG">("en-US");
  const [text, setText] = useState(""); // editable until locked
  const [draft, setDraft] = useState(""); // live words while recording (browser engine), shown grey
  const [locked, setLocked] = useState<TranscriptRecord | null>(null);
  const lockedRef = useRef(false);
  const [fills, setFills] = useState<Partial<Record<FormKey, Fill>>>({});
  const [editAt, setEditAt] = useState<Partial<Record<FormKey, number>>>({});
  const [rejected, setRejected] = useState<Rejected[]>([]);
  const [filledBy, setFilledBy] = useState("");
  const [check, setCheck] = useState<{ rows: CheckRow[]; by: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState<"" | "transcribing" | "filling" | "checking">("");
  const [msg, setMsg] = useState("");
  const recRef = useRef<any>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const draftRef = useRef("");
  const [serverAi, setServerAi] = useState(false);

  const API = (import.meta.env.VITE_TRANSCRIBE_URL as string | undefined) ?? "/api/transcribe";
  useEffect(() => {
    // The AI is used only when the server reports it is configured. Otherwise the browser engine and fixed rules do everything.
    fetch(API).then((r) => (r.ok ? r.json() : null)).then((j) => setServerAi(Boolean(j?.ok && j?.configured))).catch(() => setServerAi(false));
  }, [API]);
  const SR = (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;
  const lang = (s?: string): "en" | "ar" => (s ? (arabic(s) ? "ar" : "en") : speechLang === "ar-EG" ? "ar" : "en");

  // ---------- filling ----------
  const applyFill = (values: FieldValues, accepted: Accepted[], src: Src) => {
    const nf: HandoffForm = { ...EMPTY_FORM, etaMinutes: undefined, vitals: {} };
    for (const [k, v] of Object.entries(values) as [FormKey, any][]) {
      if (isVital(k)) (nf.vitals as any)[k] = v; else (nf as any)[k] = v;
    }
    const f: Partial<Record<FormKey, Fill>> = {};
    for (const a of accepted) f[a.key] = { src, orig: str(a.value), quote: a.quote };
    setForm(nf); setFills(f); setEditAt({}); setSentId(null); setCheck(null);
  };
  const fillByRules = (t: string) => {
    const { values, accepted } = rulesToValues(extractFromTranscript(t));
    applyFill(values, accepted, "rules");
  };
  const post = async (body: object) => {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.json();
  };
  const lock = async (t: string, source: string, l: "en" | "ar") => {
    lockedRef.current = true;
    const rec: TranscriptRecord = { text: t, sha256: await sha256Hex(t), at: Date.now(), by: medic?.name ?? "Paramedic", source, lang: l };
    setLocked(rec); setDraft("");
    return rec;
  };
  /** Model proposals go through validateAiItems; if the model is unavailable the fixed rules fill instead. */
  const fillByAi = async (t: string, l: "en" | "ar", items?: any[], model?: string) => {
    if (!items) {
      if (!serverAi) { fillByRules(t); setFilledBy(tr("Fixed rules (AI not available here)", "قواعد ثابتة (الذكاء الاصطناعي مش متاح هنا)")); return; }
      setBusy("filling");
      try {
        const j = await post({ task: "text", transcript: t, lang: l });
        if (!j.ok) throw new Error(j.error);
        items = j.fields; model = j.model;
      } catch (e: any) {
        fillByRules(t); setFilledBy(tr("Fixed rules (AI failed: ", "قواعد ثابتة (الذكاء الاصطناعي فشل: ") + String(e?.message ?? "error").slice(0, 80) + ")"); setBusy(""); return;
      }
      setBusy("");
    }
    const { values, accepted, rejected: rej } = validateAiItems(t, items ?? []);
    applyFill(values, accepted, "AI"); setRejected(rej);
    setFilledBy(tr(`AI (Gemini ${model ?? ""}), each value checked against the transcript`, `الذكاء الاصطناعي (Gemini ${model ?? ""})، وكل قيمة اتراجعت على الكلام الأصلي`));
  };

  const resetAll = () => {
    lockedRef.current = false;
    setLocked(null); setText(""); setDraft(""); draftRef.current = ""; setFills({}); setEditAt({}); setRejected([]); setFilledBy("");
    setCheck(null); setMsg(""); setSentId(null); setForm(EMPTY_FORM);
  };

  // ---------- recording ----------
  const startLiveDraft = () => {
    if (!SR) return null;
    try {
      const sr = new SR();
      sr.lang = speechLang; sr.interimResults = true; sr.continuous = true;
      sr.onresult = (e: any) => {
        if (lockedRef.current) return;
        let t = "";
        for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript + " ";
        t = t.trim(); draftRef.current = t; setDraft(t);
        fillByRules(t); setFilledBy(tr("Live draft: fixed rules, will be replaced when you stop", "مسودة مباشرة بالقواعد الثابتة، هتتبدل لما توقف التسجيل"));
      };
      sr.onerror = (e: any) => { if (!serverAi) setMsg(e.error === "not-allowed" || e.error === "service-not-allowed" ? tr("Microphone is blocked here. Type or paste the handover, or use a sample.", "الميكروفون مقفول هنا. اكتب أو الصق التسليم، أو جرّب مثال.") : tr(`Dictation error: ${e.error}`, `خطأ في الإملاء الصوتي: ${e.error}`)); };
      sr.start();
      return sr;
    } catch { return null; }
  };

  const toggleMic = async () => {
    setMsg("");
    if (listening) { mediaRef.current?.state === "recording" && mediaRef.current.stop(); recRef.current?.stop(); return; }
    resetAll();
    const l = lang();
    if (serverAi) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        const rec = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          recRef.current?.stop();
          setListening(false); setBusy("transcribing");
          try {
            const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
            const b64 = await new Promise<string>((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1] ?? ""); fr.readAsDataURL(blob); });
            const j = await post({ task: "audio", audio_b64: b64, mime_type: (rec.mimeType || "audio/webm").split(";")[0], lang: l });
            if (!j.ok) throw new Error(j.error || "AI failed");
            if (!j.transcript) { setMsg(tr("No speech detected. Try again closer to the microphone.", "مفيش كلام اتسمع. جرّب تاني وانت قريب من الميكروفون.")); setBusy(""); return; }
            await lock(j.transcript, `Gemini ${j.model} (audio)`, l);
            setBusy("");
            await fillByAi(j.transcript, l, j.fields, j.model);
          } catch (e: any) {
            setBusy("");
            const d = draftRef.current;
            if (d) { await lock(d, "Browser speech recognition (AI failed)", l); fillByRules(d); setFilledBy(tr("Fixed rules (AI failed)", "قواعد ثابتة (الذكاء الاصطناعي فشل)")); }
            setMsg(tr(`AI could not process the recording${e?.message ? ": " + String(e.message).slice(0, 120) : ""}. ${d ? "Used the browser's draft and fixed rules instead." : "Type or paste the handover, or use a sample."}`, `الذكاء الاصطناعي ماقدرش يعالج التسجيل${e?.message ? ": " + String(e.message).slice(0, 120) : ""}. ${d ? "استخدمنا مسودة المتصفح والقواعد الثابتة بدله." : "اكتب أو الصق التسليم، أو جرّب مثال."}`));
          }
        };
        mediaRef.current = rec;
        rec.start(); setListening(true);
        recRef.current = startLiveDraft();
        setTimeout(() => rec.state === "recording" && rec.stop(), 55000); // keep clips under the server limit
      } catch { setMsg(tr("Microphone is blocked or missing. Type or paste the handover, or use a sample.", "الميكروفون مقفول أو مش موجود. اكتب أو الصق التسليم، أو جرّب مثال.")); }
      return;
    }
    // No AI server: the browser's own engine writes the words and fixed rules fill the fields.
    const sr = startLiveDraft();
    if (!sr) { setMsg(tr("Dictation is not available in this browser. Type or paste the handover, or use a sample.", "الإملاء الصوتي مش متاح في المتصفح ده. اكتب أو الصق التسليم، أو جرّب مثال.")); return; }
    sr.onend = async () => {
      setListening(false);
      const d = draftRef.current;
      if (d) { await lock(d, "Browser speech recognition", l); fillByRules(d); setFilledBy(tr("Fixed rules", "قواعد ثابتة")); }
    };
    recRef.current = sr; setListening(true);
  };

  const lockTyped = async (t: string, source = "Typed or pasted") => {
    const tt = t.trim();
    if (!tt) return;
    const l = lang(tt);
    await lock(tt, source, l);
    await fillByAi(tt, l);
  };
  const sample = (k: "en" | "ar") => { resetAll(); setText(SAMPLE_TRANSCRIPTS[k]); void lockTyped(SAMPLE_TRANSCRIPTS[k], `Sample handover (${k === "en" ? "English" : "Arabic"})`); };

  // ---------- double check ----------
  const doubleCheck = async () => {
    if (!locked) return;
    const keys = Object.keys(FIELD_LABEL) as FormKey[];
    const current = Object.fromEntries(keys.map((k) => [k, getVal(form, k)]));
    setBusy("checking"); setCheck(null);
    let values: FieldValues | null = null; let quotes: Partial<Record<FormKey, string>> = {}; let by = "";
    if (serverAi) {
      try {
        const j = await post({ task: "verify", transcript: locked.text, lang: locked.lang });
        if (!j.ok) throw new Error(j.error);
        const v = validateAiItems(locked.text, j.fields);
        values = v.values; quotes = Object.fromEntries(v.accepted.map((a) => [a.key, a.quote])); by = tr(`Second read by Gemini ${j.model}`, `قراءة تانية بواسطة Gemini ${j.model}`);
      } catch (e: any) { by = tr(`AI unavailable (${String(e?.message ?? "error").slice(0, 60)}); second read by fixed rules`, `الذكاء الاصطناعي مش متاح (${String(e?.message ?? "error").slice(0, 60)})؛ القراءة التانية بالقواعد الثابتة`); }
    }
    if (!values) {
      const r = rulesToValues(extractFromTranscript(locked.text));
      values = r.values; quotes = Object.fromEntries(r.accepted.map((a) => [a.key, a.quote])); by ||= tr("Second read by fixed rules (AI not available here)", "قراءة تانية بالقواعد الثابتة (الذكاء الاصطناعي مش متاح هنا)");
    }
    setCheck({ rows: compareValues(current, values, quotes, keys), by });
    setBusy("");
  };

  // ---------- manual edits ----------
  const touch = (k: FormKey) => { setSentId(null); if (fills[k]) setEditAt((e) => ({ ...e, [k]: Date.now() })); };
  const set = <K extends keyof HandoffForm>(k: K, v: HandoffForm[K]) => { touch(k as FormKey); setForm((f) => ({ ...f, [k]: v })); };
  const setV = (k: string, v: number | string | undefined) => { touch(k as FormKey); setForm((f) => ({ ...f, vitals: { ...f.vitals, [k]: v } })); };
  const setAny = (k: FormKey, v: string) => {
    const n = ["sex", "avpu", "complaint", "findings", "treatment", "allergies", "medications", "background"].includes(k) ? v : Number(v);
    isVital(k) ? setV(k, n as any) : set(k as any, n as any);
  };
  const audited = (k: FormKey) => !!fills[k] && str(getVal(form, k)) !== fills[k]!.orig;
  const tag = (k: FormKey) => (audited(k) ? " !border-violet-500 !bg-violet-50" : fills[k] ? " !border-amber-500 !bg-amber-50" : "");
  const badge = (k: FormKey) => {
    const f = fills[k];
    if (!f) return null;
    if (audited(k)) return <span title={tr(`Filled by ${f.src}: "${f.orig || "(empty)"}". Changed by hand; the change is logged and shown to the hospital.`, `اتملت بواسطة ${f.src}: "${f.orig || "(فاضي)"}". اتعدلت باليد، والتعديل متسجل وبيظهر للمستشفى.`)} className="rounded bg-violet-100 px-1 text-[10px] font-bold text-violet-800">{tr("✎ manually audited", "✎ اتراجعت يدويًا")}</span>;
    return <span title={f.quote ? tr(`From the words: "${f.quote}"`, `من الكلام: "${f.quote}"`) : tr(`Filled by ${f.src}`, `اتملت بواسطة ${f.src}`)} className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800">{f.src}</span>;
  };

  const live = useMemo(() => assess({ ageYears: form.ageYears, sex: form.sex, vitals: form.vitals, complaint: redact(form.complaint + " " + form.findings).text }), [form]);
  const st = LEVEL_STYLE[live.level];
  const hasName = /\bname\b|اسم/i.test(form.complaint + form.findings + form.other);

  const send = () => {
    const card = buildCard(form);
    const now = Date.now();
    const by = medic?.name ?? "Paramedic";
    const keys = Object.keys(FIELD_LABEL) as FormKey[];
    const edits: FieldEdit[] = keys.filter(audited).map((k) => ({ at: editAt[k] ?? now, by, field: FIELD_LABEL[k], from: fills[k]!.orig, to: str(getVal(form, k)), filledBy: fills[k]!.src }));
    const provenance: Record<string, Provenance> = {};
    for (const k of keys) if (str(getVal(form, k))) provenance[k] = fills[k] && !audited(k) ? fills[k]!.src : "manual";
    store.add({
      id: card.id, card, paramedic: medic?.name, status: "incoming", transcript: locked ?? undefined, provenance, edits,
      audit: [
        ...(locked ? [{ at: locked.at, actor: by, action: `Original words locked (${locked.source})` }] : []),
        ...edits.map((e) => ({ at: e.at, actor: by, action: `Changed ${e.field} by hand: ${e.filledBy} value "${e.from || "(empty)"}" → "${e.to || "(empty)"}"` })),
        { at: now, actor: by, action: "Reviewed and sent handover" },
      ],
    });
    setSentId(card.id);
  };

  if (!medic)
    return (
      <section aria-label="Paramedic sign-in" className="rounded-2xl border border-slate-300 bg-white shadow-sm">
        <header className="flex items-center justify-between rounded-t-2xl bg-[#0b2a4a] px-4 py-2.5 text-white">
          <div className="flex items-center gap-2"><span aria-hidden>🚑</span><h2 className="text-sm font-bold tracking-wide">{tr("AMBULANCE · Paramedic sign-in", "الإسعاف · دخول المسعف")}</h2></div>
        </header>
        <form className="mx-auto max-w-sm space-y-3 p-6" onSubmit={(e) => { e.preventDefault(); const u = signIn(code, pin); if (u) { setMedic(u); setLoginErr(""); } else setLoginErr(tr("Wrong code or PIN.", "الكود أو الرقم السري غلط.")); }}>
          <label className="block text-xs font-semibold text-slate-600">{tr("Paramedic code", "كود المسعف")}<input className={input + " mt-1"} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></label>
          <label className="block text-xs font-semibold text-slate-600">{tr("PIN", "الرقم السري")}<input className={input + " mt-1"} type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} /></label>
          {loginErr && <div className="text-xs font-semibold text-red-700">{loginErr}</div>}
          <button className="w-full rounded-lg bg-sky-700 py-2.5 text-sm font-bold text-white hover:bg-sky-800">{tr("Sign in", "دخول")}</button>
          <p className="text-[11px] text-slate-500">{tr("Demo sign-in with the codes prefilled (EMS001 / 2580). Not real security: it only records who sent each handover.", "دخول تجريبي والكود مكتوب جاهز (EMS001 / 2580). مش حماية حقيقية: بس بيسجل مين اللي بعت كل تسليم.")}</p>
        </form>
      </section>
    );

  const shown = locked ? locked.text : listening || busy === "transcribing" ? draft : text;
  const checkIssues = check?.rows.filter((r) => r.status !== "match") ?? [];

  return (
    <section aria-label="Ambulance paramedic panel" className="rounded-2xl border border-slate-300 bg-white shadow-sm">
      <header className="flex items-center justify-between rounded-t-2xl bg-[#0b2a4a] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2"><span aria-hidden>🚑</span><h2 className="text-sm font-bold tracking-wide">{tr("AMBULANCE · Paramedic", "الإسعاف · المسعف")}</h2></div>
        <span className="flex items-center gap-2 text-xs text-sky-200">{medic.name}<button onClick={() => setMedic(null)} className="rounded border border-sky-300/50 px-1.5 py-0.5 text-[11px] hover:bg-white/10">{tr("Sign out", "خروج")}</button></span>
      </header>
      <div className="space-y-4 p-4">
        <div className="rounded-xl border border-sky-300 bg-sky-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold text-sky-900">{tr("🎙 Voice handover → AI fills the form", "🎙 تسليم بالصوت ← الذكاء الاصطناعي يملى الخانات")}</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(SR || serverAi) && (
                <>
                  <select aria-label="Dictation language" className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs" value={speechLang} onChange={(e) => setSpeechLang(e.target.value as any)} disabled={listening}>
                    <option value="en-US">English</option><option value="ar-EG">عربي (مصري)</option>
                  </select>
                  <button type="button" onClick={toggleMic} disabled={!!busy} aria-pressed={listening} className={`rounded-md px-3 py-2 text-sm font-bold disabled:opacity-50 sm:py-1.5 sm:text-xs ${listening ? "animate-pulse bg-red-600 text-white" : "bg-slate-800 text-white"}`}>
                    {listening ? tr("■ Stop", "■ إيقاف") : busy === "transcribing" ? tr("AI listening back…", "الذكاء الاصطناعي بيسمع…") : tr("● Record", "● تسجيل")}
                  </button>
                </>
              )}
              <button type="button" disabled={listening || !!busy} onClick={() => sample("en")} className="rounded-md border border-sky-400 bg-white px-2.5 py-2 text-sm font-semibold text-sky-900 disabled:opacity-50 sm:py-1.5 sm:text-xs">Sample EN</button>
              <button type="button" disabled={listening || !!busy} onClick={() => sample("ar")} className="rounded-md border border-sky-400 bg-white px-2.5 py-2 text-sm font-semibold text-sky-900 disabled:opacity-50 sm:py-1.5 sm:text-xs">Sample عربي</button>
            </div>
          </div>

          <p className="mt-2 rounded-md border border-amber-400 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900">
            {tr("Demo only: use invented cases, never real patient information. With AI on, audio and text are sent to Google Gemini (free tier), and Google may use them to improve its products.", "تجربة بس: استخدم حالات متألفة، ومتحطش أي بيانات مريض حقيقي. لما الذكاء الاصطناعي شغال، الصوت والكلام بيروحوا لـ Google Gemini (الخطة المجانية)، وجوجل ممكن تستخدمهم في تطوير منتجاتها.")}
          </p>

          <div className="relative mt-2">
            <textarea
              dir="auto" aria-label="Transcript" readOnly={!!locked || listening}
              className={input + " min-h-[96px] text-[15px] leading-relaxed" + (locked ? " !bg-slate-50" : "") + (listening || busy === "transcribing" ? " italic !text-slate-500" : "")}
              value={shown} onChange={(e) => setText(e.target.value)}
              placeholder={tr("Press Record and speak, or type or paste the radio handover. Example: Male 67 years old, BP 82 over 50, pulse 128, oxygen saturation 91…", "دوس تسجيل واتكلم، أو اكتب أو الصق التسليم. مثال: راجل عنده 67 سنة، الضغط 82 على 50، النبض 128، الأكسجين 91…")}
            />
            {listening && <span className="absolute end-2 top-2 rounded bg-red-100 px-1.5 text-[10px] font-bold text-red-700">{tr("● LIVE DRAFT", "● مسودة مباشرة")}</span>}
          </div>

          {locked ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span className="font-bold text-slate-800">{tr("🔒 Original words locked", "🔒 الكلام الأصلي اتقفل")}</span>
              <span>{new Date(locked.at).toLocaleTimeString()} · {locked.by} · {locked.source}</span>
              {locked.sha256 && <span className="font-mono" title={locked.sha256}>SHA-256 {locked.sha256.slice(0, 12)}…</span>}
              <span>{tr("These words cannot be edited. They travel with the handover.", "الكلام ده مايتعدلش، وبيتبعت مع التسليم.")}</span>
            </div>
          ) : (
            !listening && !busy && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" disabled={!text.trim()} onClick={() => lockTyped(text)} className="rounded-md bg-sky-700 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">{tr("Lock text and fill fields", "اقفل الكلام واملى الخانات")}</button>
                <span className="text-[11px] text-slate-600">{tr("Locking keeps the original words unchanged as a record.", "القفل بيحفظ الكلام الأصلي زي ما هو كسجل.")}</span>
              </div>
            )
          )}

          {busy && <div className="mt-2 text-xs font-semibold text-sky-800" role="status">{busy === "transcribing" ? tr("AI is writing down the recording and filling the form…", "الذكاء الاصطناعي بيكتب التسجيل وبيملى الخانات…") : busy === "filling" ? tr("AI is filling the form…", "الذكاء الاصطناعي بيملى الخانات…") : tr("Second read in progress…", "القراءة التانية شغالة…")}</div>}
          {msg && <div className="mt-1 text-xs font-semibold text-red-700">{msg}</div>}

          {filledBy && (
            <div className="mt-2 text-[11px] text-slate-700">
              <b>{tr("Filled by:", "اتملت بواسطة:")}</b> {filledBy}. {tr("The AI only fills fields; fixed rules decide the alert level. Amber = filled automatically, please check. Hover a field's tag to see the words it came from.", "الذكاء الاصطناعي بيملى الخانات بس؛ القواعد الثابتة هي اللي بتحدد درجة الخطورة. البرتقالي = اتملى أوتوماتيك، راجعه. وقّف الماوس على علامة الخانة تشوف الكلام اللي جت منه.")}
              {serverAi && tr(" Recordings and text go to Google Gemini for this step only.", " التسجيل والكلام بيروحوا لـ Google Gemini في الخطوة دي بس.")}
            </div>
          )}
          {rejected.length > 0 && (
            <details className="mt-1 text-[11px] text-violet-900">
              <summary className="cursor-pointer font-semibold">{tr(`${rejected.length} AI suggestion${rejected.length > 1 ? "s" : ""} not used (failed the checks)`, `${rejected.length} اقتراح من الذكاء الاصطناعي اترفض (ماعداش الفحص)`)}</summary>
              <ul className="mt-1 space-y-0.5">{rejected.map((r, i) => <li key={i}>• {r.field} = "{r.value}": {r.reason}{r.quote ? ` (quote: "${r.quote}")` : ""}</li>)}</ul>
            </details>
          )}

          {locked && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={!!busy} onClick={doubleCheck} className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">{tr("✓✓ Double check against the words", "✓✓ راجع تاني على الكلام")}</button>
              <button type="button" disabled={!!busy} onClick={resetAll} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">{tr("New handover", "تسليم جديد")}</button>
            </div>
          )}
          {check && (
            <div className="mt-2 rounded-lg border border-emerald-300 bg-white p-2 text-xs" aria-live="polite">
              <div className="font-bold text-emerald-900">{checkIssues.length === 0 ? tr("✓ Every field matches the second read.", "✓ كل الخانات مطابقة للقراءة التانية.") : tr(`${checkIssues.length} field${checkIssues.length > 1 ? "s" : ""} to look at`, `${checkIssues.length} خانة محتاجة تبص عليها`)}</div>
              <div className="text-[11px] text-slate-500">{check.by}. {tr("A difference is a prompt to listen again, not proof of an error.", "الاختلاف معناه اسمع تاني، مش دليل إن في غلط.")}</div>
              {checkIssues.length > 0 && (
                <ul className="mt-1 space-y-1">
                  {checkIssues.map((r) => (
                    <li key={r.key} className="flex flex-wrap items-center gap-1.5">
                      <b>{FIELD_LABEL[r.key]}:</b>
                      {r.status === "differs" && <span>{tr("form says", "الخانة فيها")} <b>{r.form}</b>{tr(", second read says", "، والقراءة التانية بتقول")} <b className="text-red-700">{r.reread}</b></span>}
                      {r.status === "only_reread" && <span>{tr("empty in the form, the words say", "الخانة فاضية، والكلام بيقول")} <b className="text-red-700">{r.reread}</b></span>}
                      {r.status === "only_form" && <span className="text-slate-600">{tr("form has", "الخانة فيها")} <b>{r.form}</b>{tr(", not found in the words (fine if you measured it yourself)", "، ومش موجودة في الكلام (عادي لو انت قستها بنفسك)")}</span>}
                      {r.quote && <span className="text-slate-500">("{r.quote}")</span>}
                      {r.status !== "only_form" && <button type="button" onClick={() => setAny(r.key, r.reread)} className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] font-semibold hover:bg-slate-50">{tr("Use", "استخدم")} {r.reread}</button>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600">{tr("Or load a scenario (one click)", "أو حمّل حالة جاهزة (دوسة واحدة)")}</div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} title={p.hint} onClick={() => { resetAll(); setForm(p.form); }}
                className="rounded-full border border-sky-300 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-100">
                {tr(p.title, PRESET_AR[p.id] ?? p.title)}
              </button>
            ))}
            <button onClick={resetAll} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50">{tr("Clear", "مسح")}</button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label={tr("Age (years)", "السن (سنين)")} badge={badge("ageYears")}><input className={input + tag("ageYears")} inputMode="numeric" value={show(form.ageYears)} onChange={(e) => set("ageYears", num(e.target.value))} /></Field>
          <Field label={tr("Sex", "النوع")} badge={badge("sex")}>
            <select className={input + tag("sex")} value={form.sex} onChange={(e) => set("sex", e.target.value as any)}>
              <option value="U">{tr("Not reported", "مش متقال")}</option><option value="M">{tr("Male", "ذكر")}</option><option value="F">{tr("Female", "أنثى")}</option>
            </select>
          </Field>
          <Field label={tr("ETA (min)", "الوصول بعد (دقيقة)")} badge={badge("etaMinutes")}><input className={input + tag("etaMinutes")} inputMode="numeric" value={show(form.etaMinutes)} onChange={(e) => set("etaMinutes", num(e.target.value))} /></Field>
          <Field label="AVPU" badge={badge("avpu")}>
            <select className={input + tag("avpu")} value={form.vitals.avpu ?? ""} onChange={(e) => setV("avpu", (e.target.value || undefined) as Avpu | undefined)}>
              <option value="">{tr("Not assessed", "ماتقيمش")}</option><option value="A">{tr("A alert", "A واعي")}</option><option value="V">{tr("V voice", "V بيستجيب للصوت")}</option><option value="P">{tr("P pain", "P بيستجيب للألم")}</option><option value="U">{tr("U unresponsive", "U مش بيستجيب")}</option>
            </select>
          </Field>
          {([["hr", "HR /min"], ["rr", "RR /min"], ["spo2", "SpO2 %"], ["sbp", "SBP mmHg"], ["dbp", "DBP mmHg"], ["tempC", "Temp °C"], ["gcs", "GCS 3-15"]] as const).map(([k, l]) => (
            <Field key={k} label={l} badge={badge(k)}><input className={input + tag(k)} inputMode="decimal" value={show((form.vitals as any)[k])} onChange={(e) => setV(k, num(e.target.value))} /></Field>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field wide label={tr("Mechanism / complaint", "إيه اللي حصل / الشكوى")} badge={badge("complaint")}>
            <textarea dir="auto" className={input + " min-h-[52px]" + tag("complaint")} value={form.complaint} onChange={(e) => set("complaint", e.target.value)} placeholder={tr("What happened, in the paramedic's words", "إيه اللي حصل، بكلام المسعف")} />
            <div className="mt-1 text-[11px] text-slate-500">{tr("Never type a name, national ID or phone number. IDs and phones are scrubbed; names cannot be.", "ماتكتبش اسم أو رقم قومي أو رقم تليفون. الأرقام بتتشال أوتوماتيك، الأسامي لأ.")}</div>
          </Field>
          <Field wide label={tr("Injuries / illness findings", "الإصابات / الفحص")} badge={badge("findings")}><textarea dir="auto" className={input + tag("findings")} rows={2} value={form.findings} onChange={(e) => set("findings", e.target.value)} /></Field>
          <Field label={tr("Treatment given", "العلاج اللي اتدى")} badge={badge("treatment")}><textarea dir="auto" className={input + tag("treatment")} rows={2} value={form.treatment} onChange={(e) => set("treatment", e.target.value)} /></Field>
          <Field label={tr("Allergies", "الحساسية")} badge={badge("allergies")}><textarea dir="auto" className={input + tag("allergies")} rows={2} value={form.allergies} onChange={(e) => set("allergies", e.target.value)} /></Field>
          <Field label={tr("Medications", "الأدوية")} badge={badge("medications")}><textarea dir="auto" className={input + tag("medications")} rows={2} value={form.medications} onChange={(e) => set("medications", e.target.value)} /></Field>
          <Field label={tr("Background", "التاريخ المرضي")} badge={badge("background")}><textarea dir="auto" className={input + tag("background")} rows={2} value={form.background} onChange={(e) => set("background", e.target.value)} /></Field>
          <Field wide label={tr("Other", "حاجات تانية")}><input dir="auto" className={input} value={form.other} onChange={(e) => set("other", e.target.value)} /></Field>
        </div>
        {hasName && <div className="text-xs font-semibold text-red-700">{tr("The text mentions a name. Remove it before sending.", "الكلام فيه اسم. شيله قبل ما تبعت.")}</div>}

        <div className={`rounded-xl border-2 ${st.ring} p-3`} aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-2.5 py-1 text-sm font-extrabold ${st.bg} ${st.text}`}>{st.label}</span>
            <span className="text-xs text-slate-600">{tr(st.sub, st.subAr)}</span>
          </div>
          <ul className="mt-2 space-y-0.5 text-sm text-slate-800">
            {live.reasons.map((r) => <li key={r.ruleId}>• {r.text}</li>)}
            {live.notes.map((n, i) => <li key={i} className="text-slate-600">{n}</li>)}
            {live.dataQualityFlags.map((n, i) => <li key={i} className="text-violet-800">⚠ {n}</li>)}
          </ul>
        </div>

        <button onClick={send} disabled={listening || !!busy} className="w-full rounded-lg bg-sky-700 py-2.5 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-50">
          {tr("I reviewed this. Send handover to the ED", "راجعت كل حاجة. ابعت التسليم للطوارئ")}
        </button>
        {sentId && <div className="rounded-md bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900" role="status">{tr(`Sent as ${sentId}. It now appears on the hospital screen.`, `اتبعت برقم ${sentId}. ظاهر دلوقتي على شاشة المستشفى.`)}</div>}
        {standalone && <div className="h-20 sm:hidden" aria-hidden />}
      </div>
      {standalone && (
        // Phone in a moving ambulance, gloves on: the two main actions stay in reach at the bottom, large.
        <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-slate-300 bg-white/95 p-3 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur sm:hidden">
          {(SR || serverAi) && (
            <button type="button" onClick={toggleMic} disabled={!!busy} className={`flex-1 rounded-xl py-4 text-base font-extrabold text-white disabled:opacity-50 ${listening ? "animate-pulse bg-red-600" : "bg-slate-800"}`}>
              {listening ? tr("■ Stop", "■ إيقاف") : busy === "transcribing" ? "AI…" : tr("● Record", "● تسجيل")}
            </button>
          )}
          <button type="button" onClick={send} disabled={listening || !!busy} className="flex-[1.4] rounded-xl bg-sky-700 py-4 text-base font-extrabold text-white disabled:opacity-50">{sentId ? tr("✓ Sent", "✓ اتبعت") : tr("Reviewed · Send", "راجعت · ابعت")}</button>
        </div>
      )}
    </section>
  );
}
