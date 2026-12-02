import { describe, expect, it } from "vitest";
import { extractFromTranscript, SAMPLE_TRANSCRIPTS } from "../src/engine/extract";

describe("transcript extraction", () => {
  it("English sample", () => {
    const x = extractFromTranscript(SAMPLE_TRANSCRIPTS.en);
    expect(x).toMatchObject({ ageYears: 67, sex: "M", sbp: 82, dbp: 50, hr: 128, rr: 28, spo2: 91, tempC: 39.2, gcs: 13, avpu: "V", etaMinutes: 7, allergies: "penicillin" });
    expect(x.medications).toMatch(/metformin/);
    expect(x.complaint).toMatch(/drowsy|confusion/);
    expect(x.complaint).not.toMatch(/128|pulse/);
  });
  it("Egyptian Arabic sample", () => {
    const x = extractFromTranscript(SAMPLE_TRANSCRIPTS.ar);
    expect(x).toMatchObject({ ageYears: 58, sex: "M", sbp: 150, dbp: 95, hr: 96, rr: 18, spo2: 97, tempC: 36.8, avpu: "A", etaMinutes: 12 });
    expect(x.allergies).toMatch(/البنسلين/);
    expect(x.complaint).toBe("ألم في الصدر بقاله ساعة");
  });
  it("Arabic-Indic digits", () => {
    const x = extractFromTranscript("الضغط ٩٠ على ٦٠ والنبض ١٢٠");
    expect(x).toMatchObject({ sbp: 90, dbp: 60, hr: 120 });
  });
  it("'ضيق تنفس' (shortness of breath) is not mistaken for a respiratory rate", () => {
    const x = extractFromTranscript("ضيق تنفس شديد وضغطه 90 على 60");
    expect(x.rr).toBeUndefined();
    expect(x.sbp).toBe(90);
  });
  it("fills nothing it was not told (Unknown is not No)", () => {
    const x = extractFromTranscript("Fall from a ladder, pain in the left leg");
    expect(x.hits).toHaveLength(0);
    expect(x.hr).toBeUndefined();
    expect(x.avpu).toBeUndefined();
  });
  it("ETA is not read as age; 'unconscious' is not 'alert'", () => {
    const x = extractFromTranscript("Unconscious on arrival of crew, ETA 8 minutes");
    expect(x.ageYears).toBeUndefined();
    expect(x.avpu).toBe("U");
    expect(x.etaMinutes).toBe(8);
  });
  it("converts Fahrenheit and rejects implausible numbers", () => {
    expect(extractFromTranscript("temperature 102.2").tempC).toBe(39);
    expect(extractFromTranscript("pulse 900").hr).toBeUndefined();
  });
  it("does not read a date like 12/04 as blood pressure", () => {
    expect(extractFromTranscript("seen on 12/04 for the same pain").sbp).toBeUndefined();
  });
  it("rejects BP where diastolic is not below systolic", () => {
    expect(extractFromTranscript("bp 60 over 90").sbp).toBeUndefined();
  });
});
