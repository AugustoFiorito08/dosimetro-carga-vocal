# Light design from FigCraft (diseño claro)

Objective: bring the approved FigCraft design (design/exports, design/prompt-implementacion.md) to the real app: light theme, IBM Plex served locally, the 4-step flow, phone and PC layouts.
Branch: `feat/diseno-claro` (from `main` after the rebase onto origin/main) · Delivery: ask-on-risk, one commit per screen, user approval with screenshots between screens · Test runner: `npm test` (`node --test`).

## Specs

- **S1** "el tema claro con todos los colores del diseño" — tokens in `:root` with the design's names (design/prompt-implementacion.md §1).
- **S2** "las fuentes IBM Plex guardadas dentro de la app, sin traerlas de internet, por la privacidad de §14". Large figures in Sans SemiBold with `tabular-nums`, never Mono.
- **S3** "el flujo de 4 pasos" — Preparación → Enrolamiento → Medición → Resumen, one stage at a time, derived from existing state (`nextTeacherStep`), no new states.
- **S4** "la versión para celular y la de PC" — phone up to ~860 px, PC from there (160 px side margins at 1440).
- **S5** "que el contenido se pueda deslizar en pantallas bajas".
- **S6** "el gráfico con las zonas siempre marcadas como provisionales".
- **S7** "Qué no romper: los ids que usa `dashboard.js` para conectarse a la página, el gráfico en canvas y los 131 tests." (now 884+ tests after the rebase onto origin/main).
- **S8** Ask before implementing: password login / create account / recovery (today: magic link only), «Te reconoce» score on the phone, peak H, acquisition quality in the summary, the «Ver» detail views.
- **S9** Assumption (approved plan, 2026-12-18): the phone (teacher) view takes the 4-step design and its PC layout; the technical view is only restyled (theme, fonts, cards), its tabs stay.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S2, S6, S7 | inline | done (RED→GREEN load-chart.test.js, 923/923; checked at 1440×900 and 402×874) | a3533fd |
| T2 | S3, S4 | inline | done (RED→GREEN flowStage/sessionBadge, 928/928; checked at 402×874 and 1440×900) | header commit |
| T3 | S3, S4, S5 | inline | pending — Preparación | |
| T4 | S3, S4, S5, S8 | inline | pending — Enrolamiento | |
| T5 | S3, S4, S5, S6 | inline | pending — Medición | |
| T6 | S3, S4, S5, S8 | inline | pending — Resumen | |
| T7 | S1, S2 | inline | pending — technical view restyle | |

## Log

- **L1** (2026-12-18, user request, verbatim) "Qué leer: las especificaciones v0.3, el brief del diseño, todas las PNG exportadas, el archivo `.figcraft` y el código actual de la interfaz. Qué no romper: los ids que usa `dashboard.js` para conectarse a la página, el gráfico en canvas y los 131 tests. Qué lograr: el tema claro con todos los colores del diseño; las fuentes IBM Plex guardadas dentro de la app, sin traerlas de internet, por la privacidad de §14; el flujo de 4 pasos; la versión para celular y la de PC; que el contenido se pueda deslizar en pantallas bajas; el gráfico con las zonas siempre marcadas como provisionales. Lo que tiene que consultarte antes de hacerlo: El diseño incluye cosas que la app hoy no tiene: inicio de sesión y cuentas, la calibración, el puntaje «Te reconoce», el pico de carga y la calidad en el Resumen, y las vistas que se abren con «Ver». El prompt le pide que te pregunte antes de implementar cada una. Cómo tiene que trabajar: En una rama aparte, con commits sin atribución a IA. Primero te muestra un plan y espera tu OK. Después va de a una pantalla: la compara con la PNG en tamaño PC y celular, te manda una captura y espera tu aprobación antes de seguir."
- **L2** During exploration `main` was rebased onto origin/main (PRs #55–#57): two views, 12 phone screens, Supabase magic-link auth, acoustic calibration already present. Plan adapted (S9) and approved: "Sí, arrancá".
- **L3** T1: design tokens in `:root`, legacy names mapped onto them, phone tokens (`--t-*`) pointed at them; Plex woff2 copied from the system `fonts-ibm-plex` package with OFL.txt; chart zones from `visibleZoneBands`, dashed boundaries, baseline only, end dot; `zoneTag` gives «Moderada · provisional». The three SQL/simulation suites that failed once in parallel passed alone and in the full run. A `diseno` preview config (port 8091) is in `.claude/launch.json`, uncommitted, because another session holds 8080.
- **L4** (2026-12-18, user, verbatim) "Sí, seguí" (T1 approved). Mid-task: "apaga el otro puerto y abrilo aca asi podes trabajar" — stopped the 8080 server of another session (`scripts/dev-server.py`), started `harness` here, dropped the temporary 8091 config.
- **L5** T2: phone header replaced by the brand band (logo, «Dosímetro de carga vocal», version, session pill, «Paso N de 4 · Sigue: …», four segments); on ≥860 px the segments carry the stage names. «Entrar» and «Computadora» stay as small links in the band (not in the design; the naming test needs «Computadora»). The old «Paso X de 7» bar is gone; «Volver» stays above the screen. Content keeps the 520 px column on PC until each screen gets its wide layout.
- **Next:** T3 (Preparación) after the user approves T2's screenshots. Engram mirror pending: the project is ambiguous (`dosimetro` / `dosimetro-carga-vocal`).
