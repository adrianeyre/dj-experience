/**
 * Which file a recording makes (ADR-0026). By default `MediaRecorder` picks a
 * compressed format the browser can write (WebM/Opus on Chromium and Firefox,
 * MP4/AAC on Safari); the WAV option is raw 16-bit PCM, the same everywhere.
 */

/** How a Set is recorded: the browser's compressed format, or lossless WAV. */
export type RecordingFormat = 'compressed' | 'wav';

export const RECORDING_FORMATS: readonly RecordingFormat[] = ['compressed', 'wav'];

export function isRecordingFormat(value: unknown): value is RecordingFormat {
  return RECORDING_FORMATS.some((format) => format === value);
}

/** Audio types to ask `MediaRecorder` for, best first. */
export const AUDIO_MIME_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm'] as const;

/** Video-with-audio types for highlight clips, best first. */
export const VIDEO_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm',
] as const;

/** The first type the browser can record, or null when it can record none of them. */
export function pickMimeType(candidates: readonly string[], isTypeSupported: ((type: string) => boolean) | undefined): string | null {
  if (!isTypeSupported) return null;
  return candidates.find((type) => isTypeSupported(type)) ?? null;
}

/** The browser's own check, or undefined where there's no `MediaRecorder` at all. */
export function browserTypeCheck(): ((type: string) => boolean) | undefined {
  return typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function' ? undefined : (type) => MediaRecorder.isTypeSupported(type);
}

/** The file extension for a recorded type, such as `webm` for `audio/webm;codecs=opus`. */
export function fileExtension(mimeType: string): string {
  const [essence = ''] = mimeType.toLowerCase().split(';');
  const [kind, subtype = ''] = essence.trim().split('/');
  if (subtype === 'wav' || subtype === 'wave' || subtype === 'x-wav') return 'wav';
  if (subtype === 'mp4') return kind === 'audio' ? 'm4a' : 'mp4';
  if (subtype === 'ogg') return 'ogg';
  if (subtype === 'webm') return 'webm';
  return subtype.replace(/[^a-z0-9]/g, '') || 'bin';
}
