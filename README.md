# Relay

**Pre-arrival triage support and ambulance-to-ED handover.** **Relay starts triage in the ambulance, before arrival. The ED nurse still makes the final call.** It moves the handover earlier, keeps it complete, and refuses to guess when data is missing.

Research prototype for the *AI for Medicine* student hackathon. Not a medical device. Not clinical advice.

Live demo: **https://relay-v2-eight.vercel.app** (with AI speech-to-text and AI form filling) · mirror without the AI server (fixed rules only): https://mohamedjalilo.github.io/RELAY-V2/
No install and no API key needed by the viewer. The demo paramedic (EMS001) is signed in automatically.

## Results at a glance

- **Handover:** on 25 typed test handovers (229 stated facts), AI filling plus code checks put 96.1% of facts on the card with 0 wrong and 0 invented values among the scored fields (fixed rules alone: 87.8%). Speech recognition was not measured.
- **Missing data:** when a vital sign was removed or corrupted, Relay never turned an alarm into ROUTINE (0 of 788); NEWS2 >= 5 and Shock Index did.
- **Triage flag:** about 70% of ESI 1-2 patients flagged on MIMIC and on held-out handbook cases. It also over-flags and misses some, so it supports the nurse and does not replace the nurse.

## For reviewers: where to look

| What | File |
|---|---|
| Triage rules v2.1.1 (what raises or blocks a call) | `src/engine/rules.ts` |
| Frozen first version for comparison | `src/engine/rules_v2_0.ts` |
| Transcript to form fields: AI proposals and the checks that accept or reject them | `src/engine/aifill.ts`, `tests/aifill.test.ts` |
| Transcript to form fields: fixed-rule fallback (no language model) | `src/engine/extract.ts`, `src/engine/numberwords.ts` |
| ID / phone scrubbing | `src/engine/redact.ts` |
| IMIST-AMBO handover card | `src/engine/handoff.ts` |
| Baselines (NEWS2, Shock Index) | `src/engine/baselines.ts` |
| MIMIC evaluation | `src/eval/evaluate.ts` → `public/evaluation_results.json` |
| ESI handbook evaluation | `src/eval/evaluate_esi.ts`, `src/eval/esiHandbook.ts` → `public/esi_ch9_results.json`, `public/esi_ch10_results.json` |
| Gemini proxy: speech-to-text, field proposals, second read (prompts are in this file) | `api/transcribe.ts` |
| Screens | `src/ui/Ems.tsx` (ambulance), `src/ui/Ed.tsx` (hospital), `src/ui/Eval.tsx` |
| Tests (64) | `tests/` |
| Threshold sources and freeze commits | `docs/RULES.md` |
| Published evidence on handover information loss (the problem, not Relay) | `docs/EVIDENCE.md` |
| Data source and license | `data/README.md` |

Quick check: `npm ci && npm test && npm run eval` reproduces the MIMIC results file byte for byte except the Node version field.

## The problem

In many emergency systems (including emergency departments in Egypt, by observation, not measured) the hospital learns about a patient only when the ambulance arrives, and the crew reports out loud at the bedside while the team is already working. That costs **time** (preparation starts at the door, not during the drive) and **information** (in published studies about a quarter to a half of a spoken handover is lost). Relay sends a structured card, with the paramedic's original words, to the hospital **before arrival**. Evidence and its limits: [`docs/EVIDENCE.md`](docs/EVIDENCE.md).

A second, specific risk: simple early-warning scores silently count a missing or garbled vital sign as normal. Relay returns **INSUFFICIENT DATA** instead.

Intended hardware is a headset with a noise-cancelling microphone so the paramedic can talk with both hands on the patient; this is not built or tested. The demo uses the device microphone.

## What it does

Two linked screens (one page, split, or two browser windows that sync live):

1. **Ambulance:** the paramedic speaks, types or pastes the radio report. When the paramedic stops recording, one Gemini call writes down the words and **proposes** form fields, each with a quote copied from the words. Relay accepts a proposal only if the quote is really in the words, the number is in the quote and the value is plausible; the rest are listed as rejected. The original words are then **locked** (time, paramedic, SHA-256 fingerprint) and travel to the hospital. Fields changed by hand are marked "manually audited" and logged. A "Double check" button runs an independent second read. Without the AI server, fixed rules (English and Egyptian Arabic) fill the fields instead. Relay builds an **IMIST-AMBO** handover card, scrubs national IDs and phone numbers from free text, and shows a rules-based result with the exact rules that fired.
2. **Hospital:** the ED board receives the card with a countdown to arrival. A clinician confirms or overrides (a written reason is required for an override). Every action is logged.

Outcomes: `CRITICAL`, `ELEVATED`, `ROUTINE` (shown as **NO HIGH-ACUITY SIGNAL** in the app), `INSUFFICIENT DATA`, `OUT OF SCOPE (under 18)`. The code and result files use `ROUTINE`.
The language model only writes down words and proposes field values. It never sets the alert level: the fixed rules do. Rules and sources: [`docs/RULES.md`](docs/RULES.md).

## Run it

```bash
npm ci
npm run dev        # app on http://localhost:5173
npm test           # 64 unit and property tests
npm run eval       # reproduces public/evaluation_results.json from data/triage.csv
npm run eval:handover  # re-scores the 25-case handover test from the committed AI answers
npm run build      # static site in dist/
```

Requires Node 22. Running, testing and reproducing the evaluation need no API key. Only the AI function on the Vercel deployment needs `GEMINI_API_KEY`.

## Evaluation (one command: `npm run eval`)

- **Task:** flag patients the ED nurse later assigned ESI 1-2, using only vitals and chief complaint.
- **Reference:** nurse-assigned ESI (`acuity`) in MIMIC-IV-ED Demo v2.2 `triage.csv` (see [`data/README.md`](data/README.md)).
- **Comparison:** NEWS2 >= 5 and Shock Index >= 1.0, plus Relay with and without complaint text.
- **Metrics:** sensitivity (abstentions counted as misses), confident misses, over-triage (ESI 3-5 flagged), abstention rate, 95% Wilson intervals, a nurse-ESI by Relay-level table, and the list of failure cases.
- **Stress test:** each complete case loses or corrupts one core vital (seed `20261204`); we count alarmed cases that end up reassuring.
- **Reproducibility:** fixed seed, rules version and dataset SHA-256 are written into `evaluation_results.json`. The rules were frozen (commit `0625901`) before the data was opened and were not tuned on it.

**Sample:** MIMIC-IV-ED Demo v2.2 `triage.csv` has 222 ED stays from 100 patients. 207 have a nurse-assigned ESI: ESI 1 = 18, ESI 2 = 97, ESI 3 = 90, ESI 4 = 2, ESI 5 = 0. So 115 of 207 (55.6%) are ESI 1-2 and almost every "negative" is an ESI 3 patient. This is a very sick sample; it cannot tell us how Relay behaves on low-acuity patients.

| Method | Sensitivity for ESI 1-2 (abstain = miss) | Confident misses | ESI 3-5 flagged | Abstained | Share of all stays flagged |
|---|---|---|---|---|---|
| **Relay v2.1.1, CRITICAL or ELEVATED** | 69.6% (61-77) | 25.2% (18-34) | 40.2% (31-50) | 3.4% | 56.5% |
| Relay v2.0 (frozen first version) | 68.7% (60-76) | 26.1% (19-35) | 40.2% (31-50) | 3.4% | 56.0% |
| Relay, CRITICAL only | 15.7% (10-23) | 79.1% (71-86) | 0.0% (0-4) | 3.4% | 8.7% |
| Relay, vitals only (no complaint) | 46.1% (37-55) | 47.0% (38-56) | 31.5% (23-42) | 4.3% | 39.6% |
| NEWS2 >= 5 | 10.4% (6-17) | 89.6% | 0.0% | 0% | 5.8% |
| Shock Index >= 1.0 | 13.9% (9-21) | 86.1% | 3.3% | 0% | 9.2% |
| NEWS2 >= 3 (post hoc) | 28.7% (21-38) | 71.3% | 9.8% | 0% | 20.3% |
| NEWS2 >= 1, any abnormal vital (post hoc) | 72.2% (63-80) | 27.8% | 52.2% | 0% | 63.3% |
| ESI danger-zone vital (post hoc) | 40.0% (32-49) | 60.0% | 29.3% | 0% | 35.3% |

95% Wilson intervals in brackets. "Post hoc" baselines were added after seeing the first results, because NEWS2 >= 5 and Shock Index >= 1.0 flag very few patients and are not a fair comparison for a method that flags many.

**What this means, honestly**
- Vitals alone find few ESI 1-2 patients here: most of them look stable at the triage desk. Adding chief-complaint matching lifts Relay from 46% to about 70%, but it also flags 56% of all patients. A method that flagged a random 56% would catch about 56%.
- Relay's sensitive setting is **not shown to be more accurate** than "any abnormal vital" (72.2%); the difference is inside the intervals. Do not claim better accuracy.
- Relay called ROUTINE on 29 of the 115 ESI 1-2 stays and abstained on 6. A ROUTINE label must never be read as safe.
- **Where Relay does differ:** it refuses when data is missing instead of guessing. In the stress test (788 trials per perturbation on 197 complete stays, seed 20261204) Relay turned an alarmed case into ROUTINE 0 times when a vital was removed or corrupted, while NEWS2 >= 5 lost its flag 22 times (value removed) and 1 time (garbage), and Shock Index >= 1.0 lost it 36 and 28 times. Zero is by design and unit-tested; the evidence here is that the design works and that simple scores do fail this way.

**Nurse, Relay, and the real outcome.** The nurse's ESI is a judgement, not truth, so we also used what actually happened (`edstays.csv` disposition: admitted or transferred vs sent home; 202 stays, 117 by ambulance):

| Who flagged | Admitted caught | Sent-home flagged | Ambulance arrivals: admitted caught |
|---|---|---|---|
| Nurse (ESI 1-2) | 66% (58-73) | 34% (24-47) | 70% (60-79) |
| Relay v2.1.1 (CRITICAL or ELEVATED) | 63% (55-71) | 43% (31-56) | 65% (55-74) |
| Any abnormal vital (NEWS2 >= 1) | 67% (59-74) | 57% (44-69) | 69% (59-78) |

**As a second reader (post hoc):** nurse alone caught 66.0% (58-73) of admitted patients; nurse or Relay caught 81.9% (75-87), i.e. 23 more admitted patients, at the cost of 13 more sent-home patients flagged (34.5% → 56.9%). This analysis was chosen after seeing the results.

Relay and the nurse disagreed on 71 stays: 27 of 35 flagged only by the nurse were admitted, and 23 of 36 flagged only by Relay were admitted. Relay is roughly comparable to the nurse here, not better, and admission is itself an imperfect outcome.

Full numbers, the nurse-ESI by Relay-level table and the failure cases: the **Evaluation** tab and `public/evaluation_results.json`.

### What the evaluation cannot tell you

In MIMIC, Relay saw only triage vitals and a short nurse-written chief complaint. It did not get what a paramedic would also report: skin colour, sweating, work of breathing, how the patient looks. In real use these go into the transcript and notes. The evaluation may therefore understate what Relay would see in practice; it cannot tell us by how much.


207 labelled stays from 100 patients is small and the intervals are wide, and the sample is mostly ESI 1-3. Vitals are ED triage values, not ambulance values. The reference is a nurse's
judgement. Adults only. One US hospital. No consciousness field in the dataset. Relay does not predict ESI levels and must not
be read as an ESI calculator.

## ESI handbook cases: rules v2.1 with paramedic observations

MIMIC has vitals and a short complaint only. What a paramedic also reports (skin colour, sweating, work of breathing, mental state, anticoagulants after a fall, airway threat) is in the narrative cases of the **ESI v4 Implementation Handbook** (AHRQ 2012). Rules **v2.1** add these observations and ignore negated phrases ("denies chest pain"). They were written while looking at **chapter 9** (practice cases, development) and frozen at commit `707c3cf`; only then was **chapter 10** (competency cases, held-out) opened.

| Set and rules | ESI 1-2 + ESI 3-5 (adults) | Sensitivity (strict) | Confident misses | ESI 3-5 flagged | Abstained |
|---|---|---|---|---|---|
| Ch. 9 (development), v2.0 | 32+45 | 62.5% (45-77) | 9.4% (3-24) | 15.6% (8-29) | 35.1% (25-46) |
| Ch. 9 (development), v2.1 | 32+45 | 84.4% (68-93) | 6.2% (2-20) | 13.3% (6-26) | 28.6% (20-39) |
| **Ch. 10 (held-out), v2.0** | 17+22 | 64.7% (41-83) | 17.6% (6-41) | 22.7% (10-43) | 10.3% (4-24) |
| **Ch. 10 (held-out), v2.1** | 17+22 | 70.6% (47-87) | 11.8% (3-34) | 22.7% (10-43) | 10.3% (4-24) |

95% Wilson intervals. Under-18 cases are out of scope. Chapter 9 is optimistic because the rules were written on it; the held-out chapter 10 result is the honest one, and with 17 ESI 1-2 adult cases it is very uncertain. The chapter 10 parser had a bug on the first run (Set A texts paired with Set B answers); it was fixed and rerun, and the rules were not changed. On MIMIC (no observations available) v2.1 = 69.6% vs v2.0 = 68.7%.

**v2.1.1 safety fix (after chapter 10 was opened).** An external review found that a negation could carry across a comma: "No trauma, chest pain radiating to left arm" hid the chest pain. v2.1.1 limits a negation to its own phrase. It was found and fixed after the held-out test, so it is not held-out; rerunning every evaluation gave the same numbers as v2.1 (chapter 9, chapter 10 and MIMIC). The v2.1 held-out output is kept as `public/esi_ch10_results_v2.1_heldout.json` (its `currentRulesVersion` is 2.1.0); its results are identical, case by case, to `public/esi_ch10_results.json` produced with 2.1.1, because the fix changed no chapter-10 case.

Reproduce: download the free handbook PDF (AHRQ Publication No. 12-0014, e.g. from govinfo.gov), install poppler (`pdftotext`), then `npx tsx src/eval/evaluate_esi.ts --pdf handbook.pdf --chapter 10`. The handbook text is not redistributed here.

## Handover completeness (the core claim)

`npm run eval:handover` reads `data/handover_test.txt`: handovers written and reviewed by a medical student in English and Egyptian Arabic, with the values actually said. It reports how many stated fields reach the card correctly, how many are wrong or missed, and how many values were **invented** for things never said. The extractor was frozen before the set was written (see `docs/RULES.md`). Format: `data/handover_test.TEMPLATE.txt`.

**Result (25 cases, 229 stated fields; 95% Wilson intervals in the app):**

| Method | Captured | Wrong | Missed | Invented |
|---|---|---|---|---|
| Fixed rules (offline) | 87.8% | 2.6% | 9.6% | 0 |
| Gemini proposals after acceptance checks | 96.1% | 0 | 3.9% | 0 |

The acceptance checks blocked 4 AI proposals before scoring: a temperature of 41.9 read from "٣٩.٤" (wrong), a GCS of 12 inferred from "not focused" (never said), and two correct values whose number was spelled out in words ("thirty four point five", "a quarter of an hour"), so the checks cost some recall. Limits: 25 cases written by one person, text only (speech recognition is not measured), small enough that the intervals are wide, and the AI answers came from three Gemini models because of free-tier quotas. AI answers are in `data/handover_ai_cache.json`; `npm run eval:handover` re-scores them offline.

## Who benefits, and who could be harmed

Full text in `docs/DEVPOST.md`. In short: ED teams and paramedics may gain a faster, structured handover; harm
comes from over-trust of a ROUTINE label, alarm fatigue, wrong handling of groups the thresholds do not model, free-text privacy
leaks, and automation bias.

## AI speech-to-text and form filling (Vercel only)

`api/transcribe.ts` is a small Vercel Function with three tasks, all at temperature 0 with a fixed JSON schema (prompt version `fill-1.0`):
- `audio`: one call per recording returns the transcript **and** proposed fields (one call saves quota);
- `text`: proposed fields for a typed or pasted handover;
- `verify`: the "Double check" second read, with a different prompt and the larger Flash model first.

Every proposal must carry a verbatim quote. `src/engine/aifill.ts` rejects a proposal when the quote is not in the transcript, the number is not in the quote, the value is implausible (the same ranges the rules use) or the systolic is not above the diastolic. While recording, the browser's own dictation shows a grey live draft and fixed rules fill the fields live; both are replaced when the recording stops. If the AI fails, the browser draft and fixed rules are used. The key is the `GEMINI_API_KEY` environment variable on the server and never reaches the browser. Limits: about 60 s of audio per request, 12 requests per minute per IP (best effort).
Accuracy of AI filling was measured on typed transcripts only (see the handover results above); speech-to-text accuracy has not been measured. Every filled field is highlighted for confirmation.

**What the checks do not catch.** For numeric fields the value must appear in the quote. For text fields (complaint, findings, treatment, allergies, medications, background) the check only confirms that the quote is in the transcript, not that the value matches the quote. A number can also be quoted correctly but put in the wrong field. The paramedic's review is still required.

## Privacy

Cases, handover cards and the audit log stay in the browser (`localStorage` and a `BroadcastChannel` so two windows can sync): no database, no account, no analytics. The one server part is the optional `/api/transcribe` function on the Vercel deployment: when you press Record (or lock typed text), the audio clip or text is sent through it to Google Gemini to write down the words and propose field values, and the result comes back to the browser. The GitHub Pages mirror has no server part. There is no patient name field. Pattern scrubbing removes national IDs, phone numbers, e-mails and
"name is ..." phrases but **cannot** find a bare name. Optional dictation uses the browser's speech service, which may send audio
to its vendor.

**Audio is not scrubbed.** The recording is sent as spoken, so anything said in it reaches Google. This demo uses the free Gemini tier, whose [terms](https://ai.google.dev/gemini-api/terms) allow Google to use submitted content to improve its products and tell users not to send personal or sensitive information; they also exclude use in clinical practice. **Use invented cases only.** A real deployment would need speech-to-text that runs on the device or inside the health system, or a contracted service with a data protection agreement and approval for clinical use. None of this is built.

## Known limitations

Adult thresholds only. Several thresholds are a medical student's judgement, not a guideline (listed in `docs/RULES.md`). Keyword
complaint matching handles simple negation ("denies", "no", "مفيش") within one phrase only; it can still be fooled by unusual phrasing. No real ambulance data. No field testing. This demo has no authentication.

## What I would do with another month

Validate on real ambulance handovers (not narrative teaching cases), add clinician-reviewed pediatric thresholds, build noise-robust voice
capture and ECG upload (neither exists today), run a usability study with paramedics and ED nurses, and add a secure backend.

## Attribution

- MIMIC-IV-ED Demo v2.2: Johnson, Bulgarelli, Pollard, Celi, Mark, Horng. PhysioNet. ODbL. Goldberger et al., Circulation 2000.
- NEWS2: Royal College of Physicians, 2017. ESI: Gilboy N, Tanabe P, Travers D, Rosenau AM. ESI Version 4 Implementation Handbook, 2012 edition, AHRQ Publication No. 12-0014 (practice and competency cases used for evaluation; not redistributed). ENA v5.
- IMIST-AMBO: Iedema et al., BMJ Quality & Safety 2012.
- Speech-to-text and field proposals (Vercel deployment only): Google Gemini API (current Flash model chosen at run time; free tier).
- Libraries: React, Vite, Tailwind CSS, Vitest, tsx.
- Code in this repository was written with AI assistance (Claude, Anthropic) and reviewed by a medical student.
- Relay v1 (Colab prototype, DSH Hacks V2): https://github.com/Mohamedjalilo/RELAY. v2 is a rewrite: new architecture, rules and evaluation.
