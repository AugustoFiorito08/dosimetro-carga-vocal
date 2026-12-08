# Laboratory mode (reading study)

Objective: a laboratory reading study with equal reading time and different pause structure (conditions A-D), measured with the app in a "laboratory mode", and analysed in Analítica with a «Laboratorio» button that finds which dose model and β explain the fatigue within each person.
Branch: feat/modo-laboratorio · Delivery: ask-on-risk (forecast above 400 lines: chain decided at the first slice) · Test runner: `npm test` (node --test).

## Specs

- **S1 · Condition.** A session can be marked as laboratory with a condition A, B, C or D, kept with the workday, uploaded and stored in the database. The user's words: «Condición: se elige A, B, C o D, y queda guardada con la sesión y en la base».
- **S2 · Block timer.** During a laboratory session the app says «Leé» or «Descansá» with a sound and on screen, and counts the blocks. A: 30 min seguidos y 30 min de descanso. B: 10/10 min, tres veces. C: 2/2 min, quince veces. D: 30 s / 30 s. Each session lasts 60 min with 30 min of reading.
- **S3 · Short recovery.** After a laboratory session, fatigue is asked at +5, +15 and +30 min (and the next morning); outside laboratory mode nothing changes (only the next morning).
- **S4 · Analítica «Laboratorio».** «lo que debe tener es un boton que al seleccionarlo es Laboratorio. Asi el resto se aprovecha todo lo que tiene y así se puede obtener cual modelo aplica mejor con el valor beta u otros de corresponder». With the button on: only laboratory sessions, every session of each person; the conditions compared within each person (ΔF, ΔE, ΔCPPS, and D0 to show it is about equal); a model search within each person (D0 cannot explain differences between conditions) with β and its CI; β also from the short recovery curve.
- **S5 · Exploratory.** The laboratory analysis in Analítica is exploratory; the confirmatory mixed model is done in R from the exported data.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S3 data | inline | pending | |
| T2 | S1-S3 UI | inline | pending | |
| T3 | S4, S5 | inline | pending | |
| T4 | docs | inline | pending | |

Route evidence: sequential units (T2 needs T1, T3 needs T1); no parallel or context reason for a writer.

## Log

- **L1** (2026-12-08, user): «agregar a la app las tres cosas de la medición (condición, temporizador y recuperación corta) como un «modo laboratorio», y hacer el análisis en el Tablero de Analitica, lo que debe tener es un boton que al seleccionarlo es Laboratorio. Asi el resto se aprovecha todo lo que tiene y así se puede obtener cual modelo aplica mejor con el valor beta u otros de corresponder. ¿se puede?»
- **L2** (2026-12-08, user): «si» to the design: conditions A-D as proposed, a «Laboratorio» switch when preparing the session, the timer, +5/+15/+30 min recovery, and the Analítica button with within-person comparison, within-person model search with β CI, and β from the recovery curve; the database needs a new column (the user re-runs the SQL).
- **L3** (2026-12-08): design decisions. Laboratory mode lives in the technical view (the researcher runs the session). Workday field `protocol: { mode: 'lab', condition }`; recovery slots L5 and L15 added before R30 and offered (with R30 and NEXT) only for laboratory workdays. Within-person search: outcome ΔF centred on each person's mean regressed on the log dose centred the same way; leave-one-person-out error; simplest model within one standard error; β CI from the β chosen in person bootstrap resamples.
