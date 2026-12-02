# Relay rules (current: 2.1.1)

The threshold table below is from v2.0 and is unchanged in v2.1. v2.1 added observation rules and negation (see the end of this page).

Source of truth: `src/engine/rules.ts`. This page explains where each threshold comes from and how sure we are.
**These thresholds were fixed before the MIMIC-IV-ED Demo data was opened and were not tuned on it.** The commit
`0625901` is the commit that froze them; the evaluation was run after it, and `git diff 0625901 HEAD -- src/engine/rules.ts` shows any later change. Any later change to `rules.ts` must bump
`RULES_VERSION` and the results file records the version it was produced with.

Relay is a screening aid. It does not compute an ESI level. ESI depends on life-saving-intervention and expected-resource
judgements that vitals cannot supply.

## Outcomes

| Level | Meaning |
|---|---|
| CRITICAL | Pattern like ESI 1-2. Pre-alert the resuscitation team. |
| ELEVATED | Danger-zone style findings or a high-risk complaint. Physician review before routing. |
| ROUTINE (shown as NO HIGH-ACUITY SIGNAL in the app) | No high-acuity signal in **complete** core data. Not a statement that the patient is safe. |
| INSUFFICIENT_DATA | Core data missing or implausible and nothing present is already alarming. Relay refuses to guess. |
| OUT_OF_SCOPE | Under 18. No validated pediatric thresholds. Relay refuses. |

Core data for ROUTINE: HR, RR, SpO2, SBP, and AVPU or GCS (the app), plus age. A critical or elevated finding stands even
when other data is missing, because missing data can only block a reassuring call.

## Thresholds (adults)

| Rule | Threshold | Basis |
|---|---|---|
| E_HR / E_RR / E_SPO2 | HR > 100, RR > 20, SpO2 < 92% | ESI v4 "danger zone vitals" for adults (AHRQ handbook). Used only to raise concern. |
| C_SPO2 | SpO2 < 90% | Clinical convention for severe hypoxaemia. Author's choice. |
| C_SBP | SBP < 90 | Common hypotension/shock cut-off. Also the lowest NEWS2 band edge. |
| C_MAP | MAP < 65 | Surviving Sepsis Campaign target. |
| C_SI / E_SI | Shock index (HR/SBP) >= 1.2 critical, >= 1.0 elevated | Literature supports 0.9-1.0 as abnormal. The 1.2 critical cut is the author's choice. |
| C_HR | HR > 130 or < 40 | Author's choice, aligned with NEWS2 top band (>=131, <=40). |
| C_RR | RR > 30 or < 8 | Author's choice. NEWS2 scores >=25 and <=8 as 3 points. |
| C_AVPU / C_GCS | AVPU P or U, GCS <= 8 | Standard coma / airway-risk convention. |
| E_AVPU / E_GCS | AVPU V, GCS 9-13 | Standard. |
| E_SBP | SBP 90-99 | Author's choice (qSOFA uses <= 100). |
| E_TEMP | >= 39.5 or <= 35 C | Author's choice. |
| E_CC_* | High-risk complaint keywords (English and Egyptian Arabic) | Author's list in `HIGH_RISK_COMPLAINTS`. Crude string matching. |

"Author's choice" means a defensible convention reviewed by one clinician (the author, an intern), not a guideline
recommendation. A clinical advisory review would be the next step.

## Plausibility ranges (outside = treated as missing)

HR 20-300, RR 4-80, SpO2 50-100, SBP 40-300, DBP 15-200 and below SBP, Temp 25-45 C, GCS 3-15.

## Known limits

- Population-agnostic: athletes, beta-blocked patients, chronic lung disease and pregnancy are not modelled.
- Complaint matching is keyword based. Misspellings and unusual phrasing are not handled. Since v2.1, a negation word ("no", "denies", "مفيش") cancels a match only inside its own phrase (v2.1.1).
- Thresholds have never been validated on ambulance-measured data.

## Extractor freeze

`src/engine/extract.ts` and `src/engine/numberwords.ts` were frozen at commit `c230e00` and re-frozen at `212a84c` (BP range check), before the clinician-written handover test set (`data/handover_test.txt`) existed. `git diff c230e00 HEAD -- src/engine/extract.ts src/engine/numberwords.ts` shows any later change.

## Rules v2.1

v2.1 (`src/engine/rules.ts`, `OBSERVATIONS` and `isNegated`) adds paramedic observations and negation handling. Developed on ESI handbook chapter 9, frozen at commit `707c3cf` before chapter 10 was opened. v2.0 is kept unchanged in `src/engine/rules_v2_0.ts`.

## Rules v2.1.1

Safety fix from an external review, made after chapter 10 was opened: a negation applies only within its own comma-separated phrase and the last 30 characters. All evaluations were rerun and gave identical numbers.

## Extractor change

Also after review: blood-pressure extraction now requires SBP 40-300 and DBP 15-200 (so a date like 12/04 is not read as BP). New extractor freeze: commit `212a84c`. The handover test set is written after it.

## AI form-filling freeze (before the handover test set)

The AI prompt (`api/transcribe.ts`, prompt version `fill-1.0`) and the acceptance checks (`src/engine/aifill.ts`) were frozen at commit `7123683`, together with the extractor (unchanged since `212a84c`). The handover test set (`data/handover_test.txt`) was drafted after that commit with AI assistance; it was reviewed by the author (an ED intern) on 2026-12-02, as its header records. v2 replaced three cases for coverage after a rules-only dry run on v1 had been seen; no AI result existed at that point. Scoring rules (`src/eval/handoverset.ts`: "none" matches any way of saying none; Arabic letter variants unified) were fixed before any AI result was collected. `git diff 7123683 HEAD -- api/transcribe.ts src/engine/aifill.ts src/engine/extract.ts src/engine/numberwords.ts` shows any later change. AI answers are collected once from the live server and committed as `data/handover_ai_cache.json`, so the comparison re-scores offline.
