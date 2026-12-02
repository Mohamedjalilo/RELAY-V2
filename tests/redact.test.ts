import { describe, expect, it } from "vitest";
import { redact } from "../src/engine/redact";
import { buildCard, newCaseId } from "../src/engine/handoff";

describe("redaction", () => {
  it("removes a 14-digit national ID, including Arabic-Indic digits", () => {
    expect(redact("ID 29001011234567").text).toContain("[NATIONAL_ID]");
    expect(redact("الرقم القومي ٢٩٠٠١٠١١٢٣٤٥٦٧").text).toContain("[NATIONAL_ID]");
  });
  it("removes Egyptian mobile numbers in several formats", () => {
    for (const s of ["01012345678", "+201012345678", "010 1234 5678", "010-1234-5678"]) expect(redact(s).text).toContain("[PHONE]");
  });
  it("removes 'name is' phrases in English and Arabic", () => {
    expect(redact("patient name is Ahmed Hassan Ali, chest pain").text).toContain("[NAME]");
    expect(redact("اسمه محمد حسن وعنده ألم").text).toContain("[NAME]");
  });
  it("does NOT promise to catch a bare name (documented limit)", () => {
    expect(redact("Ahmed Hassan fell from a ladder").text).toContain("Ahmed Hassan");
  });
});

describe("handoff card", () => {
  it("never carries a raw national ID or phone", () => {
    const card = buildCard({
      ageYears: 55, sex: "M", complaint: "chest pain, ID 29001011234567", findings: "call 01012345678", treatment: "", allergies: "", medications: "",
      background: "", other: "", etaMinutes: 8, vitals: { hr: 100, rr: 18, spo2: 96, sbp: 130, dbp: 80, avpu: "A" },
    });
    expect(JSON.stringify(card)).not.toMatch(/29001011234567|01012345678/);
    expect(card.redactionSummary).toMatch(/1 national ID/);
  });
  it("case IDs are well formed and carry no patient data", () => {
    expect(newCaseId(new Date("2026-12-02T10:00:00Z"))).toMatch(/^RLY-20261202-[A-Z2-9]{5}$/);
  });
});
