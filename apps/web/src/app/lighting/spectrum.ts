/**
 * Spectrum bars for LED walls: an FFT of the master, the only FFT the lights
 * use, and only as a decorative extra (ADR-0015). Everything else is timed
 * from the Beat Grid.
 */

/** Bars across an LED wall. */
export const SPECTRUM_BANDS = 16;
/** The bars cover this range, spaced evenly in pitch (log frequency). */
export const SPECTRUM_LOW_HZ = 40;
export const SPECTRUM_HIGH_HZ = 16_000;

/**
 * Groups FFT bins (each 0 to 255, as `AnalyserNode.getByteFrequencyData`
 * gives them, already in decibels) into `bands` log-spaced levels from 0 to
 * 1, each the loudest bin in its band.
 */
export function spectrumBands(bins: Uint8Array, sampleRate: number, bands = SPECTRUM_BANDS, into = new Float32Array(bands)): Float32Array {
  const binHz = sampleRate / 2 / Math.max(1, bins.length);
  const ratio = SPECTRUM_HIGH_HZ / SPECTRUM_LOW_HZ;
  for (let band = 0; band < bands; band += 1) {
    const low = SPECTRUM_LOW_HZ * ratio ** (band / bands);
    const high = SPECTRUM_LOW_HZ * ratio ** ((band + 1) / bands);
    const first = Math.max(0, Math.floor(low / binHz));
    const last = Math.min(bins.length - 1, Math.max(first, Math.ceil(high / binHz) - 1));
    let loudest = 0;
    for (let bin = first; bin <= last; bin += 1) loudest = Math.max(loudest, bins[bin]!);
    into[band] = loudest / 255;
  }
  return into;
}

export interface MasterSpectrum {
  /** The latest levels, one per band, 0 to 1. */
  read(): Float32Array;
  disconnect(): void;
}

/** Listens to the master (after the Mixer, before the Room Effect) and reads its spectrum. */
export function listenToMaster(master: AudioNode): MasterSpectrum {
  const context = master.context;
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.6;
  analyser.minDecibels = -80;
  analyser.maxDecibels = -10;
  master.connect(analyser);
  const bins = new Uint8Array(analyser.frequencyBinCount);
  const levels = new Float32Array(SPECTRUM_BANDS);
  return {
    read() {
      analyser.getByteFrequencyData(bins);
      return spectrumBands(bins, context.sampleRate, SPECTRUM_BANDS, levels);
    },
    disconnect() {
      master.disconnect(analyser);
    },
  };
}
