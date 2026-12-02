import type { Level } from "../engine/types";

export const LEVEL_STYLE: Record<Level, { label: string; sub: string; subAr: string; bg: string; text: string; ring: string }> = {
  CRITICAL: { label: "CRITICAL", sub: "Pre-alert resuscitation team", subAr: "نبّه فريق الإنعاش قبل الوصول", bg: "bg-red-600", text: "text-white", ring: "border-red-600" },
  ELEVATED: { label: "ELEVATED", sub: "Physician review before routing", subAr: "يحتاج مراجعة طبيب قبل التوجيه", bg: "bg-amber-500", text: "text-slate-900", ring: "border-amber-500" },
  ROUTINE: { label: "NO HIGH-ACUITY SIGNAL", sub: "Not a statement that the patient is safe", subAr: "ده مش معناه إن المريض في أمان", bg: "bg-slate-600", text: "text-white", ring: "border-slate-500" },
  INSUFFICIENT_DATA: { label: "INSUFFICIENT DATA", sub: "Relay will not guess. A human must assess.", subAr: "Relay مش هيخمّن. لازم إنسان يقيّم.", bg: "bg-violet-700", text: "text-white", ring: "border-violet-700" },
  OUT_OF_SCOPE: { label: "OUT OF SCOPE", sub: "Under 18: no validated thresholds", subAr: "أقل من 18 سنة: مفيش حدود متحققة", bg: "bg-slate-800", text: "text-white", ring: "border-slate-800" },
};
