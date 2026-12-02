export type Avpu = "A" | "V" | "P" | "U";

export interface Vitals {
  hr?: number; // beats/min
  rr?: number; // breaths/min
  spo2?: number; // %
  sbp?: number; // mmHg
  dbp?: number; // mmHg
  tempC?: number; // degrees Celsius
  avpu?: Avpu;
  gcs?: number; // 3-15
}

export interface CaseInput {
  ageYears?: number;
  sex?: "M" | "F" | "U";
  vitals: Vitals;
  complaint?: string; // free text, already redacted
}

/**
 * CRITICAL          - findings that match the highest-acuity (ESI 1-2 like) pattern. Pre-alert the resus team.
 * ELEVATED          - ESI "danger zone" style findings or a high-risk complaint. Physician review before routing.
 * ROUTINE           - no high-acuity signal in COMPLETE core data. This is NOT a statement that the patient is safe.
 * INSUFFICIENT_DATA - core data missing or implausible and nothing present is already alarming. Relay refuses to guess.
 * OUT_OF_SCOPE      - patient is outside the validated population (under 18). Relay refuses to guess.
 */
export type Level = "CRITICAL" | "ELEVATED" | "ROUTINE" | "INSUFFICIENT_DATA" | "OUT_OF_SCOPE";

export interface Reason {
  ruleId: string;
  level: "CRITICAL" | "ELEVATED";
  text: string;
}

export interface Assessment {
  level: Level;
  reasons: Reason[];
  missing: string[]; // core inputs that were absent or implausible
  dataQualityFlags: string[]; // implausible values that were discarded
  derived: { map?: number; shockIndex?: number };
  rulesVersion: string;
  notes: string[];
}

export interface AssessOptions {
  /** Evaluation datasets with no age column (MIMIC-IV-ED triage.csv is adults only). Never used by the UI. */
  assumeAdult?: boolean;
  /** Evaluation datasets with no consciousness field. Never used by the UI. */
  consciousnessAvailable?: boolean;
}
