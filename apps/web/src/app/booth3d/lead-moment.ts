/**
 * The Lead Deck's gated Music Moment, read once a frame for whichever crowd
 * is drawn and for the debug panel (ADR-0060). It reads the game's Lead Deck
 * and the engine's Deck and Mixer, and never writes to either: Music Moments
 * are visual only.
 */
import type { MusicMomentKind } from '@dj-experience/audio-engine';
import { leadDeck } from '@dj-experience/game';
import { engine } from '../engine.ts';
import { game } from '../game.ts';
import { bassCut, MomentGate, NO_MOMENT, type GatedMoment } from './crowd-moments.ts';

const gate = new MomentGate();

/** The crowd's Music Moment this frame. */
export const leadMoment: { current: GatedMoment } = { current: NO_MOMENT };

/** Asked again within this many seconds, the gate isn't stepped again: once a frame however many crowds and panels ask. */
const STEP_SECONDS = 0.004;
let lastUpdate = -Infinity;

/** Steps the gate, once a frame however many ask (the crowd drawn, the debug panel), and returns the moment. */
export function updateLeadMoment(): GatedMoment {
  const now = performance.now() / 1000;
  if (now - lastUpdate < STEP_SECONDS) return leadMoment.current;
  lastUpdate = now;
  const snapshot = engine.getSnapshot();
  // The game's Lead Deck once a Set has started, and the Mixer's before.
  const set = game.getSnapshot();
  const lead = set ? set.leadDeck : leadDeck(snapshot.mixer);
  const deck = lead ? snapshot.decks[lead] : null;
  const playing = deck?.playing && deck.beatGrid ? deck : null;
  leadMoment.current = gate.update({
    deck: lead,
    grid: playing?.beatGrid ?? null,
    positionSeconds: playing?.positionSeconds ?? 0,
    moments: playing?.moments ?? [],
    bassCut: lead ? bassCut(snapshot.mixer, lead) : false,
    now,
  });
  return leadMoment.current;
}

/** Starts a moment on the Lead Deck's next downbeat, or stops a forced one: the debug panel's way to see each reaction. */
export function forceMoment(kind: MusicMomentKind | null): void {
  gate.force(kind);
}

/** How long the crowd's visual cheer lasts after the game says it cheered or roared. */
export const CHEER_SECONDS = 1.6;

let cheeredAt = -Infinity;
let cheerSubscribed = false;

/**
 * 0 to 1: the crowd cheering (hands up) as the game cheers or roars, a game
 * reaction that comes before any Music Moment. Starts listening on first use.
 */
export function cheerLevel(): number {
  if (!cheerSubscribed) {
    cheerSubscribed = true;
    game.onEvent((event) => {
      if (event.type === 'CrowdCheered' || event.type === 'CrowdRoared') cheeredAt = performance.now() / 1000;
    });
  }
  const since = performance.now() / 1000 - cheeredAt;
  if (since < 0 || since > CHEER_SECONDS) return 0;
  // Up fast, held, then down over the last half second.
  return Math.min(1, since / 0.2, (CHEER_SECONDS - since) / 0.5);
}
