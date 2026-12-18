// Session flow (spec §16): calibrate -> enrol -> measure. Browser-free: it consumes
// frame messages, so it runs identically behind the AudioWorklet port or in Node tests.
import { DEFAULT_CALIBRATION_CONFIG, calibrationDrift, computeCalibration } from '../dsp/acoustic-calibration.js';
import { classifyFrame, createFrameClassifier } from '../dsp/frame-classifier.js';
import { createHighPassFilter } from '../dsp/high-pass.js';
import { calibrateNoiseFloor, framePeak, frameRms, toDb } from '../dsp/signal-quality.js';
import { quantile } from '../stats/descriptive.js';
import { DEFAULT_IDENTITY_CONFIG, enrollProfile, ownAcceptance } from '../dsp/speaker-profile.js';
import {
  ALGORITHM_VERSION,
  createFrameRecordLog,
  formatFrameRow,
  serializeParameters,
} from '../export/csv-exporter.js';
import { createVocalLoadState, stepVocalLoad } from '../vocal-load.js';

export const MODES = Object.freeze({
  IDLE: 'idle',
  CALIBRATING: 'calibrating',
  ACOUSTIC_CALIBRATING: 'acoustic_calibrating',
  ENROLLING: 'enrolling',
  REFERENCING: 'referencing',
  CHECKING: 'checking',
  RECORDING: 'recording',
  MEASURING: 'measuring',
  PAUSED: 'paused',
});

/** Gap between the accept and reject thresholds of the identity hysteresis. */
const THRESHOLD_HYSTERESIS = DEFAULT_IDENTITY_CONFIG.acceptThreshold - DEFAULT_IDENTITY_CONFIG.rejectThreshold;

export const DEFAULT_SESSION_CONFIG = Object.freeze({
  calibrationSeconds: 5, // spec §16: at least 5 s of quiet ambient
  enrollTargetSeconds: 15, // spec §6.1: 10-20 s of valid voice
  enrollMinSeconds: 10,
  enrollMaxWallSeconds: 45, // give up if not enough valid voice within this audio time
  maxPrototypes: 8,
  checkSeconds: 4, // «Probá tu perfil»: valid voice scored against the profile
  checkMaxWallSeconds: 15,
  referenceSeconds: 30, // spec §10.1: standardised reading in the habitual voice
  referenceMinValidSeconds: 8, // accepted phonation needed for A_0
  acousticCalibrationSeconds: 5, // reference tone capture (protocol §10.1)
  calibratedReferencePressure: 1, // P_0 in Pa (94 dB SPL) for calibrated sessions; a modelling convention
});

const CALIBRATION_PHASES = ['pre', 'post'];

/** How A_0 was obtained (spec §10.1): reading a standard text in the habitual voice. */
export const VOICE_REFERENCE_METHOD = 'connected_speech';

const CAPTURE_SETTINGS = ['autoGainControl', 'noiseSuppression', 'echoCancellation'];

/** Browser processing of the capture: true / false as reported, null when unknown. */
function captureSettingsOf(settings) {
  return Object.fromEntries(CAPTURE_SETTINGS.map((k) => [k, typeof settings?.[k] === 'boolean' ? settings[k] : null]));
}

const onOff = (value) => (value === null ? 'unknown' : value ? 'on' : 'off');

const now = () => globalThis.performance?.now() ?? Date.now();

/**
 * @param {{ sampleRate: number, config?: object, classifierConfig?: object, loadOptions?: object,
 *   calibrationConfig?: object }} options
 */
export function createSessionController({ sampleRate, config, classifierConfig, loadOptions, calibrationConfig } = {}) {
  if (!(sampleRate > 0)) throw new RangeError(`sampleRate must be > 0, got ${sampleRate}`);
  const cfg = { ...DEFAULT_SESSION_CONFIG, ...config };
  const listeners = new Set();
  // Every frame goes through it (idle ones too) so the filter state stays continuous.
  const highPass = createHighPassFilter(sampleRate);

  let mode = MODES.IDLE;
  let noiseFloorRms = null;
  let profile = null;
  let enrolFrameDuration = null;
  // A_0 of the standardised reading in the habitual voice (spec §10.1):
  // { method, textId, rms, levelDbfs, p10Dbfs, p50Dbfs, p90Dbfs, durationS, validS }
  let voiceReference = null;
  /** Stable reference of the enrolment readings (protocol decision 2), set by the app; null: the daily one is used. */
  let stableReference = null;
  let captureSettings = captureSettingsOf(null);
  let task = null; // { resolve, reject, onFrame } of the running calibration / enrolment
  let classifier = null;
  let load = null;
  let latest = null;
  let similarityThreshold = classifierConfig?.identity?.acceptThreshold ?? DEFAULT_IDENTITY_CONFIG.acceptThreshold;
  const records = createFrameRecordLog(); // rows of the current / last session (spec §13)
  let sessionParams = null;
  let firstSample = null;
  let acousticCalibration = null; // latest pre calibration, applied at the next start()
  let sessionCalibration = null; // pre calibration used by the current / last session
  let postCalibration = null;
  let drift = null;
  let recordedParameters = null; // parameters at start(); the post calibration appends to them
  const stats = {
    framesReceived: 0,
    framesProcessed: 0,
    droppedFrames: 0, // sequence gaps between worklet and main thread
    discontinuities: 0, // render-quantum gaps reported by the worklet
    overruns: 0, // frames whose processing took longer than their duration
    maxProcessingMs: 0,
    lastSequence: null,
  };

  const emit = (event) => listeners.forEach((fn) => fn(event));

  function beginTask(nextMode, onFrame) {
    if (mode !== MODES.IDLE) throw new Error(`cannot start ${nextMode} while ${mode}`);
    mode = nextMode;
    return new Promise((resolve, reject) => {
      task = {
        onFrame,
        resolve: (value) => { task = null; mode = MODES.IDLE; resolve(value); },
        reject: (error) => { task = null; mode = MODES.IDLE; reject(error); },
      };
    });
  }

  function calibrate() {
    const levels = [];
    let elapsed = 0;
    return beginTask(MODES.CALIBRATING, (samples, dt) => {
      levels.push(frameRms(samples));
      elapsed += dt;
      emit({ type: 'progress', mode, elapsed, target: cfg.calibrationSeconds });
      if (elapsed >= cfg.calibrationSeconds) {
        noiseFloorRms = calibrateNoiseFloor(levels, classifierConfig?.quality);
        profile = null; // a new acoustic baseline invalidates the previous enrolment
        voiceReference = null;
        task.resolve(noiseFloorRms);
      }
    });
  }

  /**
   * Reference-tone calibration (protocol §10.1). `pre` sets C_mic for the next start();
   * `post` checks the drift against the calibration the last session used.
   * @param {{ referenceDbSpl?: number, phase?: 'pre' | 'post' }} [options]
   */
  function calibrateAcoustic({ referenceDbSpl, phase = 'pre' } = {}) {
    if (!CALIBRATION_PHASES.includes(phase)) return Promise.reject(new RangeError(`unknown calibration phase "${phase}"`));
    if (phase === 'post' && (sessionCalibration === null || records.length === 0)) {
      return Promise.reject(new Error('the post check needs a calibrated session with recorded frames'));
    }
    const config = { ...DEFAULT_CALIBRATION_CONFIG, ...calibrationConfig };
    if (referenceDbSpl !== undefined) config.referenceDbSpl = referenceDbSpl;
    const frames = [];
    let elapsed = 0;
    return beginTask(MODES.ACOUSTIC_CALIBRATING, (samples, dt) => {
      frames.push({ rms: frameRms(samples), peak: framePeak(samples), dt });
      elapsed += dt;
      emit({ type: 'progress', mode, elapsed, target: cfg.acousticCalibrationSeconds });
      if (elapsed < cfg.acousticCalibrationSeconds) return;
      let calibration;
      try {
        calibration = computeCalibration(frames, config);
      } catch (error) {
        task.reject(error);
        return;
      }
      if (phase === 'pre') {
        acousticCalibration = calibration;
      } else {
        postCalibration = calibration;
        drift = calibrationDrift(sessionCalibration, calibration, { toleranceDb: config.driftToleranceDb });
        sessionParams = { ...sessionParams, parameters: `${recordedParameters};${serializeParameters(postParameters())}` };
      }
      task.resolve(calibration);
    });
  }

  const postParameters = () => ({
    calPostCoefficient: postCalibration.coefficient,
    calDriftPct: drift.percent,
    calDriftDb: drift.db,
    calWithinTolerance: drift.withinTolerance,
  });

  function enroll() {
    if (noiseFloorRms === null) return Promise.reject(new Error('calibrate the ambient noise before enrolling'));
    let state = createFrameClassifier({ config: classifierConfig, noiseFloorRms });
    const vectors = [];
    const f0s = [];
    let validTime = 0;
    let elapsed = 0;
    let frameDuration = 0;
    const finish = () => {
      try {
        profile = enrollProfile(vectors, {
          maxPrototypes: cfg.maxPrototypes,
          frameDuration,
          minDuration: cfg.enrollMinSeconds,
          f0: f0s,
        });
        enrolFrameDuration = frameDuration;
        voiceReference = null; // a new profile needs a new reference reading
        task.resolve(profile);
      } catch (error) {
        task.reject(error);
      }
    };
    return beginTask(MODES.ENROLLING, (samples, dt) => {
      const result = classifyFrame(state, samples, sampleRate);
      state = result.state;
      elapsed += dt;
      frameDuration = dt;
      if (result.analysis.V === 1 && result.analysis.Q === 1) {
        vectors.push(result.analysis.features);
        f0s.push(result.analysis.f0);
        validTime += dt;
      }
      latest = { analysis: result.analysis, load: null };
      emit({ type: 'progress', mode, elapsed, validTime, target: cfg.enrollTargetSeconds });
      if (validTime >= cfg.enrollTargetSeconds) finish();
      else if (elapsed >= cfg.enrollMaxWallSeconds) {
        if (validTime >= cfg.enrollMinSeconds) finish();
        else task.reject(new Error(`only ${validTime.toFixed(1)} s of valid voice in ${elapsed.toFixed(1)} s; need ${cfg.enrollMinSeconds} s`));
      }
    });
  }

  /**
   * «Probá tu perfil» (design, Enrolamiento): scores `checkSeconds` of valid voice against the
   * profile. `score` is the median speaker score of those frames; it is recognised when it reaches
   * the similarity threshold the measurement will use. Nothing of the session changes.
   * @returns {Promise<{ score: number, threshold: number, recognized: boolean, voicedS: number }>}
   */
  function checkProfile() {
    if (profile === null) return Promise.reject(new Error('enrol the speaker before checking the profile'));
    let state = createFrameClassifier({ profile, config: classifierConfig, noiseFloorRms });
    const scores = [];
    let validTime = 0;
    let elapsed = 0;
    return beginTask(MODES.CHECKING, (samples, dt) => {
      const result = classifyFrame(state, samples, sampleRate);
      state = result.state;
      elapsed += dt;
      if (result.analysis.speakerScore !== null) {
        scores.push(result.analysis.speakerScore);
        validTime += dt;
      }
      latest = { analysis: result.analysis, load: null };
      emit({ type: 'progress', mode, elapsed, validTime, target: cfg.checkSeconds });
      if (validTime >= cfg.checkSeconds) {
        const sorted = scores.toSorted((a, b) => a - b);
        const score = sorted[Math.floor(sorted.length / 2)];
        task.resolve({ score, threshold: similarityThreshold, recognized: score >= similarityThreshold, voicedS: validTime });
      } else if (elapsed >= cfg.checkMaxWallSeconds) {
        task.reject(new Error(`only ${validTime.toFixed(1)} s of valid voice in ${elapsed.toFixed(1)} s; need ${cfg.checkSeconds} s`));
      }
    });
  }

  /**
   * Standardised own-voice reference (spec §10.1): reading the standard text in the
   * habitual voice for `referenceSeconds`. A_0 is the median RMS of the frames accepted as
   * the speaker's phonation (V = W = Q = 1); P10 and P90 show how steady the reading was.
   * @param {{ textId?: string | null }} [options] id of the text read
   */
  function captureVoiceReference({ textId = null } = {}) {
    if (profile === null) return Promise.reject(new Error('enrol the speaker before the voice reference'));
    let state = createFrameClassifier({
      profile,
      config: { ...classifierConfig, identity: { ...classifierConfig?.identity, ...identityThresholds() } },
      noiseFloorRms,
    });
    const accepted = [];
    let validS = 0;
    let elapsed = 0;
    return beginTask(MODES.REFERENCING, (samples, dt) => {
      const result = classifyFrame(state, samples, sampleRate);
      state = result.state;
      elapsed += dt;
      const { V, W, Q } = result.analysis;
      if (V === 1 && W === 1 && Q === 1) {
        accepted.push(result.analysis.rms);
        validS += dt;
      }
      latest = { analysis: result.analysis, load: null };
      emit({ type: 'progress', mode, elapsed, validTime: validS, target: cfg.referenceSeconds });
      if (elapsed < cfg.referenceSeconds - 1e-9) return;
      if (validS < cfg.referenceMinValidSeconds) {
        task.reject(Object.assign(
          new Error(`only ${validS.toFixed(1)} s of your voice in ${elapsed.toFixed(1)} s; need ${cfg.referenceMinValidSeconds} s`),
          { code: 'reference_too_short' },
        ));
        return;
      }
      const sorted = [...accepted].sort((a, b) => a - b);
      const rms = quantile(sorted, 0.5, { sorted: true });
      voiceReference = Object.freeze({
        method: VOICE_REFERENCE_METHOD,
        textId,
        rms,
        levelDbfs: toDb(rms),
        p10Dbfs: toDb(quantile(sorted, 0.1, { sorted: true })),
        p25Dbfs: toDb(quantile(sorted, 0.25, { sorted: true })),
        p50Dbfs: toDb(rms),
        p75Dbfs: toDb(quantile(sorted, 0.75, { sorted: true })),
        p90Dbfs: toDb(quantile(sorted, 0.9, { sorted: true })),
        durationS: elapsed,
        validS,
      });
      task.resolve(voiceReference);
    });
  }

  /** Browser processing reported for the capture track (getSettings()), recorded with the session. */
  /**
   * The stable own-voice reference for the next sessions (src/store/voice-baseline.js), or null to
   * normalise to the daily reading as before. Needs `a0Rms` > 0; ignored by calibrated sessions.
   */
  function setStableReference(baseline) {
    if (baseline !== null && baseline !== undefined && !(Number.isFinite(baseline.a0Rms) && baseline.a0Rms > 0)) {
      throw new RangeError('a stable reference needs its A0 (a0Rms > 0)');
    }
    stableReference = baseline ?? null;
  }

  function setCaptureSettings(settings) {
    captureSettings = captureSettingsOf(settings);
  }

  const identityThresholds = () => ({
    acceptThreshold: similarityThreshold,
    rejectThreshold: Math.max(0, similarityThreshold - THRESHOLD_HYSTERESIS),
  });

  /**
   * Estimated share of the speaker's own voice that the profile attributes to her at the
   * current threshold (held-out enrolment frames, spec §6.4); null without a profile or
   * when the enrolment was too short to cross-validate.
   */
  let qualityCache = { profile: null, threshold: null, value: null };
  function profileQuality() {
    if (profile === null) return null;
    if (qualityCache.profile !== profile || qualityCache.threshold !== similarityThreshold) {
      const value = ownAcceptance(profile, { ...classifierConfig?.identity, ...identityThresholds() }, enrolFrameDuration ?? undefined);
      qualityCache = { profile, threshold: similarityThreshold, value };
    }
    return qualityCache.value;
  }

  /** Speaker similarity accept threshold (spec §12); applied at the next start(). */
  /**
   * PRE/POST assessment take (spec §23): `leadInSeconds` of silence, then `seconds` of the
   * task, held only in memory. The caller analyses and discards it; nothing is kept here,
   * and a cancelled take is zeroed.
   */
  function recordSample({ seconds, leadInSeconds = 1 } = {}) {
    if (!(seconds > 0) || !(leadInSeconds >= 0)) return Promise.reject(new RangeError('recordSample needs seconds > 0 and leadInSeconds >= 0'));
    const buffer = new Float32Array(Math.ceil((seconds + leadInSeconds) * sampleRate));
    let filled = 0;
    const take = beginTask(MODES.RECORDING, (samples) => {
      const n = Math.min(samples.length, buffer.length - filled);
      buffer.set(samples.subarray(0, n), filled);
      filled += n;
      emit({ type: 'progress', mode, elapsed: filled / sampleRate, target: buffer.length / sampleRate, leadInSeconds });
      if (filled >= buffer.length) task.resolve(buffer);
    });
    return take.catch((error) => {
      buffer.fill(0);
      throw error;
    });
  }

  function setSimilarityThreshold(value) {
    if (!(value > 0 && value <= 1)) throw new RangeError(`similarity threshold must be in (0, 1], got ${value}`);
    similarityThreshold = value;
  }

  function start() {
    if (mode !== MODES.IDLE) throw new Error(`cannot start measuring while ${mode}`);
    if (profile === null) throw new Error('enrol the speaker before starting a session');
    if (acousticCalibration === null && voiceReference === null) {
      throw Object.assign(new Error('take the voice reference (standard text, habitual voice) before starting'), {
        code: 'voice_reference_required',
      });
    }
    const identity = { ...classifierConfig?.identity, ...identityThresholds() };
    sessionCalibration = acousticCalibration;
    postCalibration = null;
    drift = null;
    const calibrated = sessionCalibration !== null;
    // Without calibration the intensity is normalised to the own habitual voice: I = 1 there.
    const normalized = !calibrated;
    const calibration = calibrated
      ? { pressureScale: sessionCalibration.coefficient }
      : normalized ? { pressureScale: 1 / (stableReference?.a0Rms ?? voiceReference.rms) } : {};
    classifier = createFrameClassifier({ profile, config: { ...classifierConfig, identity, ...calibration }, noiseFloorRms });
    load = createVocalLoadState(
      calibrated
        ? { referencePressure: cfg.calibratedReferencePressure, ...loadOptions, calibrated: true, capture: captureSettings }
        : { ...loadOptions, ownVoiceReference: voiceReference, ownVoiceBaseline: stableReference, capture: captureSettings },
    );
    const ref = load.ownVoiceReference;
    const { pitch, quality, identity: id, noisePeriodicityMax, minVocalBandRatio } = classifier.config;
    sessionParams = {
      algorithmVersion: ALGORITHM_VERSION,
      parameters: serializeParameters({
        sampleRate,
        ...load.params,
        units: load.units,
        referencePressure: load.referencePressure,
        ownVoiceRefDbfs: load.ownVoiceReferenceDbfs ?? undefined,
        ownVoiceRefMethod: ref?.method,
        ownVoiceRefTextId: ref?.textId ?? undefined,
        ownVoiceRefP10Dbfs: ref?.p10Dbfs,
        ownVoiceRefP25Dbfs: ref?.p25Dbfs,
        ownVoiceRefP75Dbfs: ref?.p75Dbfs,
        ownVoiceRefP90Dbfs: ref?.p90Dbfs,
        ownVoiceRefValidS: ref?.validS,
        ownVoiceDailyDbfs: load.ownVoiceBaseline ? ref?.p50Dbfs : undefined,
        ownVoiceBaselineCvPct: load.ownVoiceBaseline?.cvPct ?? undefined,
        agc: onOff(load.capture.autoGainControl),
        noiseSuppression: onOff(load.capture.noiseSuppression),
        echoCancellation: onOff(load.capture.echoCancellation),
        noiseFloorRms,
        prototypes: profile.prototypes.length,
        acceptThreshold: id.acceptThreshold,
        rejectThreshold: id.rejectThreshold,
        smoothing: id.smoothing,
        referenceDistance: profile.referenceDistance,
        ownAcceptance: profileQuality() ?? undefined,
        f0Low: profile.f0Range?.low,
        f0High: profile.f0Range?.high,
        minF0: pitch.minF0,
        maxF0: pitch.maxF0,
        yinThreshold: pitch.threshold,
        gateSnrDb: quality.gateSnrDb,
        minSnrDb: quality.minSnrDb,
        maxCrestFactor: quality.maxCrestFactor,
        noisePeriodicityMax,
        minVocalBandRatio,
        highPassHz: highPass.cutoffHz,
        calRefDbSpl: sessionCalibration?.referenceDbSpl,
        calCoefficient: sessionCalibration?.coefficient,
      }),
    };
    recordedParameters = sessionParams.parameters;
    records.clear();
    firstSample = null;
    mode = MODES.MEASURING;
    return load;
  }

  function pause() {
    if (mode !== MODES.MEASURING) throw new Error(`cannot pause while ${mode}`);
    mode = MODES.PAUSED;
  }

  function resume() {
    if (mode !== MODES.PAUSED) throw new Error(`cannot resume while ${mode}`);
    mode = MODES.MEASURING;
  }

  /** Finishes measuring (records are kept for export) or cancels a calibration / enrolment. */
  function stop() {
    if (task) task.reject(new Error(`${mode} cancelled`));
    mode = MODES.IDLE;
    return load;
  }

  /**
   * CSV of the current or last session; null when nothing was recorded. The parameters,
   * including those added after recording (post calibration), go on the first row.
   */
  function exportCsv() {
    return records.toCsv(sessionParams?.parameters ?? '');
  }

  /** The same CSV as lazy chunks for the download (see createFrameRecordLog); null when nothing was recorded. */
  function exportCsvChunks(options) {
    return records.length === 0 ? null : records.chunks(sessionParams?.parameters ?? '', options);
  }

  function measure(samples, startSample) {
    const result = classifyFrame(classifier, samples, sampleRate);
    classifier = result.state;
    load = stepVocalLoad(load, result.frame);
    // Audio-clock timestamp: paused intervals show up as gaps between rows.
    if (firstSample === null && startSample !== undefined) firstSample = startSample;
    const timestamp = firstSample === null ? result.analysis.timestamp : (startSample - firstSample) / sampleRate;
    records.push(formatFrameRow(result.analysis, load, { ...sessionParams, timestamp }));
    latest = { analysis: result.analysis, load, timestamp };
    emit({ type: 'frame', analysis: result.analysis, load, timestamp });
  }

  /** Entry point for worklet messages: { type: 'frame', samples, sequence, discontinuities }. */
  function handleMessage(message) {
    if (message?.type !== 'frame') return;
    stats.framesReceived++;
    if (stats.lastSequence !== null && message.sequence > stats.lastSequence + 1) {
      stats.droppedFrames += message.sequence - stats.lastSequence - 1;
    }
    stats.lastSequence = message.sequence;
    stats.discontinuities = message.discontinuities ?? stats.discontinuities;
    const samples = highPass.process(message.samples);
    if (mode === MODES.IDLE || mode === MODES.PAUSED) return;

    const dt = samples.length / sampleRate;
    const t0 = now();
    if (mode === MODES.MEASURING) measure(samples, message.startSample);
    else task.onFrame(samples, dt);
    const elapsedMs = now() - t0;
    stats.framesProcessed++;
    stats.maxProcessingMs = Math.max(stats.maxProcessingMs, elapsedMs);
    if (elapsedMs > dt * 1000) stats.overruns++;
  }

  return {
    handleMessage,
    calibrate,
    enroll,
    captureVoiceReference,
    setCaptureSettings,
    setStableReference,
    recordSample,
    start,
    pause,
    resume,
    stop,
    exportCsv,
    exportCsvChunks,
    setSimilarityThreshold,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get mode() { return mode; },
    checkProfile,
    calibrateAcoustic,
    get noiseFloorRms() { return noiseFloorRms; },
    get acousticCalibration() { return acousticCalibration; },
    get sessionCalibration() { return sessionCalibration; },
    get postCalibration() { return postCalibration; },
    get calibrationDrift() { return drift; },
    get profile() { return profile; },
    get voiceReference() { return voiceReference; },
    get stableReference() { return stableReference; },
    get captureSettings() { return { ...captureSettings }; },
    get load() { return load; },
    get latest() { return latest; },
    get stats() { return { ...stats }; },
    get recordCount() { return records.length; },
    get similarityThreshold() { return similarityThreshold; },
    get profileQuality() { return profileQuality(); },
    sampleRate,
  };
}
