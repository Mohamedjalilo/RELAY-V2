import { assess, cleanVitals } from "./rules";
import { redact } from "./redact";
import type { Assessment, CaseInput } from "./types";

export interface HandoffForm {
  ageYears?: number;
  sex?: "M" | "F" | "U";
  complaint: string; // mechanism / medical complaint
  findings: string; // injuries / illness findings
  treatment: string;
  allergies: string;
  medications: string;
  background: string;
  other: string;
  etaMinutes?: number;
  vitals: CaseInput["vitals"];
}

export interface HandoffCard {
  id: string;
  createdAt: number;
  etaMinutes?: number;
  imist: { I: string; M: string; I2: string; S: string; T: string };
  ambo: { A: string; M: string; B: string; O: string };
  assessment: Assessment;
  redactionSummary: string;
}

export function newCaseId(now = new Date(), rand: (n: number) => number[] = randomBytes): string {
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, "");
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alike characters
  const suffix = rand(5).map((b) => alphabet[b % alphabet.length]).join("");
  return `RLY-${ymd}-${suffix}`;
}

function randomBytes(n: number): number[] {
  const a = new Uint8Array(n);
  (globalThis.crypto ?? ({} as Crypto)).getRandomValues?.(a);
  return Array.from(a);
}

const u = (s: string | undefined) => (s && s.trim() ? s.trim() : "Not reported");

export function buildCard(form: HandoffForm, now = Date.now(), id = newCaseId()): HandoffCard {
  const rc = redact(form.complaint);
  const rf = redact(form.findings);
  const rt = redact(form.treatment);
  const rb = redact(form.background);
  const ro = redact(form.other);
  const ra = redact(form.allergies);
  const rm = redact(form.medications);
  const total = (k: keyof typeof rc.counts) => [rc, rf, rt, rb, ro, ra, rm].reduce((n, r) => n + r.counts[k], 0);
  const assessment = assess({ ageYears: form.ageYears, sex: form.sex, vitals: form.vitals, complaint: rc.text + " " + rf.text });
  const v = form.vitals;
  const cv = cleanVitals(v).clean;
  // Show implausible values as unusable instead of presenting them as real measurements.
  const f = (k: "hr" | "rr" | "spo2" | "sbp" | "dbp" | "tempC" | "gcs", unit = "") =>
    v[k] === undefined || Number.isNaN(v[k] as number) ? "?" : cv[k] === undefined ? `unusable (${v[k]})` : `${cv[k]}${unit}`;
  const signs =
    `BP ${f("sbp")}/${f("dbp")}, HR ${f("hr")}, RR ${f("rr")}, SpO2 ${f("spo2", "%")}, ` +
    `Temp ${f("tempC", " C")}, AVPU ${v.avpu ?? "?"}, GCS ${f("gcs")}` +
    (assessment.derived.map !== undefined ? `, MAP ${assessment.derived.map}` : "") +
    (assessment.derived.shockIndex !== undefined ? `, SI ${assessment.derived.shockIndex}` : "");
  const sexLabel = form.sex === "M" ? "male" : form.sex === "F" ? "female" : "sex not reported";
  const redactionSummary =
    `Removed: ${total("nationalId")} national ID, ${total("phone")} phone, ${total("email")} e-mail, ${total("namePhrase")} name phrase.`;
  return {
    id,
    createdAt: now,
    etaMinutes: form.etaMinutes,
    imist: {
      I: `${id}, ${form.ageYears ?? "age ?"} y, ${sexLabel}`,
      M: u(rc.text),
      I2: u(rf.text),
      S: signs,
      T: u(rt.text),
    },
    ambo: { A: u(ra.text), M: u(rm.text), B: u(rb.text), O: u(ro.text) },
    assessment,
    redactionSummary,
  };
}
