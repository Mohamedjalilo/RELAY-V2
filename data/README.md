# Data

`triage.csv` is the file `triage.csv` from **MIMIC-IV-ED Demo v2.2** (222 ED stays from 100 patients), decompressed from `ed/triage.csv.gz` without other changes. The ODbL license text is in `LICENSE-MIMIC-IV-ED-DEMO.txt`.

- Source: https://physionet.org/content/mimic-iv-ed-demo/2.2/
- Authors: Johnson A, Bulgarelli L, Pollard T, Celi LA, Mark R, Horng S. Released by the MIT Laboratory for Computational Physiology.
- License: the demo is an open dataset released under the Open Database License (ODbL) v1.0. Check the license on the source page before reuse; attribution is required.
- Please also cite: Goldberger A, et al. PhysioBank, PhysioToolkit, and PhysioNet. Circulation 2000.

Columns used: `stay_id`, `temperature` (degrees Fahrenheit), `heartrate`, `resprate`, `o2sat`, `sbp`, `dbp`, `acuity` (nurse-assigned ESI 1-5), `chiefcomplaint`.

If `triage.csv` is missing, download it from the source page and place it here, then run `npm run eval`.
