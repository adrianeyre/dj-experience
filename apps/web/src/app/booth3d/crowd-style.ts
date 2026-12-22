/**
 * Dance Styles (#164, ADR-0054): the crowd drawn from its assets dances in
 * the style of what's playing. A Track with a known Genre on the Lead Deck
 * picks its style; anything else keeps the general club style. Pure, so it's
 * unit-tested, and `PeopleCrowd.tsx` only applies it.
 *
 * - **Styles slot into the Energy Groups.** A style has its own nodding,
 *   dancing and jumping loops (the asset manifest's `styles`), which people
 *   play in place of the general club loops in those groups; idle sway and
 *   every reaction are the same in every style.
 * - **People blend in over a few beats.** When the style changes, each
 *   person switches on a whole beat of their own within `STYLE_SPREAD_BEATS`
 *   of the change, and their clips then crossfade (`stepMix`), so the floor
 *   moves into the new style a few people at a time rather than all at once.
 */
import type { Genre } from '@dj-experience/game';
import type { CrowdPerson } from './crowd-pose.ts';

/** The Dance Styles: `club` is the general style every Genre without its own dances, and every Track with no Genre. */
export const DANCE_STYLES = ['club', 'skank', 'footwork', 'stomp', 'conga'] as const;
export type DanceStyle = (typeof DANCE_STYLES)[number];

/**
 * The style each Genre is danced in: the drum and bass skank, house
 * footwork, techno stomping and, for disco, the wedding conga. Hip-hop and
 * downtempo keep the general club style.
 */
export const GENRE_STYLES: Record<Genre, DanceStyle> = {
  'House': 'footwork',
  'Tech House': 'footwork',
  'UK Garage': 'footwork',
  'Techno': 'stomp',
  'Trance': 'stomp',
  'Drum & Bass': 'skank',
  'Breakbeat': 'skank',
  'Disco': 'conga',
  'Hip-Hop': 'club',
  'Downtempo': 'club',
};

export function isDanceStyle(value: unknown): value is DanceStyle {
  return typeof value === 'string' && (DANCE_STYLES as readonly string[]).includes(value);
}

/** The style the crowd dances to the Lead Deck's Genre in: the general club style with no Genre. */
export function danceStyle(genre: Genre | null | undefined): DanceStyle {
  return genre ? GENRE_STYLES[genre] : 'club';
}

/** The beats over which the crowd moves into a new style: each person switches on a whole beat of their own within them. */
export const STYLE_SPREAD_BEATS = 4;

/** The whole beat after a style change on which a person switches to it, 0 to `STYLE_SPREAD_BEATS - 1`: their own, so neighbours differ. */
export function switchBeat(person: Pick<CrowdPerson, 'phase'>): number {
  return Math.min(STYLE_SPREAD_BEATS - 1, Math.floor(person.phase * STYLE_SPREAD_BEATS));
}

/**
 * The style the crowd is moving into and the one it's leaving, on the Dance
 * Clock's beats. `set` takes the Lead Deck's style each frame; a change
 * starts on the next whole beat, so each person's switch lands on a beat.
 */
export class StyleShift {
  /** The style the crowd is moving into. */
  style: DanceStyle;
  /** The style it's leaving, until everyone has switched. */
  private from: DanceStyle;
  /** The whole beat of the Dance Clock the change started on. */
  private at = -Infinity;

  constructor(style: DanceStyle = 'club') {
    this.style = style;
    this.from = style;
  }

  /**
   * The Lead Deck's style at `beats` of the Dance Clock. A change mid-shift
   * shifts again from the style the crowd was moving into; anyone not yet
   * switched crossfades from where they are, so nobody snaps.
   */
  set(style: DanceStyle, beats: number): void {
    if (style === this.style) return;
    this.from = this.style;
    this.style = style;
    this.at = Math.ceil(beats);
  }

  /** True once everyone has switched to the current style. */
  settled(beats: number): boolean {
    return beats >= this.at + STYLE_SPREAD_BEATS;
  }

  /** The style a person dances at `beats`: the old one until their own beat after the change, then the new one. */
  styleOf(person: Pick<CrowdPerson, 'phase'>, beats: number): DanceStyle {
    return beats >= this.at + switchBeat(person) ? this.style : this.from;
  }
}
