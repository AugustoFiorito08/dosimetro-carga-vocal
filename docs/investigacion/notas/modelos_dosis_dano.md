# Vocal dose measures and cumulative damage / fatigue models (memory and curvature)

Context: VocalDose computes the per-frame dose as F0 · I · Φ · f(H) · Δt, where H is a recent-load state with exponential recovery (rate β, 1/β = 300 s) and f(H) ∈ {1, linear, power, exponential, saturating}, anchored so f(0)=1 and f(H*)=2 at H* = 300 s.

Access note: the PMC full texts (PMC3158591, PMC4686305, PMC3311979, PMC3397684, PMC7201329) could not be fetched. PMC returned a bot-check page and the Europe PMC full-text endpoints returned errors. Every finding below therefore comes from abstracts and bibliographic metadata, which were retrieved through Europe PMC or search results. Formulas and internal numbers from those full texts are listed under Gaps, not reported as findings.

## 1. Classic vocal dose measures (time, cycle, distance, energy). Do they include memory or recovery?

### Takeaway
None of the standard dose measures (time, cycle, distance, energy dissipation) has memory, recovery or exponential weighting. All are plain cumulative integrals over voiced time. Titze et al. say explicitly that recovery during voicing pauses is not modelled and that it is a needed refinement.

### Cited Findings
- Titze, Švec & Popolo (2003) define three doses:
  - **distance dose**: the accumulated distance that vocal-fold tissue particles travel in their oscillatory trajectory;
  - **energy dissipation dose**: the accumulated heat dissipated per unit volume of vocal fold tissue;
  - **time dose**: the accumulated total phonation time.
  
  They compare these with the vocal loading index, which counts vibration cycles (the cycle dose). All doses are computed from F0 and SPL using empirical rules for viscosity and vocal fold deformation. JSLHR 46(4), DOI 10.1044/1092-4388(2003/072) — [Europe PMC record / PMID 12959470](https://pubs.asha.org/doi/10.1044/1092-4388(2003/072))
- In the same paper, large F0 and SPL variations changed the dose values, "suggesting that accumulation of phonation time alone is insufficient" — [Titze et al. 2003](https://pubs.asha.org/doi/10.1044/1092-4388(2003/072))
- The same abstract ends by stating that the derived safety limits will need refinement based on "the effect of recovery of the vocal fold tissue during voicing pauses". Recovery is therefore acknowledged as missing from the dose definitions — [Titze et al. 2003](https://pubs.asha.org/doi/10.1044/1092-4388(2003/072))
- Titze & Hunter (2015) reformulate vibration dosimetry to include collision stress: energy lost to collision is added to the energy-dissipation dose. They compare time, cycle, distance and energy doses on data from 57 teachers. JSLHR 58(5):1425–1439, DOI 10.1044/2015_JSLHR-S-13-0128 — [ASHA](https://pubs.asha.org/doi/10.1044/2015_JSLHR-S-13-0128); [PMC4686305](https://pmc.ncbi.nlm.nih.gov/articles/PMC4686305)
  - The energy dose "carries the greatest promise" for capturing tissue stress and collision. It also carries the greatest liability because of parameter uncertainty.
  - Cycle dose is the least correlated with the other doses.
  
  — [Titze & Hunter 2015](https://pubs.asha.org/doi/10.1044/2015_JSLHR-S-13-0128)
- The dose measures are used as plain cumulative totals in practice:
  - Contemporary musical theatre students in rehearsal: mean daily distance dose 5,203 m for women and 3,766 m for men (n=3+3). EASE self-ratings were not correlated with distance dose. Zuim, Stewart & Titze, J Voice 2024, DOI 10.1016/j.jvoice.2021.08.006 — [Europe PMC/PMID 34620516](https://doi.org/10.1016/j.jvoice.2021.08.006)
  - Voice actors: about 8,354 m of distance dose in a 4-h acting session. Lei et al., JMIR Form Res 2022, DOI 10.2196/39789 — [PMC9391979](https://doi.org/10.2196/39789)
- Teachers' voicing and silence accumulations depend on classroom reverberation time (n=22 primary-school teachers, split at RT 0.90 s). This is a descriptive analysis of voicing and silence periods, not a recovery-weighted dose. Bottalico, Astolfi & Hunter, JASA 2017, DOI 10.1121/1.4973312 — [PMC5392096](https://doi.org/10.1121/1.4973312)
- Teachers' occupational voicing was 30 ± 11 % per hour, more than twice their non-occupational voicing. Hunter & Titze note that non-occupational voice use "may add key insights into recovery patterns". JSLHR 2010, DOI 10.1044/1092-4388(2009/09-0040) — [PMC3302664](https://doi.org/10.1044/1092-4388(2009/09-0040))

### Inferences
- The project's H state with exponential recovery is an **extension** of the Titze framework, not something taken from it. The most defensible framing is that it implements the refinement Titze et al. (2003) flagged as missing ("recovery … during voicing pauses").
- The VocalDose base integrand F0 · I · Φ · Δt is structurally closest to a cycle or distance dose weighted by intensity. It is not identical to Titze's distance dose, whose amplitude term comes from empirical rules on F0 and SPL. This mapping is an inference, because the full-text formulas were not accessible.
- Titze & Hunter (2015) prefer an energy dose that includes collision. This suggests the I and Φ (adduction/collision) factors matter more than any curvature in f(H). The literature gives curvature no support at all, while it does motivate the energy and collision terms.

### Gaps
- The exact formulas of Titze 2003 and 2015 could not be extracted (amplitude rule, viscosity rule, collision term). Full text is behind a PMC bot check.
- I found no later paper (2015–2026) that adds exponential memory or recovery to a vocal dose definition. I found no reliable source that does so.

## 2. Occupational safety criteria and exposure limits; use of recovery or rest

### Takeaway
The proposed limits are equal-energy, hand-arm-vibration-style limits on total dose: about 500 m of distance dose, or about 17 min of continuous phonation. They contain no recovery kinetics. Pauses enter only because they reduce the dose accumulated per unit of clock time.

### Cited Findings
- Titze (1999), "Toward occupational safety criteria for vocalization", Logopedics Phoniatrics Vocology 24(2):49–54, DOI 10.1080/140154399435110. Main points:
  - Safety limits on sound *production* have received little attention compared with hearing.
  - Occupational vocalization may get insufficient protection because it "lacks a built-in recovery time".
  - The paper suggests voice dosimetry measures.
  
  Abstract only; the full text was not seen. — [IRO Iowa record](https://iro.uiowa.edu/esploro/outputs/journalArticle/Toward-occupational-safety-criteria-for-vocalization/9984719744802771)
- Titze et al. (2003) related vocal fold vibration exposure to industrial limits for hand-transmitted vibration and derived the limits below. — [Titze et al. 2003](https://pubs.asha.org/doi/10.1044/1092-4388(2003/072))
  - A safe **distance dose of about 500 m**.
  - This equals a time dose of about **17 min of continuous vocalization**, or about **35 min of continuous reading** with normal breathing and unvoiced segments.
  - The authors found this limit "rather low for vocalization".
  - "Voicing pauses in normal speech and dialogue effectively prolong the safe time dose."
- Titze & Hunter (2015) define an **equal-energy-dissipation criterion** for potential damage risk. They conclude it can structure trade-offs between loudness, adduction and duration of speech. — [Titze & Hunter 2015](https://pubs.asha.org/doi/10.1044/2015_JSLHR-S-13-0128)
- Chan (2019) used a "critical vibration exposure limit of 1,040 s" (about 17.3 min) as the baseline duration in an ex vivo fatigue test, with exposures up to 4× that limit (4,160 s). JSLHR, DOI 10.1044/2019_JSLHR-S-19-0181 — [PMC7201329](https://doi.org/10.1044/2019_JSLHR-S-19-0181)
- A 2009 trade article says there are no formal US regulations on occupational vocal health. This is secondary, non-peer-reviewed. — [OH&S Online 2009](https://ohsonline.com/articles/2009/07/01/occupational-vocal-health.aspx?Page=4)

### Inferences
- The 1,040 s limit in Chan 2019 matches the "about 17 min" continuous-vocalization limit in Titze 2003 (17 min ≈ 1,020 s). It is probably derived from that limit, but this is unverified because the full text was not read.
- The equal-energy principle comes from hand-arm vibration and noise practice. Like the noise and hand-arm vibration standards it borrows from, it implies dose is **linear in exposure** with no curvature: f(H) = 1. The project's "none" option is therefore the one that matches the published risk criteria. The curved options go beyond the literature.
- The project's recovery time constant of 300 s (5 min) is about 17× shorter than the 17-min continuous-phonation limit. It is also much shorter than the multi-hour recovery observed by Hunter & Titze (2009); see section 4.

### Gaps
- The exchange rate behind the Titze & Hunter 2015 equal-energy criterion (for example, dB per halving of duration) could not be confirmed. Search snippets did not show it.
- No vocal exposure limit was found that uses rest or recovery kinetics explicitly.

## 3. Tissue damage accumulation and repair models (fatigue failure, Miner's rule, S-N, damage-repair kinetics)

### Takeaway
No source was found that applies Miner's rule, S-N/Wöhler curves or explicit damage-repair kinetics with rate constants to vocal folds. The only direct mechanical evidence is Chan's (2019) ex vivo ovine fatigue study, which is frequency dependent and preliminary. The fatigue-failure framework, Miner's linear damage sum plus S-N curves, is established for musculoskeletal disorders (Gallagher).

### Cited Findings
- Chan (2019): 12 sheep vocal fold mucosa specimens underwent sinusoidal simple shear at 46 % strain and 100–230 Hz for 1,040–4,160 s. — [Chan 2019](https://doi.org/10.1044/2019_JSLHR-S-19-0181)
  - At 100 Hz, G′ and G″ generally *decreased* with exposure. At 200 and 230 Hz they generally *increased*.
  - G″ increased significantly at 200 Hz.
  - The response is "highly frequency dependent".
  - The findings are labelled preliminary.
- Gallagher & Schall (2017) argue that musculoskeletal disorders may result from a **fatigue failure process** in tissues. They note that risk tools had not yet included fatigue-failure principles. Ergonomics, DOI 10.1080/00140139.2016.1208848 — [PMID 27376409](https://doi.org/10.1080/00140139.2016.1208848)
- The Lifting Fatigue Failure Tool (LiFFT) estimates a "daily dose" of cumulative low-back loading using fatigue failure principles. Its inputs are load weight, horizontal distance and repetitions. Its cumulative damage metric explained 92 % of deviance in low back disorders in the LMM database, and 72–95 % in an automotive database. Gallagher et al., Appl Ergon 2017, DOI 10.1016/j.apergo.2017.04.016 — [PMID 28477843](https://doi.org/10.1016/j.apergo.2017.04.016)
- Hunter & Titze (2009) compare vocal fatigue to wound healing. Daily voice use is likened to a **chronic wound**, "with the healing and repair mechanisms in a state of constant repair". Ann Otol Rhinol Laryngol 118(6), DOI 10.1177/000348940911800608 — [PMC3311979](https://doi.org/10.1177/000348940911800608)

### Inferences
- Fatigue-failure tools like LiFFT use a Miner-type sum, which is linear in cycles at a given load. The nonlinearity sits in the *per-cycle damage as a function of load amplitude* (the S-N curve), not in the accumulated state. By analogy, curvature belongs in how the dose depends on I and amplitude (the integrand), not in f(H). This is an argument against putting the main nonlinearity in f(H).
- Classical Miner's rule has no repair. The project's exponential-decay H is closer to a damage-repair or chronic-wound framing (Hunter & Titze 2009) than to Miner.
- Chan's frequency-dependent sign change suggests the F0 dependence of tissue fatigue may not be monotonic. A simple F0 multiplier is an approximation (inference).

### Gaps
- No vocal-fold S-N curve, endurance limit or damage-repair rate constant was found in any source.
- LiFFT's exact damage-per-cycle function was not visible in the abstract. I recall it is exponential in load moment, but that is unverified, so it is not reported as a finding.

## 4. Evidence on curvature: is fatigue nonlinear in dose (threshold, accelerating, saturating)? Recovery time scales

### Takeaway
The little empirical evidence available points to **early-rising then saturating** (concave) fatigue trajectories within a session. There is a *hypothesized* threshold beyond which recovery switches regime. Recovery is slow: about 90 % in 4–6 h. I found no study that fits a dose-fatigue curve shape or estimates a curvature parameter. Studies that correlate total dose with self-rated fatigue found weak or no relationships.

### Cited Findings
- **Saturation.** Lei et al. (2020) ran six consecutive 30-min dose-based loading sessions (n=10 women). Overall severity, roughness and strain (CAPE-V) and the SAVRa ratings "increased over the first two thirds of the sessions to reach a maximum, and then decreased slightly". The authors call this "vocal saturation". Applied Sciences 10(3):1192, DOI 10.3390/app10031192 — [PMC7055723](https://doi.org/10.3390/app10031192)
- **Early steep rise, then gentle.** Xue et al. (2019) used 60 min of loading followed by 30 min of rest (n=10). — [J Voice, DOI 10.1016/j.jvoice.2018.03.014](https://doi.org/10.1016/j.jvoice.2018.03.014)
  - Phonation threshold pressure rose significantly within the first 15 min (p = 0.032), then rose more gently over the next 45 min.
  - Self-ratings rose significantly only after 30 min.
  - F0 increased during loading and returned to baseline within 5 min of rest.
  - PTP recovered faster than subjective ratings.
- **Recovery time scale and threshold hypothesis.** Hunter & Titze (2009) followed 86 adults after a 2-h reading load and tracked them for 2 days. — [Hunter & Titze 2009](https://doi.org/10.1177/000348940911800608)
  - Recovery was "90% … within 4 to 6 hours", with full recovery at 12–18 hours.
  - The trajectory resembled chronic wound healing.
  - They propose "likely a vocal fatigue threshold" at which tissue damage would shift the trajectory from chronic to acute.
- **Weak dose-fatigue association.** Zuim et al. (2024) found EASE self-ratings not correlated with distance dose (n=6). — [Zuim et al. 2024](https://doi.org/10.1016/j.jvoice.2021.08.006)
- **Recovery after rest in workplace.** Indian call-center operators (n=50) showed day-long changes, with recovery observed by the next pre-shift. Nallamuthu et al., J Voice 2025, DOI 10.1016/j.jvoice.2025.02.023 — [PMID 40050172](https://doi.org/10.1016/j.jvoice.2025.02.023)

### Inferences
- If the 90 %-in-4–6 h recovery is approximated as a single exponential, τ = t₉₀ / ln 10 ≈ 1.7–2.6 h, or about 6,000–9,400 s. That corresponds to β ≈ 1.1–1.6 × 10⁻⁴ s⁻¹, which is **20–30× slower** than the project's β = 1/300 s. This is my own calculation, and Hunter & Titze did not fit an exponential.
- Different markers recover on very different time scales:
  - F0 recovers in under 5 min (Xue 2019), which is consistent with a τ of a few minutes.
  - PTP recovers faster than self-rating.
  - Perceived fatigue takes hours (Hunter & Titze 2009).
  
  The 300 s choice matches the fast, F0-like or neuromuscular component, not the tissue-recovery component. This argues for either two time constants or an explicit statement of which component H represents.
- Saturating or concave session trajectories (Lei 2020; Xue 2019) describe the *fatigue response* R(dose). They are not evidence that the *dose-rate multiplier* f(H) is convex. A convex f(H) (exponential or power with p > 1) means each unit of vibration is more harmful when recent load is high. No reviewed source measured that directly. The saturating f(H) shape (1 + A·H/(K_H+H)) is the one most consistent with observed plateaus, but that is an analogy, not a fit.
- The anchor f(H*) = 2 at H* = 300 s is not supported or contradicted by any number in the literature. It is a design choice.

### Gaps
- No study fits cumulative dose against self-reported fatigue in teachers with a functional form (threshold, power or exponential), and no curvature exponent was found.
- No published time constant was found for vocal fatigue recovery as an exponential fit. Only the descriptive 90 % at 4–6 h and full recovery at 12–18 h exist.

## 5. Analogous exponential-memory fatigue models in occupational biomechanics

### Takeaway
The three-compartment controller (3CC) muscle-fatigue model is the closest well-parameterized analogue. Its states are Resting, Active and Fatigued, with first-order fatigue rate F and recovery rate R. A later version adds a rest multiplier r. Published optimal F and R are of order 10⁻³–10⁻², and their units could not be verified from the abstracts.

### Cited Findings
- **Original model.** Xia & Frey Law (2008) proposed the three-compartment model, with Active (M_A), Fatigued (M_F) and Resting (M_R) states connected by first-order flows. F is the active-to-fatigued flow and R is the fatigued-to-resting flow. — [Frey-Law et al. 2012 abstract](https://doi.org/10.1016/j.jbiomech.2012.04.018); [Looft et al. 2018](https://doi.org/10.1016/j.jbiomech.2018.06.005)
- **Fitted parameters.** Frey-Law, Looft & Heitsman (2012) fitted F and R to joint-specific intensity-endurance-time curves. Optimal values ranged from F = 0.00589 and R = 0.0182 (ankle) to F = 0.00058 and R = 0.00168 (shoulder). RMS errors ran from 2.7 s (shoulder) to 11.2 s (ankle). J Biomech 45(10), DOI 10.1016/j.jbiomech.2012.04.018 — [PMC3397684](https://doi.org/10.1016/j.jbiomech.2012.04.018)
- **Plateau formula.** Frey-Law et al. (2012) give the steady-state force asymptote as (1 / (F/R + 1)) × 100 %, as cited by Michaud et al. 2024, Front Physiol 15:1366172 — [Frontiers](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2024.1366172/full)
- **Rest multiplier.** Looft, Herkert & Frey-Law (2018) found that the original 3CC over-predicted intermittent fatigue (19–29 % torque-decline error). Adding a rest recovery multiplier r, which augments recovery during rest intervals and represents reperfusion, reduced the error to 6–10 %. The meta-analysis drew on 63 publications. J Biomech 77, DOI 10.1016/j.jbiomech.2018.06.005 — [PMC6092960](https://doi.org/10.1016/j.jbiomech.2018.06.005)
- **Sex and muscle group.** Rakshit, Xiang & Yang (2021) validated the 3CC-r against data from 172 publications. Segregating parameters by functional muscle group and sex cut prediction error by 34 %. J Biomech, DOI 10.1016/j.jbiomech.2021.110695 — [PMID 34454329](https://doi.org/10.1016/j.jbiomech.2021.110695)
- **Slow recovery component.** Michaud et al. (2024) report that a 3CC-r calibration gave 99.8 % recovery after 1 h, against about 75 % observed. This motivated a fourth compartment for long-lasting, non-metabolic fatigue. — [Frontiers 2024](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2024.1366172/full)

### Inferences
- If F and R are per second, the recovery time constants 1/R range from about 55 s (ankle) to about 600 s (shoulder). The project's 1/β = 300 s sits inside that range. The units are **unverified** because the abstract gives no units.
- Three structural lessons from the muscle literature transfer to H:
  - **Rest boosts recovery (Looft 2018).** This motivates a recovery rate during silence that is higher than during voicing. Currently a single β applies at all times.
  - **A single exponential under-represents slow recovery (Michaud 2024).** This mirrors the vocal evidence of minutes for F0 versus hours for perceived fatigue, and argues for a second, slow state.
  - **Steady state between loading and recovery.** The 3CC fatigue state saturates at a load-dependent asymptote set by F/R. A linear-recovery H likewise saturates at a level proportional to the load rate divided by β, so curvature in f(H) only rescales that plateau.
- The 3CC uses **linear first-order kinetics** with no curvature function: fatigue enters through the compartment fraction, not through an exponential multiplier. This supports the "linear" or "saturating" options over the "exponential" option for f(H).

### Gaps
- The units of F and R and the Xia & Frey Law (2008) default values could not be verified, because the full texts were inaccessible.
- The value of Looft's r multiplier was not visible in the abstract.
- No vocal-specific compartment fatigue model with fitted parameters was found.
