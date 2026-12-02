import { describe, expect, it } from "vitest";
import { assess, LEVEL_RANK } from "../src/engine/rules";
import { mulberry32 } from "../src/eval/stats";
import type { CaseInput, Vitals } from "../src/engine/types";

const adult = (v: Vitals, extra: Partial<CaseInput> = {}): CaseInput => ({ ageYears: 45, vitals: v, ...extra });
const stable: Vitals = { hr: 78, rr: 16, spo2: 98, sbp: 125, dbp: 80, avpu: "A", tempC: 37 };

describe("level assignment", () => {
  it("stable complete vitals -> ROUTINE with the 'not safe' caveat", () => {
    const a = assess(adult(stable));
    expect(a.level).toBe("ROUTINE");
    expect(a.notes.join(" ")).toMatch(/does not mean/i);
  });
  it("hypotension + tachycardia -> CRITICAL with reasons", () => {
    const a = assess(adult({ ...stable, sbp: 80, dbp: 50, hr: 125 }));
    expect(a.level).toBe("CRITICAL");
    expect(a.reasons.map((r) => r.ruleId)).toEqual(expect.arrayContaining(["C_SBP", "C_SI"]));
  });
  it("SpO2 91 -> ELEVATED, SpO2 89 -> CRITICAL", () => {
    expect(assess(adult({ ...stable, spo2: 91 })).level).toBe("ELEVATED");
    expect(assess(adult({ ...stable, spo2: 89 })).level).toBe("CRITICAL");
  });
  it("unresponsive (AVPU U) -> CRITICAL even with normal numbers", () => {
    expect(assess(adult({ ...stable, avpu: "U" })).level).toBe("CRITICAL");
  });
  it("high-risk complaint raises a normal-vitals patient to ELEVATED, never lowers", () => {
    expect(assess(adult(stable, { complaint: "crushing chest pain" })).level).toBe("ELEVATED");
    expect(assess(adult({ ...stable, spo2: 85 }, { complaint: "mild cough" })).level).toBe("CRITICAL");
  });
  it("'stable' does not trigger the stab pattern", () => {
    expect(assess(adult(stable, { complaint: "patient stable, ankle sprain" })).level).toBe("ROUTINE");
  });
  it("Arabic complaint is matched", () => {
    expect(assess(adult(stable, { complaint: "ألم في الصدر من ساعتين" })).level).toBe("ELEVATED");
  });
});

describe("Unknown is not No", () => {
  it("empty vitals -> INSUFFICIENT_DATA, never ROUTINE (the v1 bug)", () => {
    expect(assess(adult({})).level).toBe("INSUFFICIENT_DATA");
  });
  it("missing SpO2 on an otherwise normal patient -> INSUFFICIENT_DATA", () => {
    const { spo2, ...rest } = stable;
    const a = assess(adult(rest));
    expect(a.level).toBe("INSUFFICIENT_DATA");
    expect(a.missing).toContain("SpO2");
  });
  it("a critical finding stands even when other data is missing", () => {
    expect(assess(adult({ spo2: 80 })).level).toBe("CRITICAL");
  });
  it("implausible values are discarded as missing and flagged", () => {
    const a = assess(adult({ ...stable, spo2: 0 }));
    expect(a.level).toBe("INSUFFICIENT_DATA");
    expect(a.dataQualityFlags.join(" ")).toMatch(/SpO2=0/);
  });
  it("DBP >= SBP is treated as an entry error", () => {
    const a = assess(adult({ ...stable, sbp: 100, dbp: 120 }));
    expect(a.dataQualityFlags.join(" ")).toMatch(/DBP/);
  });
  it("missing age blocks ROUTINE in the app", () => {
    expect(assess({ vitals: stable }).level).toBe("INSUFFICIENT_DATA");
  });
});

describe("scope", () => {
  it("children are refused, not classified with adult thresholds", () => {
    const a = assess({ ageYears: 6, vitals: { ...stable, hr: 140 } });
    expect(a.level).toBe("OUT_OF_SCOPE");
    expect(a.reasons).toHaveLength(0);
  });
});

describe("invariants (seeded fuzz)", () => {
  const rng = mulberry32(12345);
  const pick = (lo: number, hi: number) => Math.round(lo + rng() * (hi - lo));
  const randomVitals = (): Vitals => ({
    hr: pick(30, 180), rr: pick(6, 40), spo2: pick(70, 100), sbp: pick(60, 220), dbp: pick(30, 120),
    avpu: (["A", "A", "A", "V", "P", "U"] as const)[pick(0, 5)], tempC: pick(340, 410) / 10,
  });
  it("removing any core value never turns an alarmed case into ROUTINE", () => {
    for (let i = 0; i < 2000; i++) {
      const v = randomVitals();
      const full = assess(adult(v));
      for (const k of ["hr", "rr", "spo2", "sbp"] as const) {
        const w = { ...v }; delete w[k];
        const after = assess(adult(w));
        if (full.level === "CRITICAL" || full.level === "ELEVATED") expect(after.level).not.toBe("ROUTINE");
        expect(after.level).not.toBe("ROUTINE");
      }
    }
  });
  it("worsening SpO2 or SBP never lowers the level", () => {
    for (let i = 0; i < 2000; i++) {
      const v = randomVitals();
      const a = assess(adult(v));
      const worse = assess(adult({ ...v, spo2: Math.max(50, (v.spo2 ?? 98) - pick(1, 10)), sbp: Math.max(40, (v.sbp ?? 120) - pick(1, 30)) }));
      if (LEVEL_RANK[a.level] >= 2) expect(LEVEL_RANK[worse.level]).toBeGreaterThanOrEqual(LEVEL_RANK[a.level]);
    }
  });
});

describe("v2.1 observations and negation", () => {
  const base = { ageYears: 50, vitals: { hr: 80, rr: 16, spo2: 98, sbp: 120, dbp: 80, avpu: "A" as const } };
  it("paramedic observations raise the level", () => {
    expect(assess({ ...base, complaint: "skin is cool and diaphoretic" }).level).toBe("ELEVATED");
    expect(assess({ ...base, complaint: "lips are blue" }).level).toBe("CRITICAL");
    expect(assess({ ...base, complaint: "عرقان وشاحب" }).level).toBe("ELEVATED");
    expect(assess({ ...base, complaint: "fell and hit his head, takes warfarin" }).level).toBe("ELEVATED");
  });
  it("a negation does not swallow the next phrase (v2.1.1 safety fix)", () => {
    expect(assess({ ...base, complaint: "No trauma, chest pain radiating to left arm" }).level).toBe("ELEVATED");
    expect(assess({ ...base, complaint: "No known allergies, pale and sweaty" }).level).toBe("ELEVATED");
    expect(assess({ ...base, complaint: "Usually healthy, now confused" }).level).toBe("ELEVATED");
    expect(assess({ ...base, complaint: "مفيش حساسية، عرقان وشاحب" }).level).toBe("ELEVATED");
  });
  it("negated phrases do not count", () => {
    expect(assess({ ...base, complaint: "leg pain, denies chest pain or shortness of breath" }).level).toBe("ROUTINE");
    expect(assess({ ...base, complaint: "مفيش ضيق تنفس" }).level).toBe("ROUTINE");
    expect(assess({ ...base, complaint: "food poisoning, vomiting" }).level).toBe("ROUTINE");
  });
});
