# Own-voice baseline: stable and daily reference (línea base de A₀)

Objective: measure a stable own-voice reference per person at enrolment (repeated readings) next to the daily one, compute the doses with the stable reference and keep the daily one as a covariate and sensitivity analysis (protocol decision 2).
Branch: `feat/linea-base-a0` (from main 5556d1f) · Delivery: ask-on-risk · Test runner: `npm test` (`node --test`).

## Specs

- **S1** Decision 2 (team, 2026-12-02, document "Decisiones de protocolo antes del piloto"): "Agregar P25 y P75. Hacer el basal repetido en el enrolamiento. Calcular las dosis con la referencia estable y guardar igual la diaria como covariable: si la voz llega ya cansada, una referencia diaria más alta achicaría la dosis de ese día."
- **S2** (user, 2026-12-02) "Sí, las dos", answering: keep both references in every workday; main doses with the stable one; in Analítica the doses with the daily reference as a sensitivity analysis and the daily − stable difference in dB; the stable reference is valid for the same phone and headset, and a change asks for a new enrolment.
- **S3** Every reading of the standard text stores P10, P25, P50, P75 and P90 of the accepted frames' level (dBFS), the duration and the seconds of accepted phonation.
- **S4** Assumption (not stated by the team; the document offered "2 o 3 lecturas"): the enrolment baseline is 3 readings of 30 s; the stable A₀ is the median of the three readings' A₀; the baseline keeps each reading and its CV. On the enrolment day the last reading is also that day's daily reference, so the teacher reads three times, not four.
- **S5** Assumption: "same phone and headset" is the installation id of the app (`deviceId`) plus the microphone label the browser reports; with either different, or with no baseline for that teacher code, the session asks for the 3 readings again.
- **S6** Nothing changes for calibrated sessions (Pa, no reference). Workdays saved before this change keep their doses: their only reference is the daily one, used as before.
- **S7** No audio and no voice template are stored: the baseline holds only level statistics (dBFS) and the A₀ value.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S3 | inline | pending | |
| T2 | S4, S5, S7 | inline | pending | |
| T3 | S2, S4, S7 | inline | pending | |
| T4 | S1, S2, S5, S6 | inline | pending | |
| T5 | S2, S6 | inline | pending | |
| T6 | S1-S7 | inline + verifier | pending | |

- T1 Reference statistics with P25 and P75: capture, workday field, sync schema, CSV parameters, upload.
- T2 Baseline model and device store (`src/store/voice-baseline.js`): build the stable reference from 3 readings, check it matches teacher, device and microphone, keep it per teacher code on the device.
- T3 Database: `voice_baselines` table (teacher writes her own with current consent, analyst of her school reads, director never), withdrawal deletes it, service role grants; workday carries the baseline summary. Risk: items 1 and 2 (new stored data, row security).
- T4 Session: enrolment of 3 readings in the teacher and technical views when there is no matching baseline; doses and frames with the stable A₀; the frame header keeps the daily A₀ too.
- T5 Read path and Analítica: rebuild doses with either reference; daily − stable difference; doses with the daily reference as sensitivity.
- T6 Spec §10.1 and flow sections, full suite, independent verification (high risk), commits.

## Log

- **L1** (user, 2026-12-02) "Sí, arrancá" (start with decision 2 after reading the team's decisions document).
- **L2** Map (explorer): frames store raw 20·log10(rms) (`src/store/frame-record.js`), so doses can be recomputed with any A₀; the A₀ used by remote replay comes only from the frames header `pressureScale.a0Rms`; voice profile and reference live only in session memory; P10/P50/P90 are computed only in `captureVoiceReference`.
- **L3** Before coding, the parent flagged that a fixed stable reference loses the daily compensation of headset placement (spec §10.1: 1 dB → ×1.26). (user, 2026-12-02) "Sí, las dos": store both, stable as main, daily as sensitivity (S2).
