import type { Assessment, AssessOptions, CaseInput, Level, Reason, Vitals } from "./types";

/**
 * RELAY rules, version 2.1.0. (2.0.0 is kept unchanged in rules_v2_0.ts.)
 * 2.1 adds what the paramedic SEES (skin, breathing effort, mental state, high-risk mechanisms) and ignores negated
 * phrases ("denies chest pain"). It was written using ESI handbook chapter 9 (practice cases) and frozen before chapter 10
 * (competency cases) was opened.
 * 2.1.1 (safety fix found in external review, after chapter 10 was opened): a negation word only applies within its own
 * comma-separated phrase and the last 30 characters, so "No trauma, chest pain" keeps the chest pain.
 *
 * These thresholds were fixed BEFORE the MIMIC-IV-ED Demo evaluation data was opened and were not tuned on it.
 * Sources for the thresholds are listed in docs/RULES.md. They are a screening aid, not the ESI algorithm:
 * ESI needs life-saving-intervention and resource-count judgement that vitals alone cannot supply.
 */
export const RULES_VERSION = "2.1.1";

// Physiologically plausible adult ranges. Anything outside is treated as a measurement error, i.e. MISSING.
export const PLAUSIBLE = {
  hr: [20, 300],
  rr: [4, 80],
  spo2: [50, 100],
  sbp: [40, 300],
  dbp: [15, 200],
  tempC: [25, 45],
  gcs: [3, 15],
} as const;

// High-risk complaint patterns (English and Egyptian Arabic). Complaint can only RAISE concern, never lower it.
export const HIGH_RISK_COMPLAINTS: { id: string; re: RegExp; label: string }[] = [
  { id: "chest_pain", re: /\bchest\s*pain\b|\bcp\b|ألم\s*(في\s*)?الصدر|وجع\s*(في\s*)?الصدر/i, label: "chest pain" },
  { id: "dyspnea", re: /\bdyspn(e)?a\b|short(ness)?\s*of\s*breath|\bsob\b|difficulty\s*breathing|ضيق\s*(في\s*)?التنفس|نهجان/i, label: "breathing difficulty" },
  { id: "arrest", re: /cardiac\s*arrest|\barrest\b|توقف\s*(القلب|التنفس)/i, label: "arrest" },
  { id: "ams", re: /unresponsive|unconscious|altered\s*mental|\bams\b|confus|فاقد\s*الوعي|غيبوبة|تشوش/i, label: "altered consciousness" },
  { id: "stroke", re: /stroke|facial\s*droop|slurred\s*speech|hemipar|\bcva\b|جلطة\s*(في\s*)?(المخ|الدماغ)|التواء\s*الفم/i, label: "stroke symptoms" },
  { id: "seizure", re: /seizure|convuls|تشنج|نوبة\s*صرع/i, label: "seizure" },
  { id: "syncope", re: /syncope|collapse|faint|إغماء|اغماء|وقع\s*مغشي/i, label: "syncope / collapse" },
  { id: "overdose", re: /overdose|ingestion|(?<!food\s)poison|تسمم(?!\s*غذائي)|جرعة\s*زائدة/i, label: "overdose / poisoning" },
  { id: "bleeding", re: /hematemesis|melena|gi\s*bleed|hemorrhag|haemorrhag|massive\s*bleed|نزيف|قيء\s*دموي/i, label: "major bleeding" },
  { id: "anaphylaxis", re: /anaphyla|allergic\s*reaction|حساسية\s*شديدة/i, label: "anaphylaxis" },
  { id: "major_trauma", re: /gunshot|\bgsw\b|\b(?:been|was|got)\s+shot\b|high[-\s]speed|ejected|roll\s*over|rollover|\bstab(bed|bing|wound)?\b|\bmvc\b|\bmva\b|\brta\b|crash|fall\s*from\s*height|حادث\s*(سيارة|طريق)|طلق\s*ناري|طعن/i, label: "major trauma" },
];

/** v2.1: what the paramedic observes. CRITICAL = immediate life-saving intervention pattern (ESI 1). ELEVATED = ESI level 2 style. */
export const OBSERVATIONS: { id: string; re: RegExp; label: string; level: "CRITICAL" | "ELEVATED" }[] = [
  { id: "airway_support", re: /intubat|\bapne|not breathing|agonal|بطل\s*يتنفس|مبيتنفسش|مركب\s*أنبوب/i, label: "needs airway or breathing support", level: "CRITICAL" },
  { id: "arrest_cpr", re: /pulseless|no pulse|cardiac arrest|\bcpr\b|defibrillated|external(?:ly)? pacing|being paced|\bpacing\b|إنعاش\s*قلبي|صدمة\s*كهربائية/i, label: "arrest, CPR, defibrillation or pacing", level: "CRITICAL" },
  { id: "cyanosis", re: /cyano|blue lips|lips are blue|ازرقاق|شفايفه\s*زرقا|مزرق/i, label: "cyanosis", level: "CRITICAL" },
  { id: "severe_resp_distress", re: /severe respiratory distress|gasping|بيشهق|بيصارع\s*عشان\s*يتنفس/i, label: "severe respiratory distress", level: "CRITICAL" },
  { id: "work_of_breathing", re: /work(?:ing)?\s+hard\s+(?:at|to)\s+breath|increased work of breathing|retraction|accessory muscle|nasal flaring|مجهود\s*(?:في\s*)?التنفس|بيتنفس\s*بصعوبة/i, label: "increased work of breathing", level: "ELEVATED" },
  { id: "shock_skin", re: /diaphore|clammy|cool skin|skin is cool|cold skin|mottl|sweat(?:y|ing profusely)|\bpale\b|pallor|عرقان|عرق\s*بارد|شاحب|بارد\s*ومعرق|جلده\s*بارد/i, label: "pale, cool or sweaty skin", level: "ELEVATED" },
  { id: "mental_status", re: /letharg|disorient|not acting right|confus|drowsy|obtund|خامل|مش\s*مركز|مش\s*عارف\s*هو\s*فين|نعسان\s*على\s*طول/i, label: "lethargic, confused or disoriented", level: "ELEVATED" },
  { id: "anticoag_head", re: /(?:warfarin|coumadin|anticoagul|blood thinner|eliquis|apixaban|rivaroxaban|سيولة|مسيل).{0,160}(?:head|fall|fell|bleed|راس|وقع|نزيف)|(?:head|fall|fell|راس|وقع).{0,160}(?:warfarin|coumadin|anticoagul|blood thinner|سيولة|مسيل)/i, label: "anticoagulant with head injury, fall or bleeding", level: "ELEVATED" },
  { id: "self_harm", re: /self[-\s]inflicted|suicid|wants to (?:die|kill)|انتحار|عايز\s*يموت|أذى\s*نفسه/i, label: "self-harm or suicidal", level: "ELEVATED" },
  { id: "violent", re: /threatening to kill|homicid|violent|combative|عنيف|بيهدد/i, label: "danger to self or others", level: "ELEVATED" },
  { id: "airway_threat", re: /stridor|drool|muffled voice|hot potato|voice (?:is )?different|can(?:not|'t| barely) swallow|throat (?:is |started to |start to )?clos|swelling (?:on|in) (?:one side of )?(?:the|my|his|her) throat|صوته\s*اتغير|مش\s*قادر\s*يبلع|زوره\s*بيقفل/i, label: "airway threat", level: "ELEVATED" },
  { id: "icd_shock", re: /(?:internal|implanted)\s+defibrillator|\bICD\b.{0,30}(?:fired|shock)|defibrillator gave/i, label: "implanted defibrillator fired", level: "ELEVATED" },
  { id: "limb_threat", re: /(?:circulation|sensation)[^.]{0,40}(?:are |is )?decreased|decreased (?:circulation|sensation|pulse)|no (?:distal|pedal|radial) pulse|cold (?:hand|foot|limb)|نبض\s*الطرف\s*ضعيف/i, label: "threatened limb circulation", level: "ELEVATED" },
];

/** True when the match is preceded in the same clause by a negation ("denies chest pain", "no dyspnea", "مفيش ضيق تنفس"). */
export function isNegated(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 30), index);
  // the phrase ends at any punctuation (including commas) or "but"/"now"; a negation in an earlier phrase does not carry over
  const clause = before.split(/[.,;:!?،؛\n]|\bbut\b|\bnow\b|\bthen\b|لكن|دلوقتي|بس\s/i).pop() ?? "";
  return /\b(?:no|denies|denied|denying|without|negative for|not|usually|at baseline|chronically)\b|مفيش|ما\s*عندوش|معندوش|لا\s*يوجد|بدون|نافي/i.test(clause);
}

const findPositive = (re: RegExp, text: string): boolean => {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (const m of text.matchAll(g)) if (!isNegated(text, m.index!)) return true;
  return false;
};

const inRange = (v: number | undefined, [lo, hi]: readonly [number, number]) =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** Drop implausible values. Returns clean vitals plus the list of discarded fields. */
export function cleanVitals(v: Vitals): { clean: Vitals; discarded: string[] } {
  const clean: Vitals = {};
  const discarded: string[] = [];
  const take = (key: keyof typeof PLAUSIBLE, label: string) => {
    const raw = v[key as keyof Vitals] as number | undefined;
    if (raw === undefined || raw === null || (typeof raw === "number" && Number.isNaN(raw))) return;
    if (inRange(raw, PLAUSIBLE[key])) (clean as any)[key] = raw;
    else discarded.push(`${label}=${String(raw)} implausible, treated as missing`);
  };
  take("hr", "HR");
  take("rr", "RR");
  take("spo2", "SpO2");
  take("sbp", "SBP");
  take("dbp", "DBP");
  take("tempC", "Temp");
  take("gcs", "GCS");
  if (v.avpu && ["A", "V", "P", "U"].includes(v.avpu)) clean.avpu = v.avpu;
  // diastolic must be below systolic
  if (clean.sbp !== undefined && clean.dbp !== undefined && clean.dbp >= clean.sbp) {
    discarded.push(`DBP=${clean.dbp} >= SBP=${clean.sbp}, DBP treated as missing`);
    delete clean.dbp;
  }
  return { clean, discarded };
}

export function matchComplaint(text?: string): { id: string; label: string }[] {
  if (!text) return [];
  return HIGH_RISK_COMPLAINTS.filter((c) => findPositive(c.re, text)).map((c) => ({ id: c.id, label: c.label }));
}

export function matchObservations(text?: string): { id: string; label: string; level: "CRITICAL" | "ELEVATED" }[] {
  if (!text) return [];
  return OBSERVATIONS.filter((o) => findPositive(o.re, text)).map(({ id, label, level }) => ({ id, label, level }));
}

export function assess(input: CaseInput, opts: AssessOptions = {}): Assessment {
  const consciousnessAvailable = opts.consciousnessAvailable ?? true;
  const { clean: v, discarded } = cleanVitals(input.vitals ?? {});
  const notes: string[] = [];
  const reasons: Reason[] = [];
  const base = (level: Level, missing: string[] = []): Assessment => ({
    level,
    reasons,
    missing,
    dataQualityFlags: discarded,
    derived: derive(v),
    rulesVersion: RULES_VERSION,
    notes,
  });

  // Scope gate: adults only. No pediatric thresholds exist in this version, so we refuse rather than guess.
  const age = input.ageYears;
  if (age !== undefined && Number.isFinite(age) && age < 18) {
    notes.push("Patient is under 18. Relay v2 has no validated pediatric thresholds and will not classify.");
    return base("OUT_OF_SCOPE");
  }
  const ageUnknown = age === undefined || !Number.isFinite(age);

  const add = (ruleId: string, level: "CRITICAL" | "ELEVATED", text: string) => reasons.push({ ruleId, level, text });
  const d = derive(v);

  // ---- CRITICAL (ESI 1-2 like) ----
  if (v.spo2 !== undefined && v.spo2 < 90) add("C_SPO2", "CRITICAL", `SpO2 ${v.spo2}% (<90%)`);
  if (v.sbp !== undefined && v.sbp < 90) add("C_SBP", "CRITICAL", `SBP ${v.sbp} mmHg (<90)`);
  if (d.map !== undefined && d.map < 65) add("C_MAP", "CRITICAL", `MAP ${d.map} mmHg (<65)`);
  if (v.hr !== undefined && (v.hr > 130 || v.hr < 40)) add("C_HR", "CRITICAL", `HR ${v.hr}/min (>130 or <40)`);
  if (v.rr !== undefined && (v.rr > 30 || v.rr < 8)) add("C_RR", "CRITICAL", `RR ${v.rr}/min (>30 or <8)`);
  if (v.avpu === "P" || v.avpu === "U") add("C_AVPU", "CRITICAL", `AVPU ${v.avpu} (responds to pain or unresponsive)`);
  if (v.gcs !== undefined && v.gcs <= 8) add("C_GCS", "CRITICAL", `GCS ${v.gcs} (<=8)`);
  if (d.shockIndex !== undefined && d.shockIndex >= 1.2) add("C_SI", "CRITICAL", `Shock index ${d.shockIndex} (>=1.2)`);

  // ---- ELEVATED (ESI danger-zone style) ----
  if (v.hr !== undefined && v.hr > 100 && v.hr <= 130) add("E_HR", "ELEVATED", `HR ${v.hr}/min (>100)`);
  if (v.rr !== undefined && v.rr > 20 && v.rr <= 30) add("E_RR", "ELEVATED", `RR ${v.rr}/min (>20)`);
  if (v.spo2 !== undefined && v.spo2 >= 90 && v.spo2 < 92) add("E_SPO2", "ELEVATED", `SpO2 ${v.spo2}% (<92%)`);
  if (v.sbp !== undefined && v.sbp >= 90 && v.sbp < 100) add("E_SBP", "ELEVATED", `SBP ${v.sbp} mmHg (<100)`);
  if (d.shockIndex !== undefined && d.shockIndex >= 1.0 && d.shockIndex < 1.2)
    add("E_SI", "ELEVATED", `Shock index ${d.shockIndex} (>=1.0)`);
  if (v.avpu === "V") add("E_AVPU", "ELEVATED", "AVPU V (responds to voice only)");
  if (v.gcs !== undefined && v.gcs >= 9 && v.gcs <= 13) add("E_GCS", "ELEVATED", `GCS ${v.gcs} (9-13)`);
  if (v.tempC !== undefined && (v.tempC >= 39.5 || v.tempC <= 35)) add("E_TEMP", "ELEVATED", `Temp ${v.tempC} C (>=39.5 or <=35)`);
  for (const c of matchComplaint(input.complaint)) add(`E_CC_${c.id}`, "ELEVATED", `High-risk complaint: ${c.label}`);
  for (const o of matchObservations(input.complaint)) add(`${o.level === "CRITICAL" ? "C" : "E"}_OBS_${o.id}`, o.level, `Observed: ${o.label}`);

  // ---- Missing-data accounting. Unknown is never treated as normal. ----
  const missing: string[] = [];
  if (v.hr === undefined) missing.push("HR");
  if (v.rr === undefined) missing.push("RR");
  if (v.spo2 === undefined) missing.push("SpO2");
  if (v.sbp === undefined) missing.push("SBP");
  if (consciousnessAvailable && v.avpu === undefined && v.gcs === undefined) missing.push("AVPU or GCS");
  if (ageUnknown && !opts.assumeAdult) missing.push("age");

  const hasCritical = reasons.some((r) => r.level === "CRITICAL");
  const hasElevated = reasons.some((r) => r.level === "ELEVATED");

  // A positive finding stands even when other data is missing: missing data can only block a reassuring call.
  if (hasCritical) {
    if (missing.length) notes.push(`Missing: ${missing.join(", ")}. The critical finding stands regardless.`);
    return base("CRITICAL", missing);
  }
  if (hasElevated) {
    if (missing.length) notes.push(`Missing: ${missing.join(", ")}. Elevated finding stands; absent data could still hide a critical value.`);
    return base("ELEVATED", missing);
  }
  if (missing.length) {
    notes.push(`Cannot reassure: ${missing.join(", ")} missing or implausible. A human must assess.`);
    return base("INSUFFICIENT_DATA", missing);
  }
  notes.push("No high-acuity signal in these inputs. This does not mean the patient is low risk.");
  return base("ROUTINE", []);
}

export function derive(v: Vitals): { map?: number; shockIndex?: number } {
  const out: { map?: number; shockIndex?: number } = {};
  if (v.sbp !== undefined && v.dbp !== undefined) out.map = Math.round(v.dbp + (v.sbp - v.dbp) / 3);
  if (v.hr !== undefined && v.sbp !== undefined && v.sbp > 0) out.shockIndex = Math.round((v.hr / v.sbp) * 100) / 100;
  return out;
}

/** Ordering used by invariant tests: higher means more alarming. INSUFFICIENT/OUT_OF_SCOPE are 'refuse' states. */
export const LEVEL_RANK: Record<Level, number> = {
  ROUTINE: 0,
  INSUFFICIENT_DATA: 1,
  OUT_OF_SCOPE: 1,
  ELEVATED: 2,
  CRITICAL: 3,
};
