# Laboratory follow-ups (+5, +15, +30 min)

Objective: ask the fatigue VAS at +5, +15 and +30 min after a saved laboratory session, so β can be measured from the recovery curve (`recoveryBeta`, src/stats/lab-analysis.js:136) and compared with the β the field model search estimates.
Branch: `feat/seguimiento-laboratorio`. Delivery: `ask-on-risk`. Test runner: `npm test` (`node --test`).

## Specs

- **S1** "Y con el resultado de laboratorio, el hallazgo de beta, lo voy a comparar con estudio de campo." + "si, implementalo". After a laboratory session is saved, the Resumen shows a «Seguimiento» card: the next question with a countdown to its window, and the fatigue VAS (0–100) on its own when a window opens (existing windows of `recovery.js`: +5 from 0 to 10 min, +15 from 10 to 25 min, +30 from 25 min to 6 h). Each answer is recorded on that workday as its recovery point (L5, L15, R30).
- **S2** A window that closed unanswered is shown as missed; when every follow-up is answered or missed, the card says the follow-up is complete. Field workdays show no card.
- **S3** If the app is reopened while a follow-up window is open, that question comes first (the screen of the next-morning question, generalized to any open recovery point), with its own label.
- **S4** The message after saving a laboratory session no longer points at the hidden «Mi jornada».
- Not in scope: consent; the other study screens stay hidden.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1–S3 | inline | done: RED (missing exports) → GREEN; `followUpText` in teacher-model with its own tests; 1014/1014 | this commit |
| T2 | S1–S4 | inline | done: browser check of S3 (seeded lab workday 12 min after its end: «¿Cómo está tu voz ahora?», +15 min, closing time, L15 = 30 recorded; seed removed). The Resumen card after a real lab save was not run: no microphone in the pane | this commit |
| T3 | S1–S4 | inline | done: technical sheet updated | this commit |

## Log

- **L1** (2026-12-26) "ahora veamos los seguimientos de laboratorio, explicame que sucede?, están?, hay que volverlos a poner?" → they exist (recovery.js L5, L15, R30) but are only asked in the hidden «Mi jornada». "explicame nuevamente porque no entiendo, ¿se puede hacer pre y post en laboratorio?, y si el laboratorio es con participantes. Y con el resultado de laboratorio, el hallazgo de beta, lo voy a comparar con estudio de campo." → PRE/POST already work in Laboratorio (#62); proposal: «Seguimiento» card after saving. "si, implementalo".
- **L2** (2026-12-26) Risk: item 6 (DOM wiring of the card not covered by tests). Independent verifier: S1–S4 pass, no blockers. Fixed: the next open follow-up is looked up right after answering one on opening; a stale opening question is cleared after answering on the card; the history is refreshed. The +5 min window closes 10 min after the end (existing protocol), so the POST screen of a laboratory session now says to complete it right away.
