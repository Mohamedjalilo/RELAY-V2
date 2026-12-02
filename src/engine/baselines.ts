import type { Vitals } from "./types";

/** Baseline 1: Shock Index >= 1.0. Missing HR or SBP silently counts as negative (as most simple scores do). */
export function baselineShockIndex(v: Vitals): boolean {
  if (v.hr === undefined || v.sbp === undefined || v.sbp <= 0) return false;
  return v.hr / v.sbp >= 1.0;
}

/**
 * NEWS2 aggregate (Royal College of Physicians 2017), SpO2 scale 1.
 * Assumes patient on room air and alert unless told otherwise. Missing components score 0 (silently normal).
 */
export function news2(v: Vitals, opts: { onOxygen?: boolean } = {}): number {
  let s = 0;
  const { rr, spo2, sbp, hr, tempC, avpu } = v;
  if (rr !== undefined) s += rr <= 8 ? 3 : rr <= 11 ? 1 : rr <= 20 ? 0 : rr <= 24 ? 2 : 3;
  if (spo2 !== undefined) s += spo2 <= 91 ? 3 : spo2 <= 93 ? 2 : spo2 <= 95 ? 1 : 0;
  if (opts.onOxygen) s += 2;
  if (sbp !== undefined) s += sbp <= 90 ? 3 : sbp <= 100 ? 2 : sbp <= 110 ? 1 : sbp <= 219 ? 0 : 3;
  if (hr !== undefined) s += hr <= 40 ? 3 : hr <= 50 ? 1 : hr <= 90 ? 0 : hr <= 110 ? 1 : hr <= 130 ? 2 : 3;
  if (avpu !== undefined && avpu !== "A") s += 3;
  if (tempC !== undefined) s += tempC <= 35 ? 3 : tempC <= 36 ? 1 : tempC <= 38 ? 0 : tempC <= 39 ? 1 : 2;
  return s;
}

export const baselineNews2Ge5 = (v: Vitals) => news2(v) >= 5;
