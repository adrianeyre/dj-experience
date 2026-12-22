/**
 * The DJ Experience audio engine: plain TypeScript and AudioWorklets, with no
 * React (ADR-0004). Drive it only through `createEngine()` (ADR-0010).
 */
export { createEngine, type Engine, type EngineOptions } from './engine.ts';
export {
  ANY_DECK_MODEL,
  DECK_IDS,
  HOT_CUE_COUNT,
  validateCommand,
  type DeckModelCapabilities,
  type AudioState,
  type CommandValidation,
  type DeckId,
  type DeckSnapshot,
  type EngineCommand,
  type EngineCommandType,
  type EngineEvent,
  type EngineEventType,
  type EngineSnapshot,
  type TrackInfo,
  type TrackLoadError,
} from './protocol.ts';
export type { AudioBackend, AudioInfo, BackendState, DecodedAudio, DeckVoice, MixerVoice, SamplerVoice } from './backend.ts';
export { isSamplePad, PAD_TIMING, SAMPLE_PADS, type SamplePad } from './sampler/pads.ts';
export { DRUM_PATTERN_NAMES, DRUM_PATTERNS, DRUM_STEPS, isDrumPattern, type DrumPattern, type DrumVoice } from './sampler/drums.ts';
export { MC_SHOUT_WORDS, MC_SHOUTS, type McShout } from './sampler/mc.ts';
export {
  DEFAULT_SAMPLER,
  DEFAULT_SAMPLER_UNIT,
  isSamplerId,
  isRollDivision,
  isSamplerSync,
  isSteps,
  NO_SAMPLES,
  ROLL_DIVISIONS,
  SAMPLER_IDS,
  SAMPLER_SYNC_SOURCES,
  type RollDivision,
  type SamplerRoll,
  type SamplerCommand,
  type SamplerCommandType,
  type SamplerId,
  type SamplerSnapshot,
  type SamplerSync,
  type SamplerUnitSnapshot,
} from './sampler/state.ts';
export {
  isSamplerKit,
  isSamplerSound,
  KIT_PADS,
  SAMPLER_KIT_LABELS,
  SAMPLER_KIT_NAMES,
  SAMPLER_KITS,
  SAMPLER_SOUNDS,
  SEQUENCER_PRESETS,
  SEQUENCER_STEPS,
  SOUND_TIMING,
  type SamplerKit,
  type SamplerSound,
  type SoundTiming,
} from './sampler/kits.ts';
export type { RenderedSound } from './sampler/synth.ts';
export {
  DEFAULT_UNIT_EFFECT,
  isUnitEffectBeats,
  isUnitEffectType,
  UNIT_EFFECT_BEATS,
  UNIT_EFFECT_LABELS,
  UNIT_EFFECT_TYPES,
  type UnitEffectBeats,
  type UnitEffectState,
  type UnitEffectType,
} from './sampler/unit-effects.ts';
export { MAX_PAD_SAMPLE_SECONDS } from './sampler/runtime.ts';
export { CRISP_CUT_FADE, CROSSFADER_CURVES, crossfaderGains, eqBandGain, filterSettings, shapedCrossfaderGains, type CrossfaderCurve } from './mixer/levels.ts';
export {
  EFFECT_BEATS,
  EFFECT_TARGETS,
  EFFECT_TYPES,
  EFFECT_TYPES_TEXT,
  isEffectBeats,
  isEffectTarget,
  isEffectType,
  type EffectBeats,
  type EffectsState,
  type EffectTarget,
  type EffectType,
} from './mixer/effects.ts';
export { EQ_BAND_COUNTS, EQ_LAYOUTS, type EqBand, type EqBandCount } from './mixer/eq.ts';
export type { MixerChannelSnapshot, MixerCommand, MixerCommandType, MixerLevels, MixerModelCapabilities, MixerParams, MixerSnapshot } from './mixer/state.ts';
export { DRY_ROOM, ROOM_DECAY_RANGE, ROOM_PRE_DELAY_RANGE, roomGains, validateRoomSettings, type RoomSettings } from './mixer/room.ts';
export {
  createWebAudioBackend,
  PCM_CAPTURE_PROCESSOR_NAME,
  PLAYHEAD_PROCESSOR_NAME,
  type PcmCapture,
  type WebAudioBackend,
  type WebAudioBackendOptions,
} from './web-audio-backend.ts';
export {
  AUDIO_MIME_TYPES,
  browserTypeCheck,
  fileExtension,
  isRecordingFormat,
  pickMimeType,
  RECORDING_FORMATS,
  VIDEO_MIME_TYPES,
  type RecordingFormat,
} from './recording/formats.ts';
export { recordStream, type RecordStreamOptions, type StreamRecording } from './recording/media-recorder.ts';
export { createWavWriter, toInt16, WAV_HEADER_BYTES, wavHeader, type WavWriter } from './recording/wav.ts';
export { DEFAULT_TEMPO_RANGE, PITCH_BEND_MAX, TEMPO_RANGES, tempoRangeFraction, tempoRate, type TempoRange } from './dsp/rate.ts';
export { SECONDS_PER_REVOLUTION, type JogMode, type JogZone } from './dsp/jog.ts';
export {
  isPlatterSpeed,
  MAX_MOTOR_RAMP_SECONDS,
  needleDropSeconds,
  needleRadius,
  onRecord,
  PLATTER_SPEEDS,
  platterSpeedFactor,
  TWELVE_INCH_GROOVES,
  type PlatterSpeed,
  type RecordGrooves,
} from './dsp/turntable.ts';
export { looksLikeAudio } from './load-errors.ts';
export { ID3_GENRES, id3Genre, normaliseKey, NO_TAGS, readTags, readVorbisComment, type TrackTags } from './tags.ts';
export {
  BEAT_GRID_SHIFT_STEP,
  BEAT_JUMP_SIZES,
  BEAT_LOOP_SIZES,
  barSeconds,
  beatAtOrBefore,
  beatPhase,
  beatPosition,
  beatSeconds,
  beatsBetween,
  beatTime,
  MIN_TAPS,
  nearestBeat,
  phaseDifference,
  type GridBeat,
} from './analysis/beat-grid.ts';
export {
  BEATS_PER_BAR,
  LOW_CONFIDENCE,
  type Analyser,
  type AnalysisStatus,
  type BeatGrid,
  type BeatGridEstimate,
  type TrackAnalysis,
  type Waveform,
  type WaveformLevel,
} from './analysis/types.ts';
export { analyseTrack, analysisInput, defaultAnalyser, type AnalysisInput } from './analysis/analyse.ts';
export { onsetAutocorrelationAnalyser } from './analysis/detector.ts';
export {
  createInProcessAnalysisRunner,
  createWorkerAnalysisRunner,
  handleAnalysisRequest,
  type AnalysisRequest,
  type AnalysisResponse,
  type AnalysisRunner,
  type WorkerLike,
} from './analysis/runner.ts';
export { ANALYSIS_VERSION, createMemoryAnalysisCache, type AnalysisCache } from './analysis/cache.ts';
export { computeTrackId, isTrackId, type TrackId } from './analysis/track-id.ts';
export {
  authoredToSeconds,
  barTime,
  checkEditedTimeline,
  isAuthoredMoment,
  isMusicMomentKind,
  momentAt,
  momentKindName,
  MIN_DROP_SPACING_SECONDS,
  MUSIC_MOMENT_KINDS,
  nearestBar,
  normaliseMoments,
  placeTimeline,
  snapToBar,
  type AuthoredMoment,
  type EditedTimeline,
  type MomentSources,
  type MomentPosition,
  type MusicMoment,
  type MusicMomentKind,
} from './analysis/moments.ts';
export { detectMoments, MOMENT_MIN_CONFIDENCE } from './analysis/moment-detector.ts';
export { OVERVIEW_POINTS, WAVEFORM_LEVELS, WAVEFORM_POINTS_PER_SECOND } from './analysis/waveform.ts';

/** Length of one beat in seconds at the given tempo. */
export function beatLengthSeconds(bpm: number): number {
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new RangeError(`BPM must be a positive number, got ${bpm}`);
  }
  return 60 / bpm;
}
