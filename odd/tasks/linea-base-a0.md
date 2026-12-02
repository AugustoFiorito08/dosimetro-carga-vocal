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
- **S7** No audio and no voice template are stored: the baseline holds only level statistics (dBFS) and the A₀ value. The microphone is kept as a short key of its label, never the label (a browser label can carry the owner's name).

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S3 | inline | done (RED→GREEN) | 09273e7 |
| T2 | S4, S5, S7 | inline | done (RED→GREEN) | 023dc3a |
| T3 | S2, S4, S7 | inline | done (RED→GREEN, PGlite) | 9df63d0 |
| T4 | S1, S2, S5, S6 | inline | done (RED→GREEN; audio flow not run in a browser) | 68671db |
| T5 | S2, S6 | inline | done (RED→GREEN) | 9568c95 |
| T6 | S1-S7 | inline + verifier | done (verifier: no blockers) | 76cee8e + fixes |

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
- **L4** T1-T5 done inline. Found while coding: live sessions never set `deviceId`, so the installation id is new (`dosimetro.installation-id`, random UUID); microphone labels can carry a name, so only a FNV key (`mic-xxxxxxxx`) is kept, also in the database (check constraint). Enrolment readings are one tap each (a pause between them); the third is also the day's reading. Without a stable reference an uncalibrated session refuses to start (`stable_reference_required`). Daily-reference sensitivity lives in the exact recomputation (on request), not in every read, to avoid doubling the analyst's first render. Full suite 718/718. Browser: page loads without console errors; the three-reading flow needs a microphone and was not run. Risk: items 1 and 2 (new stored data and row security) -> independent verifier.
- **L5** Independent verifier: S1-S7 pass, no blockers. Differential probe base vs head: legacy frames, calibrated sessions and uncalibrated sessions without a stable reference give byte-identical doses. PGlite: baseline schema then head schema twice (upgrade and idempotent), RLS as specified (director 0 rows, no update, withdrawal removes them, grants), rejected insert leaves data unchanged. Suite 718/718. Advisories taken: (1) with storage blocked the installation id and the baseline now live in memory for the session, so the workday can start (RED→GREEN); (2) a calibrated session no longer needs the teacher code to take the optional reference. Advisories left: (3) deploy the app before new uploads arrive, since an older client rejects frames headers with `a0DailyRms`; (4) the three enrolment readings live in memory until the third, so a reload restarts them. Suite after fixes 718/718.
