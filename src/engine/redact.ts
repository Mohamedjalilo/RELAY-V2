export interface RedactionReport {
  text: string;
  counts: { nationalId: number; phone: number; email: number; namePhrase: number };
}

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EXT_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

export function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (ch) => {
    const i = ARABIC_INDIC.indexOf(ch);
    return String(i >= 0 ? i : EXT_ARABIC_INDIC.indexOf(ch));
  });
}

/**
 * Pattern-based PII scrubber for free text. It removes Egyptian 14-digit national IDs, phone numbers, e-mails and
 * "name is X" style phrases. It CANNOT find a name that is written without a trigger phrase. The UI therefore has
 * no name field, and warns the paramedic not to type names. Limits are documented in the README.
 */
export function redact(input: string): RedactionReport {
  const counts = { nationalId: 0, phone: 0, email: 0, namePhrase: 0 };
  let t = normalizeDigits(input ?? "");
  t = t.replace(/\b[23]\d{13}\b/g, () => (counts.nationalId++, "[NATIONAL_ID]"));
  t = t.replace(/(?:\+?20|0)?\s?1[0125][\s-]?\d{4}[\s-]?\d{4}\b/g, () => (counts.phone++, "[PHONE]"));
  t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, () => (counts.email++, "[EMAIL]"));
  t = t.replace(
    /(\bpatient(?:'s)?\s+name\s+is|\bname\s+is|\bnamed|اسمه|اسمها|اسم\s*المريض(?:ة)?)\s+([A-Za-z؀-ۿ]+(?:\s+[A-Za-z؀-ۿ]+){0,2})/gi,
    (_m, lead) => (counts.namePhrase++, `${lead} [NAME]`),
  );
  return { text: t, counts };
}
