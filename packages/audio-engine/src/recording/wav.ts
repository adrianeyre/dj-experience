/**
 * Builds a WAV file from blocks of raw PCM as they arrive (ADR-0026). Each
 * block is converted to 16-bit straight away, so a long Set holds two bytes
 * per sample in memory rather than four: about 100 MB for 10 minutes of
 * stereo at 44.1 kHz. It's the same file in every browser.
 */

/** Bytes in the RIFF/WAVE header written before the samples. */
export const WAV_HEADER_BYTES = 44;

export interface WavWriter {
  readonly sampleRate: number;
  readonly channelCount: number;
  /** Frames written so far. */
  readonly frames: number;
  /** Appends one block: one array per channel, all the same length. A missing channel is written as silence. */
  append(channels: readonly Float32Array[]): void;
  /** The WAV file of everything appended so far. */
  blob(): Blob;
}

/** A float sample as a signed 16-bit integer, clipped to full scale. */
export function toInt16(sample: number): number {
  const clipped = Number.isFinite(sample) ? Math.max(-1, Math.min(1, sample)) : 0;
  return clipped < 0 ? Math.round(clipped * 0x8000) : Math.round(clipped * 0x7fff);
}

/** The 44-byte header of a 16-bit PCM WAV file holding `frames` frames. */
export function wavHeader(frames: number, sampleRate: number, channelCount: number): ArrayBuffer {
  const blockAlign = channelCount * 2;
  const dataBytes = frames * blockAlign;
  const header = new DataView(new ArrayBuffer(WAV_HEADER_BYTES));
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) header.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  header.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // PCM
  header.setUint16(22, channelCount, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * blockAlign, true);
  header.setUint16(32, blockAlign, true);
  header.setUint16(34, 16, true);
  text(36, 'data');
  header.setUint32(40, dataBytes, true);
  return header.buffer;
}

export function createWavWriter(sampleRate: number, channelCount = 2): WavWriter {
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError(`The sample rate must be a positive whole number, got ${sampleRate}`);
  if (!Number.isInteger(channelCount) || channelCount < 1) throw new RangeError(`There must be at least one channel, got ${channelCount}`);
  const blocks: Int16Array<ArrayBuffer>[] = [];
  let frames = 0;
  return {
    sampleRate,
    channelCount,
    get frames() {
      return frames;
    },
    append(channels) {
      const length = channels[0]?.length ?? 0;
      if (length === 0) return;
      const block = new Int16Array(length * channelCount);
      for (let channel = 0; channel < channelCount; channel += 1) {
        const samples = channels[channel];
        if (!samples) continue;
        for (let i = 0; i < length; i += 1) block[i * channelCount + channel] = toInt16(samples[i] ?? 0);
      }
      blocks.push(block);
      frames += length;
    },
    blob() {
      return new Blob([wavHeader(frames, sampleRate, channelCount), ...blocks], { type: 'audio/wav' });
    },
  };
}
