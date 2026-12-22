import { parseArgs } from 'node:util';
import type { FixtureSpec } from './synth.ts';

export const CUSTOM_USAGE = `Generate a one-off fixture (not committed, not checked):
  pnpm fixtures:generate --bpm <bpm> [--offset <seconds>] [--beats <count>]
                         [--end-bpm <bpm>] [--swing <0.5..0.9>] [--name <name>] [--out <dir>]

  --bpm      tempo of the first beat (required for a custom fixture)
  --offset   time of the first downbeat in seconds (default 0)
  --beats    length in beats (default 32)
  --end-bpm  drift linearly to this tempo by the last beat
  --swing    add offbeat hi-hats at this fraction of the beat (0.5 is straight)
  --name     file name without extension (default derived from the options)
  --out      output directory (default the current directory)`;

export interface CustomRequest {
  spec: FixtureSpec;
  outDir: string;
}

function positive(name: string, raw: string | undefined, fallback?: number): number {
  if (raw === undefined) {
    if (fallback === undefined) throw new Error(`--${name} is required`);
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`--${name} must be a non-negative number, got "${raw}"`);
  return value;
}

/**
 * Parses command-line options for a one-off fixture at a given BPM,
 * first-downbeat offset and length, optionally with drift or swing.
 * Returns null when no `--bpm` is given (generate the committed set instead).
 */
export function parseCustomArgs(argv: string[]): CustomRequest | null {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      check: { type: 'boolean' },
      bpm: { type: 'string' },
      offset: { type: 'string' },
      beats: { type: 'string' },
      'end-bpm': { type: 'string' },
      swing: { type: 'string' },
      name: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (values.bpm === undefined) return null;

  const bpm = positive('bpm', values.bpm);
  const endBpm = values['end-bpm'] === undefined ? undefined : positive('end-bpm', values['end-bpm']);
  const firstDownbeatSeconds = positive('offset', values.offset, 0);
  const lengthBeats = Math.round(positive('beats', values.beats, 32));
  const swing = values.swing === undefined ? undefined : positive('swing', values.swing);
  if (bpm <= 0 || (endBpm !== undefined && endBpm <= 0)) throw new Error('Tempo must be above 0 BPM');
  if (lengthBeats < 2) throw new Error('--beats must be at least 2');
  if (swing !== undefined && (swing < 0.5 || swing > 0.9)) throw new Error('--swing must be between 0.5 and 0.9');

  const tempoName = endBpm === undefined ? `${bpm}` : `${bpm}-to-${endBpm}`;
  const name = values.name ?? `custom-${tempoName}${swing === undefined ? '' : '-swing'}`;
  const spec: FixtureSpec = {
    name,
    description: `Custom fixture: ${tempoName} BPM, first downbeat at ${firstDownbeatSeconds} s, ${lengthBeats} beats${swing === undefined ? '' : `, swing ${swing}`}.`,
    sampleRate: 22050,
    beatsPerBar: 4,
    tailSeconds: 0.75,
    tempo: endBpm === undefined ? { kind: 'constant', bpm } : { kind: 'drift', startBpm: bpm, endBpm },
    firstDownbeatSeconds,
    lengthBeats,
    ...(swing === undefined ? {} : { swing }),
  };
  return { spec, outDir: values.out ?? process.cwd() };
}
