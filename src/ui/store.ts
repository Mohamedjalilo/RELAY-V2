import { useSyncExternalStore } from "react";
import type { HandoffCard } from "../engine/handoff";
import type { Level } from "../engine/types";

export interface AuditEntry { at: number; actor: string; action: string }
/** The paramedic's original words, locked when recording stops (or when typed text is locked). Never edited afterwards. */
export interface TranscriptRecord { text: string; sha256: string; at: number; by: string; source: string; lang: "en" | "ar" }
/** A field the paramedic changed by hand after it was filled automatically. */
export interface FieldEdit { at: number; by: string; field: string; from: string; to: string; filledBy: "AI" | "rules" }
export type Provenance = "AI" | "rules" | "manual";
export interface CaseRecord {
  id: string;
  card: HandoffCard;
  paramedic?: string;
  status: "incoming" | "confirmed" | "overridden";
  overrideLevel?: Level;
  note?: string;
  audit: AuditEntry[];
  transcript?: TranscriptRecord;
  provenance?: Record<string, Provenance>;
  edits?: FieldEdit[];
  resus?: { at: number; by: string };
}

const KEY = "relay.v2.cases";
const listeners = new Set<() => void>();
let cache: CaseRecord[] | null = null;
const chan = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("relay-v2") : null;

function read(): CaseRecord[] {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { cache = []; }
  return cache!;
}
function write(next: CaseRecord[]) {
  cache = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable: state stays in memory */ }
  chan?.postMessage("changed");
  listeners.forEach((l) => l());
}
function refresh() { cache = null; listeners.forEach((l) => l()); }
chan && (chan.onmessage = refresh);
if (typeof window !== "undefined") window.addEventListener("storage", (e) => e.key === KEY && refresh());

export const store = {
  add(rec: CaseRecord) { write([rec, ...read()]); },
  update(id: string, fn: (c: CaseRecord) => CaseRecord) { write(read().map((c) => (c.id === id ? fn(c) : c))); },
  clear() { write([]); },
};

export function useCases(): CaseRecord[] {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    read,
    () => [],
  );
}
