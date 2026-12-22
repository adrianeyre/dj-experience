import { describe, expect, it, vi } from 'vitest';
import { decodeWav } from '#fixtures';
import { createWavWriter, fileExtension, isRecordingFormat, pickMimeType, toInt16, WAV_HEADER_BYTES } from '../src/index.ts';
import type { FromCapture } from '../src/recording/capture-processor.ts';

describe('the WAV writer (ADR-0026)', () => {
  it('converts samples to 16-bit, clipping at full scale', () => {
    expect(toInt16(0)).toBe(0);
    expect(toInt16(1)).toBe(32767);
    expect(toInt16(-1)).toBe(-32768);
    expect(toInt16(2)).toBe(32767);
    expect(toInt16(-3)).toBe(-32768);
    expect(toInt16(Number.NaN)).toBe(0);
    expect(toInt16(0.5)).toBe(16384);
  });

  it('writes a 16-bit stereo WAV that reads back as the blocks appended, in order', async () => {
    const writer = createWavWriter(48_000, 2);
    writer.append([Float32Array.from([0, 0.5]), Float32Array.from([0, -0.5])]);
    writer.append([Float32Array.from([0.25]), Float32Array.from([-0.25])]);
    expect(writer.frames).toBe(3);
    const blob = writer.blob();
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(WAV_HEADER_BYTES + 3 * 2 * 2);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('RIFF');
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(12);
    const samples = Array.from({ length: 6 }, (_, i) => view.getInt16(WAV_HEADER_BYTES + i * 2, true));
    expect(samples).toEqual([0, 0, 16384, -16384, 8192, -8192]);
  });

  it('makes a file the fixtures reader decodes, with a missing channel as silence', async () => {
    const writer = createWavWriter(44_100, 1);
    writer.append([Float32Array.from({ length: 441 }, (_, i) => Math.sin(i / 10) * 0.5)]);
    const decoded = decodeWav(new Uint8Array(await writer.blob().arrayBuffer()));
    expect(decoded.sampleRate).toBe(44_100);
    expect(decoded.samples.length).toBe(441);
    expect(decoded.samples[10]).toBeCloseTo(Math.sin(1) * 0.5, 3);

    const stereo = createWavWriter(44_100, 2);
    stereo.append([Float32Array.from([0.5, 0.5])]);
    const view = new DataView(await stereo.blob().arrayBuffer());
    expect([view.getInt16(44, true), view.getInt16(46, true)]).toEqual([16384, 0]);
  });

  it('refuses a nonsense sample rate or channel count', () => {
    expect(() => createWavWriter(0)).toThrow(RangeError);
    expect(() => createWavWriter(44_100.5)).toThrow(RangeError);
    expect(() => createWavWriter(44_100, 0)).toThrow(RangeError);
  });
});

const safari = (type: string) => type.startsWith('audio/mp4');

describe('recording formats (ADR-0026)', () => {
  it('picks the first type the browser can record, or none', () => {
    expect(pickMimeType(['audio/webm;codecs=opus', 'audio/mp4'], safari)).toBe('audio/mp4');
    expect(pickMimeType(['audio/webm;codecs=opus', 'audio/mp4'], () => true)).toBe('audio/webm;codecs=opus');
    expect(pickMimeType(['audio/webm'], () => false)).toBeNull();
    expect(pickMimeType(['audio/webm'], undefined)).toBeNull();
  });

  it('names files by what they hold', () => {
    expect(fileExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(fileExtension('audio/mp4;codecs=mp4a.40.2')).toBe('m4a');
    expect(fileExtension('video/mp4')).toBe('mp4');
    expect(fileExtension('audio/ogg; codecs=opus')).toBe('ogg');
    expect(fileExtension('audio/wav')).toBe('wav');
    expect(fileExtension('')).toBe('bin');
  });

  it('knows the two formats', () => {
    expect(isRecordingFormat('compressed')).toBe(true);
    expect(isRecordingFormat('wav')).toBe(true);
    expect(isRecordingFormat('mp3')).toBe(false);
  });
});

describe('the PCM capture worklet (ADR-0026)', () => {
  type Processor = { port: MessagePort; process(inputs: Float32Array[][]): boolean };
  async function loadProcessor(options: { channelCount: number; blockFrames: number }) {
    let Registered: (new (options: unknown) => Processor) | null = null;
    const posted: FromCapture[] = [];
    const listeners: ((event: { data: unknown }) => void)[] = [];
    class FakeProcessor {
      readonly port = {
        postMessage: (message: FromCapture) => posted.push(message),
        addEventListener: (_type: string, listener: (event: { data: unknown }) => void) => listeners.push(listener),
        start: () => {},
      } as unknown as MessagePort;
    }
    vi.stubGlobal('AudioWorkletProcessor', FakeProcessor);
    vi.stubGlobal('registerProcessor', (_name: string, processor: new (options: unknown) => Processor) => {
      Registered = processor;
    });
    vi.resetModules();
    const { registerCaptureProcessor } = await import('../src/recording/capture-processor.ts');
    registerCaptureProcessor();
    vi.unstubAllGlobals();
    const processor = new Registered!({ processorOptions: options });
    return { processor, posted, send: (data: unknown) => listeners.forEach((listener) => listener({ data })) };
  }

  it('posts full blocks as they fill, then the rest and "done" when stopped', async () => {
    const { processor, posted, send } = await loadProcessor({ channelCount: 2, blockFrames: 4 });
    const left = Float32Array.from([1, 2, 3]);
    const right = Float32Array.from([-1, -2, -3]);
    expect(processor.process([[left, right]])).toBe(true);
    expect(posted).toEqual([]);
    processor.process([[left, right]]);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toEqual({ type: 'pcm', channels: [Float32Array.from([1, 2, 3, 1]), Float32Array.from([-1, -2, -3, -1])] });
    send({ type: 'stop' });
    expect(posted.slice(1)).toEqual([{ type: 'pcm', channels: [Float32Array.from([2, 3]), Float32Array.from([-2, -3])] }, { type: 'done' }]);
    expect(processor.process([[left, right]])).toBe(false);
  });

  it('records silence when nothing is connected, and copies a mono input to both ears', async () => {
    const { processor, posted, send } = await loadProcessor({ channelCount: 2, blockFrames: 1024 });
    processor.process([[]]);
    processor.process([[Float32Array.from([0.5, 0.5])]]);
    send({ type: 'stop' });
    const block = posted[0] as Extract<FromCapture, { type: 'pcm' }>;
    expect(block.channels[0]).toHaveLength(130);
    expect(block.channels[0]!.slice(128)).toEqual(Float32Array.from([0.5, 0.5]));
    expect(block.channels[1]!.slice(128)).toEqual(Float32Array.from([0.5, 0.5]));
    expect(block.channels[0]!.slice(0, 128).every((sample) => sample === 0)).toBe(true);
  });
});
