# Devpost write-up

## One-line
Relay starts triage in the ambulance, before arrival, and delivers a structured handover to the ED. The ED nurse still makes the final call.

## Problem and who has it
An ambulance crew reports to the emergency department by radio, under noise and time pressure. Details are lost: in published studies only about 73% of key trauma handover items reached the hospital record (Carter et al., 2009), and ED staff retained about half of a verbal handover (Talbot and Bleetman, 2007); sources in `docs/EVIDENCE.md`. In practice, the receiving team learns the severity late, and has little time to prepare. Patients on the way in, paramedics who give the report, and ED staff who receive it are affected. Simple early-warning scores add a specific risk: when a vital sign is missing or garbled they silently count it as normal.

## Method
Relay turns a spoken or typed handover into an IMIST-AMBO card. On the Vercel deployment, one Google Gemini call (`temperature 0`, fixed JSON schema) writes down the recording and proposes form fields, each with a verbatim quote; a proposal is accepted only if its quote is in the transcript, its number is in the quote and the value is plausible. The original words are locked with a timestamp, the paramedic's ID and a SHA-256 fingerprint; hand edits are marked and logged; a Double check button runs an independent second read. Without the server, deterministic extraction rules (English and Egyptian Arabic) fill the fields. The paramedic reviews every filled field. National IDs, phone numbers, emails, and explicit "name is" phrases are scrubbed from free text. A transparent rules engine returns CRITICAL, ELEVATED, ROUTINE (shown as NO HIGH-ACUITY SIGNAL in the UI), INSUFFICIENT DATA, or OUT OF SCOPE (under 18) and lists the rules that fired. A positive finding stands even when other data is missing, whereas missing or implausible core data blocks a reassuring ROUTINE call. A hospital clinician confirms or overrides each case (a written reason is required to override), and every action is logged. The language model only transcribes and proposes field values; it makes no clinical or triage decision.
Derived values: MAP = DBP + (SBP - DBP) / 3; Shock Index = HR / SBP.

## Evaluation
The path of the evaluation, in order (the Evaluation page of the app shows the same story with all numbers and a glossary):
1. **Rules written and frozen first** (commit `0625901`), before any evaluation data was opened.
2. **Test 1, MIMIC-IV-ED** (a widely used public emergency-department database from MIT and Beth Israel Deaconess Medical Center, on PhysioNet): weak result, 69.6% of patients the nurse called ESI 1-2 flagged, 25.2% confident misses. ESI is the five-level US triage scale; 1-2 means high acuity. We did not tune to this result.
3. **Finding:** that database has no paramedic observations (skin colour, work of breathing), so rules ignored what a paramedic would say.
4. **Test 2, ESI Implementation Handbook v4, chapter 9** (published by AHRQ, a US federal health agency; practice cases with expert answers): used as the development set, to add observation rules and negation. Optimistic by construction.
5. **Test 3, handbook chapter 10, held-out:** rules were frozen (`707c3cf`) before this chapter was opened. Sensitivity 64.7% to 70.6% (95% CI 47-87); the direction is right, the evidence is not conclusive.
6. **Review fix and extra tests:** an external reviewer found a negation bug (fixed in v2.1.1, all results re-run, identical); a fault-injection test and a 25-case handover-extraction test (rules vs AI with acceptance checks) were added.

- Metric: sensitivity for nurse-assigned ESI 1-2 (abstentions counted as misses), confident misses, over-triage of ESI 3-5, abstention rate, and 95% Wilson intervals.
- Measurement: `npm run eval` on MIMIC-IV-ED Demo v2.2 `triage.csv` (222 stays, 207 with a nurse-assigned ESI), compared with NEWS2 >= 5 and Shock Index >= 1.0 (plus post hoc baselines). Rules were frozen (commit `0625901`) before the data was opened; extractor freeze commits are recorded in `docs/RULES.md`.
- Stress test: 788 single-vital drop trials and 788 single-vital corruption trials across 197 complete stays (seed `20261204`); count alarmed cases that become reassuring.
- Result: see the table in README.md. At the sensitive setting Relay v2.1.1 flagged 56.5% of stays and caught 69.6% (95% CI 61-77) of ESI 1-2 patients (v2.0: 68.7%), with 25.2% confident misses and 3.4% abstentions; the post hoc baseline 'any abnormal NEWS2 component' caught 72.2% while flagging 63.3%, so superior accuracy is not shown. As a second reader (post hoc), nurse or Relay caught 81.9% of admitted patients versus 66.0% for the nurse alone (23 more), at the cost of 13 more sent-home patients flagged. Against disposition (`edstays.csv`, 202 stays with known outcome), the nurse caught 66% of admitted patients, Relay 63%, and any abnormal vital 67%. Relay's difference is abstention under missing/corrupt vitals: 0 of 788 trials in each stress test turned an alarm into ROUTINE, against 22 (value removed) and 1 (garbage) for NEWS2 >= 5, and 36 and 28 for Shock Index >= 1.0.
- Missing input: In MIMIC, Relay saw only triage vitals and a short nurse-written chief complaint, without paramedic observations (skin colour, sweating, work of breathing, mental state). It may therefore understate what Relay sees in practice, by an unmeasured amount.
- ESI handbook cases with paramedic-style observations: rules v2.1 added observation rules and single-phrase negation on chapter 9 and were frozen (commit `707c3cf`) before chapter 10 was opened. Held-out chapter 10 (39 adult cases, 17 ESI 1-2): sensitivity 70.6% (47-87) vs 64.7% (41-83) for v2.0; confident misses 11.8% (3-34); ESI 3-5 flagged 22.7% (10-43). Chapter 9 (development) was 84.4% (68-93), illustrating development optimism.
- Handover completeness (the core claim): `npm run eval:handover` scores how many stated fields reach the card correctly, how many are wrong or missed, and how many are invented. The extractor was frozen (commit `212a84c`) before the author-written test set; on 25 author-written cases (229 stated fields) the fixed rules captured 87.8% with 2.6% wrong, and Gemini proposals after the acceptance checks captured 96.1% with 0 wrong and 0 invented. The checks blocked 4 proposals, one of them a wrong temperature. Text only, one author, wide intervals.
- When it stops being useful: small sample with wide confidence intervals; ED triage rather than pre-hospital vitals; adults only; single US hospital; nurse judgement as reference; Relay does not predict ESI levels.

## Who benefits, and who could be harmed
Benefit: ED teams get a structured IMIST-AMBO card and rule-level explanations before arrival; paramedics get a faster, more structured handover; crews with a failing sensor get explicit refusal instead of a false reassurance.
Harm from an error: a missed critical patient if staff over-trust a ROUTINE / NO HIGH-ACUITY SIGNAL label; alarm fatigue from over-triage; unmodelled physiology in special groups (athletes, chronic lung disease, beta-blockade, pregnancy); privacy leaks through free text (a bare name without a trigger phrase cannot be detected); automation bias from prominent status badges.

## Limitations
Adult thresholds only; several thresholds reflect the author's clinical judgement rather than a formal guideline (see `docs/RULES.md`); keyword and negation matching operate within a single phrase and can miss unusual phrasing or misspellings; extraction rules cover a limited set of phrasings and were unit-tested on invented transcripts; no real ambulance data; no field testing; no real authentication or backend persistence in this demo.

## What I would do with another month
Evaluate on a larger set of realistic or real ambulance handovers; add clinician-reviewed pediatric thresholds; build noise-robust voice capture and ECG upload (neither exists today); run a usability study with paramedics and ED nurses; add a secure backend with persistent audit storage; integrate consented history retrieval and live traffic/routing ETA; and measure real-world voice-to-field extraction accuracy.

## Attribution
- Speech-to-text and field proposals (Vercel deployment only): Google Gemini API (current Flash model chosen at run time; free tier).
- MIMIC-IV-ED Demo v2.2: Johnson, Bulgarelli, Pollard, Celi, Mark, Horng. PhysioNet. ODbL. Goldberger et al., Circulation 2000.
- NEWS2: Royal College of Physicians, 2017. ESI: Gilboy N, Tanabe P, Travers D, Rosenau AM. ESI Version 4 Implementation Handbook, 2012 edition, AHRQ Publication No. 12-0014 (practice and competency cases used for evaluation; not redistributed). ENA v5.
- IMIST-AMBO: Iedema et al., BMJ Quality & Safety 2012.
- Libraries and tooling: React, Vite, Tailwind CSS, Vitest, tsx; 53 unit and property tests.
- Code in this repository was written with AI assistance (Claude, Anthropic) and reviewed by the author.
- Relay v1 (Colab prototype, DSH Hacks V2): https://github.com/Mohamedjalilo/RELAY. v2 is a rewrite with new architecture, rules, and evaluation.

## Note on rules versions
v2.0 was evaluated first on MIMIC. v2.1 added paramedic observations and single-phrase negation, developed on ESI handbook chapter 9 and frozen at commit `707c3cf` before chapter 10 was opened. v2.1.1 (current) is a post-review safety fix that restricts negation to its own phrase and a 30-character look-back window; at the same time the extractor gained SBP/DBP plausibility bounds; it was applied after chapter 10 was opened and gave identical numbers across MIMIC and ESI chapters 9 and 10 (the original v2.1 held-out chapter 10 output is kept in `public/esi_ch10_results_v2.1_heldout.json`).
