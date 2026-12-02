import { describe, expect, it } from "vitest";
import { wordsToDigits } from "../src/engine/numberwords";
import { extractFromTranscript } from "../src/engine/extract";

describe("number words", () => {
  const w = (s: string) => wordsToDigits(s);
  it("English", () => {
    expect(w("ninety over sixty")).toBe("90 over 60");
    expect(w("pulse ninety six")).toBe("pulse 96");
    expect(w("a hundred and twenty")).toBe("a 120");
    expect(w("one twenty eight")).toBe("128");
    expect(w("sixty seven years old")).toBe("67 years old");
    expect(w("seventy two")).toBe("72");
  });
  it("Arabic", () => {
    expect(w("ضغطه تسعين على ستين")).toBe("ضغطه 90 على 60");
    expect(w("النبض ستة وتسعين")).toBe("النبض 96");
    expect(w("النبض مية وعشرين")).toBe("النبض 120");
    expect(w("الأكسجين خمسة وتسعين")).toBe("الأكسجين 95");
  });
  it("leaves ordinary text alone", () => {
    expect(w("fell from a ladder")).toBe("fell from a ladder");
    expect(w("tension headache")).toBe("tension headache");
  });
  it("end to end: spelled-out handover fills the fields", () => {
    const x = extractFromTranscript("Male, sixty seven years old. Blood pressure eighty two over fifty, pulse one twenty eight, respiratory rate twenty eight, oxygen saturation ninety one percent. ETA seven minutes.");
    expect(x).toMatchObject({ ageYears: 67, sbp: 82, dbp: 50, hr: 128, rr: 28, spo2: 91, etaMinutes: 7 });
  });
  it("end to end Arabic words", () => {
    const x = extractFromTranscript("الضغط تسعين على ستين والنبض مية وعشرين والأكسجين خمسة وتسعين");
    expect(x).toMatchObject({ sbp: 90, dbp: 60, hr: 120, spo2: 95 });
  });
});
