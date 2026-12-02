import { describe, expect, it } from "vitest";
import { compareValues, rulesToValues, sha256Hex, validateAiItems } from "../src/engine/aifill";
import { extractFromTranscript, SAMPLE_TRANSCRIPTS } from "../src/engine/extract";
import { buildPrompt } from "../api/transcribe";

const T = "Male, 67 years old. Blood pressure 82 over 50, pulse 128, sats 91 percent, temp 102.2 F. Allergic to penicillin. ETA 7 minutes.";

describe("validateAiItems: the model proposes, the checks decide", () => {
  it("accepts values whose quote is in the transcript and holds the number", () => {
    const { values, rejected } = validateAiItems(T, [
      { field: "sbp", value: "82", quote: "Blood pressure 82 over 50" },
      { field: "dbp", value: "50", quote: "82 over 50" },
      { field: "hr", value: "128", quote: "pulse 128" },
      { field: "sex", value: "M", quote: "Male" },
      { field: "allergies", value: "penicillin", quote: "Allergic to penicillin" },
      { field: "eta_minutes", value: "7", quote: "ETA 7 minutes" },
    ]);
    expect(values).toMatchObject({ sbp: 82, dbp: 50, hr: 128, sex: "M", allergies: "penicillin", etaMinutes: 7 });
    expect(rejected).toEqual([]);
  });
  it("rejects an invented value (quote not in transcript)", () => {
    const { values, rejected } = validateAiItems(T, [{ field: "rr", value: "24", quote: "respiratory rate 24" }]);
    expect(values.rr).toBeUndefined();
    expect(rejected[0].reason).toMatch(/quote not found/);
  });
  it("rejects a number that is not in its own quote (value swapped)", () => {
    const { values, rejected } = validateAiItems(T, [{ field: "hr", value: "91", quote: "pulse 128" }]);
    expect(values.hr).toBeUndefined();
    expect(rejected[0].reason).toMatch(/number not in the quote/);
  });
  it("accepts Fahrenheit converted to Celsius only when the quote holds the Fahrenheit number", () => {
    expect(validateAiItems(T, [{ field: "temp_c", value: "39", quote: "temp 102.2 F" }]).values.tempC).toBe(39);
    expect(validateAiItems(T, [{ field: "temp_c", value: "37", quote: "temp 102.2 F" }]).values.tempC).toBeUndefined();
  });
  it("rejects implausible vitals and systolic not above diastolic", () => {
    const t = "pulse 400, BP 60 over 80";
    const r = validateAiItems(t, [
      { field: "hr", value: "400", quote: "pulse 400" },
      { field: "sbp", value: "60", quote: "BP 60 over 80" },
      { field: "dbp", value: "80", quote: "BP 60 over 80" },
    ]);
    expect(r.values).toEqual({});
    expect(r.rejected.map((x) => x.reason)).toEqual(["systolic not above diastolic", "systolic not above diastolic", "implausible value"]);
  });
  it("matches Arabic quotes despite letter variants and Arabic-Indic digits", () => {
    const t = "راجل عنده ٥٨ سنة، الضغط ١٥٠ على ٩٥، الأكسجين 97";
    const r = validateAiItems(t, [
      { field: "age_years", value: "58", quote: "عنده 58 سنة" },
      { field: "sbp", value: "150", quote: "الضغط 150 على 95" },
      { field: "spo2", value: "97", quote: "الاكسجين 97" },
    ]);
    expect(r.values).toMatchObject({ ageYears: 58, sbp: 150, spo2: 97 });
    expect(r.rejected).toEqual([]);
  });
  it("ignores unknown fields and duplicate proposals", () => {
    const r = validateAiItems(T, [
      { field: "diagnosis", value: "sepsis", quote: "Male" },
      { field: "hr", value: "128", quote: "pulse 128" },
      { field: "hr", value: "128", quote: "pulse 128" },
    ]);
    expect(r.values).toEqual({ hr: 128 });
    expect(r.rejected.map((x) => x.reason)).toEqual(["unknown field", "field proposed twice"]);
  });
});

describe("double check and fallback", () => {
  it("rule extractor gives the same shape as the AI path", () => {
    const { values } = rulesToValues(extractFromTranscript(SAMPLE_TRANSCRIPTS.en));
    expect(values).toMatchObject({ ageYears: 67, sex: "M", sbp: 82, dbp: 50, hr: 128, etaMinutes: 7, avpu: "V" });
  });
  it("flags differences, values missing from the form, and hand-entered values", () => {
    const rows = compareValues({ hr: 128, sbp: 90, rr: 22 }, { hr: 128, sbp: 82, spo2: 91 }, {}, ["hr", "sbp", "rr", "spo2"]);
    expect(rows.map((r) => [r.key, r.status])).toEqual([["hr", "match"], ["sbp", "differs"], ["rr", "only_form"], ["spo2", "only_reread"]]);
  });
  it("hashes the locked words reproducibly", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("prompts forbid guessing and require verbatim quotes", () => {
    for (const t of ["audio", "text", "verify"] as const) {
      const p = buildPrompt(t, "ar");
      expect(p).toMatch(/Never guess/);
      expect(p).toMatch(/copied EXACTLY/);
      expect(p).toMatch(/Egyptian Arabic/);
    }
  });
});
