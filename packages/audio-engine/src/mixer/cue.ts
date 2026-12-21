/**
 * Pure headphone-cue maths (ADR-0012, ADR-0025). There is one output device,
 * usually the player's headphones, so what reaches it is the Cue Mix: a blend
 * of the cue bus (the Channels whose cue buttons are on, taken before the
 * channel fader) and the master. The master bus itself never changes, so
 * cueing never changes what the room hears, what the meters read or Audible
 * Gain.
 */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The Cue Mix knob, from -1 (cue only) through 0 (an equal-power blend) to 1
 * (master only), as constant-power gains for the cue bus and the master.
 */
export function cueMixGains(cueMix: number): { cue: number; master: number } {
  const t = (clamp(cueMix, -1, 1) + 1) / 2;
  return { cue: t >= 1 ? 0 : Math.cos((t * Math.PI) / 2), master: t <= 0 ? 0 : Math.sin((t * Math.PI) / 2) };
}

/** The headphone output's two ears, each as gains on the cue bus's and the master's left and right signals. */
export interface HeadphoneMatrix {
  left: { cueLeft: number; cueRight: number; masterLeft: number; masterRight: number };
  right: { cueLeft: number; cueRight: number; masterLeft: number; masterRight: number };
}

/**
 * How the cue bus and the master reach the headphones.
 *
 * - Nothing cued: the master, untouched, whatever the Cue Mix and Split Cue say.
 * - Cueing: the Cue Mix blends cue and master in stereo.
 * - Split Cue: cue (summed to mono) in the left ear and master (mono) in the right, as on club mixers.
 */
export function headphoneMatrix({ cueing, cueMix, splitCue }: { cueing: boolean; cueMix: number; splitCue: boolean }): HeadphoneMatrix {
  if (!cueing) {
    return {
      left: { cueLeft: 0, cueRight: 0, masterLeft: 1, masterRight: 0 },
      right: { cueLeft: 0, cueRight: 0, masterLeft: 0, masterRight: 1 },
    };
  }
  if (splitCue) {
    return {
      left: { cueLeft: 0.5, cueRight: 0.5, masterLeft: 0, masterRight: 0 },
      right: { cueLeft: 0, cueRight: 0, masterLeft: 0.5, masterRight: 0.5 },
    };
  }
  const { cue, master } = cueMixGains(cueMix);
  return {
    left: { cueLeft: cue, cueRight: 0, masterLeft: master, masterRight: 0 },
    right: { cueLeft: 0, cueRight: cue, masterLeft: 0, masterRight: master },
  };
}

/** Mixes one stereo frame of cue and master into the headphones, as the graph does. For tests. */
export function mixHeadphones(matrix: HeadphoneMatrix, cue: [number, number], master: [number, number]): [number, number] {
  const ear = (gains: HeadphoneMatrix['left']) => gains.cueLeft * cue[0] + gains.cueRight * cue[1] + gains.masterLeft * master[0] + gains.masterRight * master[1];
  return [ear(matrix.left), ear(matrix.right)];
}
