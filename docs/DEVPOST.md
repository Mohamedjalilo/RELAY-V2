# Devpost write-up (draft; paste into the Devpost form)


## One-line
Relay starts triage in the ambulance, before arrival, and delivers a complete handover to the ED. The ED nurse still makes the final call.

## Problem and who has it
An ambulance crew reports to the emergency department by radio, under noise and time pressure. Details are lost, the receiving team learns the severity late, and has little time to prepare. Patients on the way in, paramedics who give the report, and ED staff who receive it are affected. Simple early-warning scores add a specific risk: when a vital sign is missing or garbled they silently count it as normal.

## Method
Relay turns a spoken or typed handover into an IMIST-AMBO card. Fixed extraction rules (English and Egyptian Arabic) fill the fields; the paramedic checks every filled field. National IDs and phone numbers are scrubbed. A transparent rules engine returns CRITICAL, ELEVATED, NO HIGH-ACUITY SIGNAL, INSUFFICIENT DATA or OUT OF SCOPE (under 18) and lists the exact rules that fired. Missing or implausible vitals produce INSUFFICIENT DATA, never "normal". A hospital clinician confirms or overrides each case, and an override needs a written reason. No language model is used in any decision.
Derived values: MAP = DBP + (SBP - DBP) / 3; Shock Index = HR / SBP.

## Evaluation
- Metric: sensitivity for nurse-assigned ESI 1-2 (abstentions counted as misses), confident misses, over-triage of ESI 3-5, abstention rate, 95% Wilson intervals.
- Measurement: `npm run eval` on MIMIC-IV-ED Demo v2.2 `triage.csv` (222 stays, 207 with a nurse-assigned ESI), compared with NEWS2 >= 5 and Shock Index >= 1.0. Rules were frozen (commit `0625901`) before the data was opened.
- Stress test: seeded removal or corruption of one core vital per case; count alarmed cases that become reassuring.
- Result: see the table in README.md. At the sensitive setting Relay v2.1.1 flagged 56.5% of stays and caught 69.6% (95% CI 61-77) of ESI 1-2 patients (v2.0: 68.7%), with 25% confident misses and 3.4% abstentions; the simple baseline 'any abnormal NEWS2 component' caught 72.2% while flagging 63%, so accuracy is not shown to be better. As a second reader (post hoc), nurse or Relay caught 81.9% of admitted patients versus 66.0% for the nurse alone (23 more), at the cost of 13 more sent-home patients flagged. Against the real outcome (admitted vs sent home, 202 stays), the nurse caught 66% of admitted patients, Relay 63%, any abnormal vital 67%. Relay's difference is abstention: 0 of 788 corrupted-vital trials turned an alarm into ROUTINE, against 22 (NEWS2 >= 5) and 36 (Shock Index >= 1.0) when a value was removed.
- Missing input: In MIMIC, Relay saw only triage vitals and a short nurse-written chief complaint. It did not get what a paramedic would also report: skin colour, sweating, work of breathing, how the patient looks. In real use these go into the transcript and notes. The evaluation may therefore understate what Relay would see in practice; it cannot tell us by how much.
- ESI handbook cases with paramedic-style observations: rules v2.1 were written on chapter 9 and frozen before chapter 10 was opened. Held-out chapter 10 (39 adult cases, 17 ESI 1-2): sensitivity 70.6% (47-87) vs 64.7% (41-83) for v2.0; confident misses 11.8% (3-34); ESI 3-5 flagged 22.7% (10-43). Chapter 9 (development) was 84.4% (68-93), which shows the optimism of tuning.
- When it stops being useful: tiny sample; ED rather than ambulance vitals; adults only; one US hospital; nurse judgement as reference; Relay does not predict ESI.

## Who benefits, and who could be harmed
Benefit: ED teams get a structured card and an explained early flag; paramedics get a faster handover; crews with a failing sensor are told the data is unusable.
Harm from an error: a missed critical patient if staff over-trust a ROUTINE label; alarm fatigue from over-triage; wrong handling of groups the thresholds do not model (athletes, chronic lung disease, beta-blocked patients); privacy leaks through free text (a bare name cannot be detected); automation bias from a confident colour badge.

## Limitations
Adult thresholds only; several thresholds are the author's judgement (see `docs/RULES.md`); keyword matching handles simple negation within one phrase only; extraction rules cover a limited set of phrasings and were only unit-tested on invented transcripts; no real ambulance data; no field testing; no authentication in this demo.

## What I would do with another month
Validate on real ambulance handovers; clinician-reviewed pediatric thresholds; noise-robust voice capture and ECG upload (neither exists today); a usability study with paramedics and ED nurses; a secure backend with audit storage; pull the patient's history from a national record (for example NHS) after consent; live map and traffic-based ETA and distance (Google Maps), and suggesting another hospital when the nearest is full; measure the real accuracy of voice-to-field extraction.

## Attribution
Speech-to-text (optional): Google Gemini API, transcription only. MIMIC-IV-ED Demo v2.2 (Johnson, Bulgarelli, Pollard, Celi, Mark, Horng), PhysioNet, ODbL; Goldberger et al., Circulation 2000. NEWS2: Royal College of Physicians 2017. ESI: AHRQ handbook v4, ENA v5. IMIST-AMBO: Iedema et al., BMJ Quality & Safety 2012. React, Vite, Tailwind CSS, Vitest, tsx. Code written with AI assistance (Claude, Anthropic) and reviewed by the author. Relay v1 (DSH Hacks V2): github.com/Mohamedjalilo/RELAY.


## Note on rules versions
v2.0 was evaluated first on MIMIC. v2.1 added paramedic observations, written on ESI handbook chapter 9 and frozen before chapter 10. v2.1.1 is a safety fix from an external review (a negation no longer carries across a comma); it was made after chapter 10 was opened and produced identical numbers on every set.
