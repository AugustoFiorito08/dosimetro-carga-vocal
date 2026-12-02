# Weekly schedule (horario semanal)

Objective: each teacher declares her weekly schedule (start and end of each workday and the start and end of every break, Monday to Friday, the same every day or per day), kept in the database, and the score draws the workday bar (class and breaks) above its tracks to compare it with the measured voice.
Branch: `feat/horario-semanal` (from `feat/base-por-roles`, a16e4a9) · Delivery: ask-on-risk · Test runner: `npm test` (`node --test`).

## Specs

- **S1** Request (user, 2026-11-29): "Se requiere registrar datos organizativos. Horario de inicio y fin de la jornada, recreos horario inicio y fin de cada uno de ellos, si las 5 jornadas semanales son iguales o cambian entonces hay que registrarlo por cada una de ellas".
- **S2** Request (user): "dibujar arriba de partitura la barra de la jornada así se puede ver como es la jornada comparada con la partitura."
- **S3** Decision (user, 2026-11-29): "Horario semanal, una vez (Recomendado)": loaded once, Monday to Friday with start, end and breaks; a "todos los días iguales" box copies Monday to the others; a new schedule has a "vigente desde" date and older workdays keep the previous one; each workday uses the schedule of its weekday.
- **S4** Assumption (design of odd/tasks/base-por-roles.md): the schedule is declared data, stored in the database for the teacher (written with her current consent), readable by the analysts of her school, not by directors; also kept on the phone so it works offline.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S3 | inline | done (5 tests) | see L3 |
| T2 | S4 | inline | done (SQL test, withdrawal) | see L3 |
| T3 | S1, S3, S4 | inline | done (5 store tests, browser) | see L3 |
| T4 | S2 | inline | done (range test, browser) | see L3 |
| T5 | S1-S4 | inline | done (verifier B1 fixed) | see L4 |

- T1 Schedule model (`src/store/schedule.js`): validation, same-every-day, schedule of a date, segments of a workday.
- T2 Table `schedules` with RLS, and its tests on PGlite.
- T3 Editor in the teacher and technical views; local and database storage.
- T4 Workday bar above the score (live session and past workdays).
- T5 Spec, browser check, independent verification, commits.

## Log

- **L1** (user, 2026-11-29) "se necesita mejorar la app. Se requiere registrar datos organizativos. Horario de inicio y fin de la jornada, recreos horario inicio y fin de cada uno de ellos, si las 5 jornadas semanales son iguales o cambian entonces hay que registrarlo por cada una de ellas, dibujar arriba de partitura la barra de la jornada así se puede ver como es la jornada comparada con la partitura. ¿podes hacerlo?"
- **L2** (user, 2026-11-29) "Horario semanal, una vez (Recomendado)". Score time is seconds since the session start (`dashboard.js` recordScoreFrame, `session-controller.js:450`) and `formatTick` maps it to the wall clock from the start date, so a schedule in local time maps to score seconds as (wall time − start) / 1000.
- **L3** T1-T4: `src/store/schedule.js` (validation: HH:MM, end after start, breaks inside, in order and apart, at most 8; same every day; schedule of a date by latest validFrom and weekday; segments on the score clock); `public.schedules` (RLS: teacher writes her own with consent, analyst of her school reads, director none; shape check `valid_schedule_days`; deleted on withdrawal); `src/store/schedule-store.js` (phone by teacher code, upsert to the database when signed in as that teacher, pending ones sent on the next read); `src/ui/schedule-panel.js` in the technical view and adopted into the teacher view (Mi jornada → Mi horario); score row 0 draws class and break segments and the time range stretches to the declared workday (`scoreRange`). Browser: editor (same/per day, break add, Friday off, Spanish error, save) and a synthetic score with the bar 08:00–10:00 / break / 10:15–12:00. Spec §12.1 and new §12.7, §14.1. Suite: see commit. Risk: items 1 and 2 (new table with RLS) -> independent verifier.
- **L4** Independent verifier: S1, S3 pass; RLS pass; S2/S4 blocker B1: an analyst never got the schedule bar (the store read the database only for the signed-in teacher's own code). Fixed: signed-in non-owners (analysts) read the schedule from the database read-only, without keeping it on their device. Also taken: the score range stretches only when the declared workday overlaps the measured range (A1, a session outside the declared hours keeps its own axis); for her own code the database is the reference, so a schedule deleted there (or by a withdrawal) stops showing from the phone, keeping only pending ones (A3); a new score clears the previous bar at once (A7). RED 3, GREEN; suite 646. Open advisories: the SQL shape check accepts breaks out of order or overlapping (written only through REST by the teacher herself; such rows are dropped on read); with storage blocked the panel may say "guardado en este celular" while nothing is kept; unticking "Hay clases" and ticking it again resets that day's times; a live session crossing midnight uses the start date's schedule.
- **L5** (user, 2026-11-29) "se puede mostrar la barra del horario aunque no haya sesión?" — the bar only showed over a session or a past workday, and that day was a Sunday. Added: before a session the score shows the declared workday of today, or of the next day with classes within a week (`previewDay`, 3 tests), with its time axis and a label («Vista previa: lunes 30/11»); a session or a past workday replaces it. Browser: preview drawn with a test schedule (removed afterwards). Suite 649.
- **L6** (user, 2026-11-29) "en vista tecnica lo puedo ver?, porque hice lo que decis para probarlo y no lo veo en partitura" — reproduced in a test: signed in as an analyst, a schedule saved on the device for a teacher code (kept only locally, the analyst cannot write it to the database) was ignored on read, because the store returned only the database rows for codes that are not hers. Fixed: for such codes the device copy and the database rows are merged (the database wins on the same date). RED 1, GREEN; suite 650.
- **L7** (user, 2026-11-29) "modificar el texto de horario por la letra C de Clase y la letra R de recreo. Así queda más representativo de lo que representa la barra en se extención." — each class segment shows a centered «C», each break a centered «R» (times read on the axis); row note and spec §12.1 updated. Browser: three breaks drawn C R C R C R C.
- **L8** (user, 2026-11-29) "ahora hacer lineas de division verticales cada 30 minutos" — vertical lines at every :00 and :30 of the wall clock (`halfHourMarks`, 2 tests; every 30 min of the session without a start date) across the schedule bar and the six tracks, also in the preview. Browser: lines 08:00-12:00 across all rows. Spec §12.1.
