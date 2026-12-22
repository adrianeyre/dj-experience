/**
 * Clear messages for Tracks that can't be loaded (PRD §5). Browsers reject
 * both unsupported formats and damaged files with the same decoding error, so
 * the file's type and extension decide which one to report.
 */
import type { TrackLoadError } from './protocol.ts';

/** Extensions of formats at least one supported browser can decode. */
const AUDIO_EXTENSIONS = new Set(['aac', 'aif', 'aiff', 'alac', 'caf', 'flac', 'm4a', 'mp3', 'mp4', 'oga', 'ogg', 'opus', 'wav', 'weba', 'webm']);

export function looksLikeAudio(fileName: string, mimeType = ''): boolean {
  if (mimeType.startsWith('audio/')) return true;
  const extension = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';
  return AUDIO_EXTENSIONS.has(extension);
}

export function describeLoadError(error: TrackLoadError | null, fileName: string, mimeType = ''): { error: TrackLoadError; message: string } {
  const kind = error ?? (looksLikeAudio(fileName, mimeType) ? 'corrupt' : 'unsupported');
  switch (kind) {
    case 'empty':
      return { error: kind, message: `“${fileName}” is empty, so there's nothing to play.` };
    case 'unsupported':
      return { error: kind, message: `“${fileName}” isn't an audio format this browser can play. Try an MP3, WAV, AAC or FLAC file.` };
    default:
      return { error: kind, message: `“${fileName}” couldn't be decoded. The file may be damaged or in a format this browser can't play.` };
  }
}
