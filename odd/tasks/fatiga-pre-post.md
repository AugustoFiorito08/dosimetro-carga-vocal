# Minimal PRE, POST and next-morning fatigue

Objective: bring back the minimum the functional case (CASE_FUNC_v0.1) needs, so the action levels can be estimated: vocal fatigue PRE, POST and next morning, the sustained /a/ PRE and POST, and the saved workday.
Branch: `feat/fatiga-pre-post`. Delivery: `ask-on-risk`. Test runner: `npm test` (`node --test`).

## Specs

- **S1** "entonces necesito que estén el Pre y Post ... lo que necesito es lo mínimo indispensable, pero para determinar el límite que estoy investigando necesito esos datos" + "sumale la a sostenida, aplicalo". PRE, before measuring: the sustained vowel /a/ (5 s) and the vocal fatigue VAS (0–100), nothing else. Its button starts the measurement.
- **S2** POST, after «Finalizar»: the same /a/ and fatigue VAS; «Guardar la jornada» saves the workday (it goes to the outbox like any saved workday; sending still needs the accepted consent, unchanged).
- **S3** Next morning: when the app opens inside the existing window of `recovery.js` (05:00–12:00, at least 8 h after the end) for a saved workday of the signed-in person without that point, a screen asks the same fatigue VAS first, on its own. It can be put off («Más tarde») for that opening.
- **S4** Everything else of the study screens stays hidden, not removed (`STUDY_SCREENS = false`): Horario, reading test, Borg, dryness and discomfort, «Mi jornada», familiarization.
- **S5** (bug found while mapping) A POST take (session in RECORDING after the measurement) shows the POST screen, not PRE.
- Not in scope: consent (user, 2026-12-26: "dejarlo como está, no hagas nada sobre el consentimiento").

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S2, S3, S5 | inline | done: RED (5 failing + missing `openMorning`) → GREEN 56/56 in teacher-model and recovery tests | this commit |
| T2 | S1–S4 | inline | done: wiring checked in the browser (minimal PRE/POST markup; morning screen with a seeded workday at a faked 09:00: refuses an unmarked VAS, records NEXT = 35, moves on; seed removed). PRE → start → POST → save not run end to end: the pane has no microphone | this commit |
| T3 | S1–S4 | inline | done: technical sheet updated (Protocolo, Mañana siguiente); `npm test` 1006/1006 | this commit |

## Log

- **L1** (2026-12-26) "vamos a hacer una auditoría. ¿La app está solicitando el Pre y Post datos de fatiga?" → no (STUDY_SCREENS = false since #58). "entonces necesito que estén el Pre y Post, ¿cual es tu mejor propuesta?, lo que necesito es lo mínimo indispensable, pero para determinar el límite que estoy investigando necesito esos datos, ¿estoy en lo cierto?, dame tu mejor propuesta, porque tiene que se lo más util posible." Proposal: fatigue PRE, POST and next morning (the case needs the morning, outcomes.js:79-85), saving the workday; optional /a/ for CPPS. "sumale la a sostenida, aplicalo".
- **L2** (2026-12-26) Risk: item 6 (the DOM-bound wiring in teacher-app.js has no automated test). Independent verifier: S1–S5 pass, no blockers; minor defects fixed: a second workday the same day reused the first one's PRE/POST (now `startOver()` after saving, and «Nueva sesión» restarts from Preparación), the morning screen could take over a flow under way (now only before «Tus datos» is confirmed), «Más tarde» now lasts one opening, «Guardar la jornada» disabled during a take, the reminder no longer points at the hidden «Mi jornada». Known: the Laboratorio follow-ups (+5, +15, +30 min) stay hidden; the consent text still describes the full protocol (consent out of scope).
