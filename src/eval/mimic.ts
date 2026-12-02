import type { Vitals } from "../engine/types";

export interface EdRow {
  stayId: string;
  vitals: Vitals;
  complaint: string;
  acuity: number | null; // ESI assigned by the triage nurse, 1-5
  raw: Record<string, string>;
}

/** Minimal RFC-4180 CSV parser (handles quoted commas and quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const num = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const t = s.trim();
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};

/** MIMIC-IV-ED triage.csv: temperature is degrees Fahrenheit. */
export const fToC = (f: number) => Math.round(((f - 32) * 5) / 9 * 10) / 10;

export function loadTriage(csv: string): EdRow[] {
  const rows = parseCsv(csv);
  const header = rows[0].map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);
  const need = ["stay_id", "temperature", "heartrate", "resprate", "o2sat", "sbp", "dbp", "acuity", "chiefcomplaint"];
  for (const n of need) if (idx(n) < 0) throw new Error(`triage.csv is missing column '${n}'. Columns found: ${header.join(", ")}`);
  return rows.slice(1).map((r) => {
    const raw: Record<string, string> = {};
    header.forEach((h, i) => (raw[h] = r[i] ?? ""));
    const tF = num(r[idx("temperature")]);
    const acuity = num(r[idx("acuity")]);
    return {
      stayId: r[idx("stay_id")],
      vitals: {
        hr: num(r[idx("heartrate")]),
        rr: num(r[idx("resprate")]),
        spo2: num(r[idx("o2sat")]),
        sbp: num(r[idx("sbp")]),
        dbp: num(r[idx("dbp")]),
        // Fahrenheit -> Celsius. Implausible values are discarded later by the engine.
        tempC: tF === undefined ? undefined : fToC(tF),
      },
      complaint: r[idx("chiefcomplaint")] ?? "",
      acuity: acuity !== undefined && acuity >= 1 && acuity <= 5 ? Math.round(acuity) : null,
      raw,
    };
  });
}

/** edstays.csv: stay_id -> disposition and arrival transport. */
export function loadStays(csv: string): Map<string, { disposition: string; arrival: string }> {
  const rows = parseCsv(csv);
  const h = rows[0].map((x) => x.trim());
  const id = h.indexOf("stay_id"), d = h.indexOf("disposition"), a = h.indexOf("arrival_transport");
  if (id < 0 || d < 0) throw new Error("edstays.csv is missing stay_id or disposition");
  const m = new Map<string, { disposition: string; arrival: string }>();
  for (const r of rows.slice(1)) m.set(r[id], { disposition: (r[d] ?? "").trim(), arrival: a >= 0 ? (r[a] ?? "").trim() : "" });
  return m;
}
