import { describe, expect, it } from "vitest";
import { parseHandoverSet, sameValue } from "../src/eval/handoverset";

describe("handover test-set parser", () => {
  const txt = `### 1\nTranscript: Male 67 years, BP 82 over 50\nAge: 67\nSex: m\nBP: 82/50\nHR: -\n\n### 2\nTranscript: ضغطه 90 على 60\nBP: 90/60\nAllergies: Penicillin\n`;
  it("parses cases, BP, dash = not stated", () => {
    const c = parseHandoverSet(txt);
    expect(c).toHaveLength(2);
    expect(c[0].expected).toEqual({ ageYears: 67, sex: "M", sbp: 82, dbp: 50 });
    expect(c[1].expected.allergies).toBe("Penicillin");
  });
  it("compares values", () => {
    expect(sameValue("tempC", 39.2, 39.2)).toBe(true);
    expect(sameValue("allergies", "penicillin", "Penicillin and nuts")).toBe(true);
    expect(sameValue("hr", 120, 12)).toBe(false);
  });
});
