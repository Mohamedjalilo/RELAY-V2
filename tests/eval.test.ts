import { describe, expect, it } from "vitest";
import { wilson, mulberry32 } from "../src/eval/stats";
import { loadTriage, fToC, parseCsv } from "../src/eval/mimic";
import { news2, baselineShockIndex } from "../src/engine/baselines";

describe("stats", () => {
  it("Wilson interval matches a known value (7/10 -> ~0.397-0.892)", () => {
    const w = wilson(7, 10);
    expect(w.lo!).toBeCloseTo(0.3968, 3);
    expect(w.hi!).toBeCloseTo(0.8922, 3);
  });
  it("n=0 gives nulls, not NaN", () => expect(wilson(0, 0).p).toBeNull());
  it("PRNG is deterministic", () => {
    const a = mulberry32(1), b = mulberry32(1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("MIMIC loader", () => {
  it("parses quoted commas and converts F to C", () => {
    const csv = `subject_id,stay_id,temperature,heartrate,resprate,o2sat,sbp,dbp,pain,acuity,chiefcomplaint\n1,2,98.6,80,16,98,120,80,0,3,"Abd pain, nausea"\n`;
    expect(parseCsv(csv)[1][10]).toBe("Abd pain, nausea");
    const [r] = loadTriage(csv);
    expect(r.vitals.tempC).toBe(37);
    expect(r.acuity).toBe(3);
  });
  it("fails loudly when a column is missing", () => {
    expect(() => loadTriage("a,b\n1,2\n")).toThrow(/missing column/);
  });
  it("fToC", () => expect(fToC(104)).toBe(40));
});

describe("baselines", () => {
  it("NEWS2 reference: RR 25, SpO2 90, SBP 85, HR 135, T 34.5, not alert = 3+3+3+3+3+3 = 18", () => {
    expect(news2({ rr: 25, spo2: 90, sbp: 85, hr: 135, tempC: 34.5, avpu: "V" })).toBe(18);
  });
  it("normal vitals score 0", () => expect(news2({ rr: 16, spo2: 98, sbp: 125, hr: 70, tempC: 37, avpu: "A" })).toBe(0));
  it("shock index baseline silently treats missing as negative (the contrast with Relay)", () => {
    expect(baselineShockIndex({ hr: 140 })).toBe(false);
  });
});
