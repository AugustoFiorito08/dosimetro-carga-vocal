# Time course of vocal recovery after vocal loading (τ ≈ 30 s vs τ ≈ 300 s for state H)

Context: the VocalDose model uses H_k = H_{k−1}·e^(−βΔt) + Φ_k·Δt. The engine currently uses β = 1/300 s⁻¹ (τ = 300 s). An internal document proposes β = 0.005–0.100 s⁻¹, starting at 0.030 s⁻¹ (τ ≈ 33 s).
Conventions: **[V]** means I saw the number in the source (full text, or abstract when stated). **[S]** means it is a secondary report, where a later paper describes an earlier one. Anything converted to β or τ, or labeled "Inference", is my own calculation and not a value from the source.

Reference conversions (my arithmetic): fraction of H remaining after a pause Δt = e^(−Δt/τ).

| Pause Δt | τ = 30 s | τ = 300 s | τ = 3.7 h (13 320 s) |
|---|---|---|---|
| 1 s | 0.967 | 0.997 | 0.9999 |
| 3.16 s | 0.900 | 0.990 | 0.9998 |
| 10 s | 0.717 | 0.967 | 0.999 |
| 60 s | 0.135 | 0.819 | 0.996 |
| 5 min | 4.5e-5 | 0.368 | 0.978 |
| 15 min | ≈0 | 0.050 | 0.935 |
| 1 h | 0 | 6e-6 | 0.763 |

---

## Q1. Measured recovery time courses after vocal loading tasks (subjective, acoustic, PTP)

### Takeaway
Every recovery curve we have was measured on a timescale of minutes to hours, never seconds. Acoustic and aerodynamic measures (F0, PTP) recover fastest, within about 5 to 60 min. Subjective effort and discomfort take hours to a day. The only explicit exponential fit, Hunter & Titze 2009, gives **τ = 3.7 ± 0.9 h**. No study measured recovery in seconds, so none supports τ ≈ 30 s.

### Cited Findings

**Hunter & Titze 2009 (teachers, the key reference with an explicit τ)**: Ann Otol Rhinol Laryngol 118(6):449-460, DOI 10.1177/000348940911800608, full text at [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Participants: 86 teachers (21 men, 66 women). Before the study they had not taught for 3 weeks ("off track"). Task: **2 h of oral reading** "commensurate with your teaching voice loudness". Self-ratings (IPSV = inability to produce soft voice, EFFT = effort, DISC = discomfort) were taken every 15 min during reading, then **every 2 h** for the rest of the day and the following 2 days. — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Why 2 h: teachers phonate "on average 23% of their time at work, or approximately 110 minutes each day". — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Abstract: "90% recovery within 4-6 hours and full recovery at 12-18 hours". — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Results section: "an 80% recovery occurred within the first 5-8 hours after the vocal loading exercise; a small, residual recovery occurred over the following days". — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] **Explicit time constant**: they fit a 4th-order polynomial, an exponential with residual slope, a pure exponential, and a sigmoid, all with r ≈ 0.709–0.735. The two exponential fits fit best. "the time it would take for the average subject's rating to recover 63 percent to baseline … is **3.7±0.9 hrs**." — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Linear slopes:
  - Recovery Day 1 combined slope: −0.23 points/h. IPSV recovers at 0.20 points/h; DISC and EFFT at 0.25 points/h.
  - Days 2 and 3 separately: about 0 (−0.005 and −0.008 /h). Days 2 and 3 combined: −0.017 /h.
  - A linear model predicts full recovery in about **9 h** (short-term) and about **2.3 days** (long-term).
  - [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] "While there was little recovery during a post-loading recovery day, larger recovery is seen between the two days, suggesting recovery is likely occurring at night during sleep." — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] The first post-loading rating came 2 h after the task ended. The authors say early swelling "may have already begun to subside at 2 hours post loading" and "may not have been evidenced in the ratings". **The design therefore cannot resolve recovery faster than 2 h.** — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] The NCVS final report (Titze, R01DC004224, 2000–2012) repeats the figure as "exponential time constant of 3.7 hours". — [NCVS Final Progress Report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- Inconsistency in secondary sources: Lei et al. 2020 cite Hunter & Titze as "50% self-reported recovery within 4–6 h and 90% within 12–18 h". That does not match the original abstract (90% at 4–6 h). Use the original. — [Lei et al. 2020, Appl Sci 10:1192](https://www.mdpi.com/2076-3417/10/3/1192) vs [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)

**Chang & Karnell 2004 (PTP vs perceived effort)**: J Voice 18(4):454-466, DOI 10.1016/j.jvoice.2004.01.004
- [V, abstract] 5 men and 5 women did prolonged oral reading. "PTP returned to baseline levels **within 1 hour** after the fatiguing task. PPE [perceived phonatory effort] returned to baseline **within 1 day**." No gender effects. — [Europe PMC abstract, DOI 10.1016/j.jvoice.2004.01.004](https://doi.org/10.1016/j.jvoice.2004.01.004)
- [S] Hunter & Titze 2009 paraphrase the same study as "PTP recovered almost immediately … effort ratings stayed statistically elevated for about two hours". This differs from the original abstract (1 h for PTP, 1 day for PPE). Prefer the original. — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)

**Xue, Kang, Hedberg, Zhang, Jiang 2019 (dense sampling in minutes)**: J Voice, DOI 10.1016/j.jvoice.2018.03.014
- [V, abstract] 10 participants did **60 min of loud reading**, then **30 min of vocal rest**. Measurements were taken at loading minutes 15, 30, 45 and 60, and at rest minutes **5, 10, 20 and 30**. — [DOI 10.1016/j.jvoice.2018.03.014](https://doi.org/10.1016/j.jvoice.2018.03.014)
- [V, abstract] PTP rose significantly in the first 15 min of loading (p = 0.032), then more gently. "PTP recovered faster than subjective parameters." "**F0 … return[ed] to baseline rapidly within 5 minutes of vocal rest**." Jitter, shimmer and NHR showed no significant change. — [DOI 10.1016/j.jvoice.2018.03.014](https://doi.org/10.1016/j.jvoice.2018.03.014)
- Gap: I did not read the full text, so I lack the rest-period values for effort and discomfort.

**Solomon, Glaze, Arnold, van Mersbergen 2003 (men; 15-min silence)**: J Voice 2003; 17(1). Full text: [memphis.edu PDF](https://www.memphis.edu/vecl/pdfs/solomon_glaze_arnold_van_mersbergen.pdf)
- [V] Protocol: 2 h of loud reading, then **15 min of vocal silence**. Compared with the value after 2 h of reading, "PTP decreased after 15 minutes of vocal silence for 9 of 21 (43%) trials". — [PDF](https://www.memphis.edu/vecl/pdfs/solomon_glaze_arnold_van_mersbergen.pdf)
- [V] "PTP values for the men often did not recover after 15 minutes as they usually did for the women." This refers to their earlier study of 4 women (Solomon & DiMattia 2000, J Voice 14:341-362). — [PDF](https://www.memphis.edu/vecl/pdfs/solomon_glaze_arnold_van_mersbergen.pdf)

**Fujiki, Huber, Sivasankar 2021 (10-min exertion, 10-min rest)**: JSLHR, DOI 10.1044/2021_JSLHR-20-00713 (PMC8632512)
- [V, abstract] 20 healthy young adults did a **10-min exertion task**, then **10 min** of vocal rest or straw phonation, then a second exertion task. Exertion worsened PTP (p < .001) and vocal effort (p < .001) and raised minimum F0 (p = .007). "These changes were **largely reversed** by restoration strategies." Only controlled phonation protected against the second exertion. — [DOI 10.1044/2021_jslhr-20-00713](https://doi.org/10.1044/2021_jslhr-20-00713)

**Fujiki, Huber, Sivasankar 2021 (people with frequent vocal fatigue)**: Laryngoscope, DOI 10.1002/lary.29627, [PMC9815935](https://pmc.ncbi.nlm.nih.gov/articles/PMC9815935)
- [V] Two **10-min** exertion tasks separated by **10 min** of SOVTE or vocal rest. Effort ratings "significantly returned to baseline following both SOVTE/vocal rest" (Cohen's d = 1.77), then rose again after the second exertion (d = 1.97). — [PMC9815935](https://pmc.ncbi.nlm.nih.gov/articles/PMC9815935)
- [S, abstract summary in search] PTP and F0 "returned toward, but did not reach, baseline" after 10 min. — [PMC9815935](https://pmc.ncbi.nlm.nih.gov/articles/PMC9815935)

**Lei, Fasanella, Martignetti, Li-Jessen, Mongeau 2020 (dose-based task)**: Appl Sci 10(3):1192, DOI 10.3390/app10031192
- [V] 10 women. Six sessions, each reaching a distance dose of **500 m within 25 min**, with silence between sessions. A **15-min rest** came before the final evaluation (QE8). Self-ratings dropped between QE7 and QE8 (SAVRa, 0–1 scale):
  - EFFT 0.84 → 0.42 (−50.0%)
  - DISC 0.88 → 0.36 (−59.3%)
  - IPSV 0.72 → 0.35 (−50.9%)
  - The rest "was not sufficient to completely recover". Baseline at QE1: EFFT 0.08, DISC 0.02, IPSV 0.23.
  - The 15-min figure appears in the Discussion but not in the Methods.
  - [MDPI](https://www.mdpi.com/2076-3417/10/3/1192)

**Whitling 2016 (thesis, Lund; clinical VLT ≤ 30 min)**: [Lund thesis PDF](https://lup.lub.lu.se/search/files/16767984/Whitling_electronic_thesis.pdf)
- [V] Short-term recovery was tracked with a VAS **every 15 min for 2 h** after the VLT, and long-term recovery 4 times a day on the following days. "Self-perceived vocal loading receded after 24 hours" (pilot, n = 11). Patients with functional dysphonia "did not return to baseline" within 2 h. — [Whitling 2016](https://lup.lub.lu.se/search/files/16767984/Whitling_electronic_thesis.pdf)
- [V] Cites McCabe & Titze (2002), who proposed sampling recovery "in 15-minute intervals during one hour following vocal loading". — [Whitling 2016](https://lup.lub.lu.se/search/files/16767984/Whitling_electronic_thesis.pdf)
- [S] Earlier 4-teacher pilot (McCabe & Titze 2002, AJSLP): "vocal function mostly recovered in 2 hours … with residual recovery taking several days". — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)

**Verdolini Abbott et al. 2012 (inflammation, slow scale)**: J Voice, DOI 10.1016/j.jvoice.2012.03.008, [PMC3509805](https://pmc.ncbi.nlm.nih.gov/articles/PMC3509805)
- [V] Loading: 60 min of cycles of 15 min loud phonation + 5 min rest. Inflammatory mediators in secretions were measured at baseline, 20–30 min post, 4 h and 24 h. In the spontaneous-speech condition (one subject), IL-1β went 83 → 103 → 266 → **1066 pg/ml at 24 h**. Inflammatory processes therefore unfold over hours to a day, not seconds. — [PMC3509805](https://pmc.ncbi.nlm.nih.gov/articles/PMC3509805)

### Inferences
- If F0 (Xue 2019) returns to baseline in ≤ 5 min and recovery is exponential, its τ is at most roughly 1–2 min (≤ ~100 s). That is the fastest *measured* recovery found, but it is an acoustic measure and not a fatigue measure. It is compatible with τ = 300 s only if "baseline" means within measurement noise. A pure exponential with τ = 300 s still leaves 37% of the change at 5 min.
- PTP returns to baseline in 15–60 min (Solomon, women; Chang & Karnell ≤ 1 h; Fujiki ≈ 10 min after a brief 10-min task). That implies τ_PTP of roughly 5–20 min (300–1200 s). **This range brackets τ = 300 s well and argues against τ = 30 s.**
- Lei 2020: ~50% recovery of subjective ratings in 15 min implies τ ≈ 15/ln 2 ≈ 22 min (≈1300 s), assuming an exponential approach to baseline.
- Subjective fatigue over hours: τ = 3.7 h ≈ 13 300 s (β ≈ 7.5×10⁻⁵ s⁻¹), about 45 times slower than the current engine.
- Rule of thumb: recovery after longer or heavier loading takes longer (10-min task → ~10 min; 1–2 h task → 1 h for PTP, 1 day for effort). Recovery is load-dependent, so a single fixed τ is an approximation.

### Gaps
- No study samples recovery every second or every few seconds after loading. **No empirical value of τ ≈ 30 s was found.**
- I lack the full text of Xue 2019 and of Fujiki 2021 JSLHR, so I do not have numeric means per rest time point.
- Solomon & DiMattia 2000 (women) was not read in full.

---

## Q2. Distinct time scales (seconds / minutes / hours) and explicit exponential fits

### Takeaway
The literature describes at least two components. One is short-term or "neuromuscular", lasting minutes to a few hours. The other is long-term or "lamina propria/tissue", lasting hours to days, with overnight recovery. The NCVS group built a two-component exposure-recovery model but I found no published parameters for it. Recovery in seconds (between utterances) appears only as a *hypothesis*, and the only empirical test (Bottalico 2017) found no observable effect for silences < 3.16 s.

### Cited Findings
- [V] NCVS final report: "recovery trajectories of vocal fatigue like symptoms … seem to have a **short-term and long-term component**". They developed "a vibration dose exposure and recovery model … (recovery being based on two aspects of dermal wound healing)", fed with "~8400 hrs" of dosimetry data. — [NCVS Final Progress Report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- [V] Same report: aim (2) was to "quantify voice recovery times (short term, intermediate term, and long term)". Also: "Fatigue recovery was parsed into **neuromuscular fatigue recovery and lamina propria fatigue recovery, the latter being much slower**" (McCabe & Titze 2002 chant therapy, 2-h task). — [NCVS report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- [V] The report lists the paper "Using Inability to produce soft voice to quantify vocal fold tissue fatigue and recovery" as "in preparation". I did not find it published. — [NCVS report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- [V] Hunter & Titze 2009, on muscle fatigue in larger muscles: "90% muscle recovery is complete in about **20 minutes** after fatigue from repeated contractions". They cite limb-muscle literature, not laryngeal muscle. — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Hunter & Titze 2009 also note acute wounds recover exponentially and chronic wounds sigmoidally, and vocal recovery resembles the chronic pattern. They report a **secondary peak ~28 h** after loading. — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Titze 2007 (J Singing 64(1):67-69): "we believe that significant voice recovery from tissue vibration and collision can take place in **silences that are on the order of several minutes long**, but much of the evidence is yet to be obtained." — [Titze 2007, Vocal Demands on Teachers](https://vocology.utah.edu/_resources/documents/vocal_demand_on_teachers_titze.pdf)
- [V] Bottalico, Graetzer, Astolfi, Hunter 2017 (J Voice, DOI 10.1016/j.jvoice.2016.05.009): 26 primary teachers. "While previous research has suggested that a rest period of a few seconds may produce some vocal fatigue recovery, these results indicate that **periods shorter than 3.16 s may not have an observable effect on recovery**." Silences of 3.16–31.6 s, typical of dialogue turn-taking, were "associated [with] the greatest amount of accumulated vocal rest". — [PMC5156594](https://pmc.ncbi.nlm.nih.gov/articles/PMC5156594)
- [V] Deng, Erath, Zañartu, Peterson 2026, JASA 159(1):610-623, DOI 10.1121/10.0042272. Their finite-element model of vocal fold edema uses a healing rate **H = −log(0.5)/5 h**, which is a 5-h half-life, "extract[ed] from vocal fatigue observations from Hunter and Titze (2009)". They acknowledge "Direct experimental measurements of the short-term decay of interstitial edema in human VFs are scarce." — [PMC12862592](https://pmc.ncbi.nlm.nih.gov/articles/PMC12862592/)
- [V] Cooper & Titze 1985 (JSHR 28:207-215, DOI 10.1044/jshr.2802.207) measured heating of excised vocal folds. Per the search summary, they did not report a thermal time constant and said future studies should look at the time course of heating. — [Iowa repository](https://iro.uiowa.edu/esploro/outputs/journalArticle/Generation-and-Dissipation-of-Heat-in/9984719574402771)
- [V] Surface dehydration: classically trained sopranos had raised effort after desiccation that "persisted for at least 2 hr" (JSLHR 2010, DOI 10.1044/1092-4388(2010/09-0249)). Effects on PTP in humans were inconsistent. — [PubMed 20699338](https://pubmed.ncbi.nlm.nih.gov/20699338/)

### Inferences
- An evidence-based mapping of scales, built on my conversions above:
  - **Seconds**: hypothesized only; no observable effect below ~3 s per Bottalico 2017. τ = 30 s would make each 3-s silence remove 10% of H, which conflicts with that finding.
  - **Minutes (≈5–20 min)**: F0 and PTP; muscle-like recovery (90% in 20 min gives τ ≈ 20/ln 10 ≈ 8.7 min ≈ 520 s). This is where τ = 300 s sits.
  - **Hours (τ ≈ 3.7 h; half-life ~5 h in Deng 2026)**: subjective fatigue and tissue/edema.
  - **Overnight to days**: residual recovery, inflammation (IL-1β peak at 24 h in one case).
- A single exponential state H with τ = 300 s is defensible as the **intermediate/neuromuscular** component ("recent load"). It cannot represent daily fatigue. That would need a second state with τ ≈ 1–4 h, or the 5-h half-life of Deng 2026.
- τ ≈ 30 s has no empirical anchor in the vocal literature. It would make H almost blind to anything except the last ~1–2 min (at 5 min, e^−10 ≈ 0).

### Gaps
- No published parameters for the NCVS two-component exposure-recovery model.
- No in vivo measurement of the thermal or viscoelastic time constant of vocal fold tissue in humans was found.

---

## Q3. How much do within-day rest periods (5–15 min breaks, pauses) reduce fatigue? (teachers, call centers)

### Takeaway
Experimental rest blocks of 10–15 min reverse a substantial part of acute changes. After a short 10-min load, effort returns to baseline. After a heavy load, recovery is only ~50% and PTP may not recover in men. Rest does not erase the effects of 1–2 h of loading within the same day. I found no controlled study quantifying a dose-response between break length and fatigue in teachers or call-center workers. The evidence there is observational.

### Cited Findings
- [V] 10 min of vocal rest after 10 min of exertion: changes in PTP, effort and min F0 were "largely reversed" (healthy adults, n = 20). — [Fujiki 2021 JSLHR, DOI 10.1044/2021_jslhr-20-00713](https://doi.org/10.1044/2021_jslhr-20-00713)
- [V] 10 min of rest in people with frequent vocal fatigue: effort returned to baseline, PTP and F0 did not fully return [S], and SOVTE and rest did not differ significantly. — [PMC9815935](https://pmc.ncbi.nlm.nih.gov/articles/PMC9815935)
- [V] 15 min of rest after about 2.5 h of dose-based loading (6 × 500 m): ~50–59% reduction in self-ratings, recovery incomplete. — [Lei 2020](https://www.mdpi.com/2076-3417/10/3/1192)
- [V] 15 min of silence after 2 h of loud reading: PTP dropped in only 43% of trials in men; it usually recovered in women. — [Solomon et al. 2003](https://www.memphis.edu/vecl/pdfs/solomon_glaze_arnold_van_mersbergen.pdf)
- [V] Teacher dosimetry, 31 teachers over 2 weeks:
  - About 1800 voicing onsets/h at work.
  - Voicing is 23% of time at work, 13% off work, 12% on weekends.
  - Accumulated voicing peaks in 0.316–1.0 s periods; accumulated silence peaks in **3–10 s**.
  - [Titze, Hunter, Švec 2007, JASA, DOI 10.1121/1.2390676](https://doi.org/10.1121/1.2390676)
- [V] Teachers with structural voice disorders accumulated more silence < 3.16 s and less silence ≥ 3.16 s (time dose 40.6%). — [PMC5156594](https://pmc.ncbi.nlm.nih.gov/articles/PMC5156594)
- [V] Reverberation time > 0.90 s is associated with more voicing accumulation and more turn-taking silences (22 teachers). — [Bottalico, Astolfi, Hunter 2017, JASA, DOI 10.1121/1.4973312](https://doi.org/10.1121/1.4973312)
- [V] Within the day, recovery was minimal while the voice was being used. Hunter & Titze write that "within a day, the voice worsened as vocalization occurred", with most of the gain happening during sleep. — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] Call centers: a Chilean cross-sectional study of 79 telemarketers associates "talking without taking breaks" with vocal symptoms. A review lists "short breaks between calls … insufficient vocal rest" as risk factors. The search did not return citable rest-duration figures. — [SciELO, Chile](https://www.scielo.br/j/acr/a/373xyBkMDjqPs4FsDr5Z3Ct/?lang=en)
- Lehto et al. (J Voice 2008, call-center changes over one workday; LPV 2005) were identified, but I could not read their numbers. — [Aalto repository](https://aaltodoc.aalto.fi/items/341e9b62-a5f7-4757-b296-960184971e5c)
- [V] Remacle et al. 2018 (22 teachers, 66 workdays) measured morning vs evening only, with no breaks analyzed. — [Remacle, Garnier, Gerber 2018](https://orbi.uliege.be/bitstream/2268/208278/1/Remacle_Garnier_Gerber_2018.pdf)

### Inferences
- With τ = 300 s, a 10-min break removes 86% of H (e^−2 = 0.135) and a 15-min break removes 95%. That is roughly consistent with "largely reversed" after a 10-min task. It overestimates recovery after loads of 1–2 h, which is again evidence of a slow component.
- With τ = 30 s, any 3–10 s classroom silence (the dominant silence bin) removes 10–28% of H. H would then hardly accumulate in normal teaching, which conflicts with evidence that fatigue builds over minutes of loading (PTP rises in the first 15 min, Xue 2019).

### Gaps
- No studies quantify an optimal rest-to-voice ratio in teachers or call-center workers with numbers.
- No controlled trials of within-workday micro-breaks were found.

---

## Q4. Proposals or estimates of a "recovery rate" parameter in vocal dose or fatigue models

### Takeaway
The standard vocal doses (time, cycle, distance and energy doses; Titze, Švec, Popolo 2003) are pure accumulators with no recovery term. I found three related items:
- the empirical τ = 3.7 h of Hunter & Titze 2009;
- the NCVS two-component model, with no published parameters;
- the healing rate H = ln 2 / 5 h used by Deng et al. 2026 in an FE edema model.

None proposes β in the range 0.005–0.1 s⁻¹.

### Cited Findings
- [V, abstract] Titze, Švec, Popolo 2003 (JSLHR 46:919-932, DOI 10.1044/1092-4388(2003/072)) define the distance, energy-dissipation and time doses, which accumulate exposure. The abstract mentions no recovery term. — [PMC3158591](https://pmc.ncbi.nlm.nih.gov/articles/PMC3158591)
- [V] τ = 3.7 ± 0.9 h, from exponential fits to self-ratings after 2 h of reading (86 teachers). This converts to β ≈ 7.5×10⁻⁵ s⁻¹ (my conversion). — [PMC3311979](https://pmc.ncbi.nlm.nih.gov/articles/PMC3311979)
- [V] H = −log(0.5)/5 h. This converts to β ≈ 3.85×10⁻⁵ s⁻¹ and τ ≈ 7.2 h (my conversions). The authors call it a pragmatic simplification. — [Deng et al. 2026, PMC12862592](https://pmc.ncbi.nlm.nih.gov/articles/PMC12862592/)
- [V] NCVS: a "vibration dose exposure and recovery model" with two components based on dermal wound healing, used "to give insights on optimal vocal vibration exposure and vocal rest periods". No parameters given. — [NCVS report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- [V] Nanjundeswaran et al. 2015 VFI (J Voice 29(4):433-440, DOI 10.1016/j.jvoice.2014.09.012): factor 3 is "improvement of symptoms with rest". It is a questionnaire with no time constant. — [ETSU record](https://dc.etsu.edu/etsu-works/1762)

### Inferences
- Candidate β values with a documented basis:
  - **Hours** (τ ≈ 3.7–7.2 h; β ≈ 4–8×10⁻⁵ s⁻¹): subjective fatigue and tissue.
  - **Minutes** (τ ≈ 5–20 min; β ≈ 8×10⁻⁴ to 3.3×10⁻³ s⁻¹): PTP, F0, neuromuscular.
- **The current β = 1/300 s⁻¹ ≈ 3.3×10⁻³ s⁻¹ is at the fast end of the minutes component.** The internal proposal (β = 0.005–0.1 s⁻¹; 0.03 s⁻¹) is entirely *faster* than any time course measured in the literature reviewed. Its lower bound (0.005 s⁻¹, τ = 200 s) is the only part that overlaps the minutes component.
- A single-τ model with τ = 300 s cannot reproduce Hunter & Titze's slow trajectory. If VocalDose's H is meant to represent "recent load" (minutes), τ = 300 s is the value best anchored by PTP and F0 data and by the Titze 2007 hypothesis of recovery in "several minutes".

### Gaps
- No published calibration of β in a vocal dosimeter was found.
- No study fits an exponential to PTP or F0 recovery with explicit τ values. The minute-scale τ values above are inferences from "returned to baseline in X min".
