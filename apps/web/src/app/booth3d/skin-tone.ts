/**
 * The crowd's skin tones. Where everyone stands, and what they wear, is the
 * same every night (`crowdLayout`), but their skin tone is drawn afresh each
 * visit, anywhere along the palette from the palest to the darkest, so the
 * crowd is a different mix every time and not six shades repeated.
 */

/** The palette's stops, palest to darkest. A tone can fall anywhere between two neighbours. */
export const SKIN = ['#f1c7a5', '#e0ac85', '#c68863', '#9a6447', '#6e4630', '#4a2f22'] as const;

const channels = (hex: string): [number, number, number] => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
};

/** A skin tone from a roll, 0 to 1: 0 is the palest stop, 1 the darkest, and everything between is blended from its two nearest stops. */
export function skinTone(roll: number, palette: readonly string[] = SKIN): string {
  const at = Math.min(1, Math.max(0, Number.isFinite(roll) ? roll : 0)) * (palette.length - 1);
  const from = Math.min(Math.floor(at), palette.length - 2);
  const t = at - from;
  const a = channels(palette[from]!);
  const b = channels(palette[from + 1]!);
  return `#${a.map((channel, index) => Math.round(channel + (b[index]! - channel) * t).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Each person's skin roll, by their place in the layout. Drawn the first time
 * someone is asked for and kept for the rest of the visit, so a person keeps
 * their skin when the Mannequin Crowd gives way to the rigged people, or the
 * player comes back to a Venue.
 */
export function skinRolls(random: () => number = Math.random): (index: number) => number {
  const rolls: number[] = [];
  return (index) => {
    for (let next = rolls.length; next <= index; next++) rolls.push(random());
    return rolls[index]!;
  };
}

/** This visit's skin rolls, shared by every crowd. */
export const visitSkinRoll = skinRolls();

/** The skin tone of the person at `index` in the layout, for this visit. */
export const crowdSkinTone = (index: number): string => skinTone(visitSkinRoll(index));
