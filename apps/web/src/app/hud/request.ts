/**
 * What the HUD shows about Requests and Venue Genre fit (PRD §6.5, §6.6),
 * worked out as plain data first so it's unit-tested; `RequestDisplay` draws it.
 */
import type { GameEvent, GameSnapshot, Genre } from '@dj-experience/game';
import { DEFAULT_VENUE_REQUESTS, type Audience, type VenueRequests } from '../venue/config.ts';

export interface RequestModel {
  genre: Genre;
  /** Whole seconds left in the window, rounded up, so it never shows 0 while still open. */
  secondsLeft: number;
  /** How much of the window is left, from 1 down to 0. */
  fractionLeft: number;
  /** Under a fifth of the window left. */
  urgent: boolean;
}

export function requestModel(snapshot: Pick<GameSnapshot, 'request'>): RequestModel | null {
  const { request } = snapshot;
  if (!request) return null;
  const left = Math.max(0, request.windowSeconds - request.seconds);
  const fractionLeft = request.windowSeconds > 0 ? left / request.windowSeconds : 0;
  return { genre: request.genre, secondsLeft: Math.ceil(left - 1e-9), fractionLeft, urgent: fractionLeft < 0.2 };
}

/** Seconds as m:ss, for a Request's time left. */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds - 1e-9));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The shouts a crowd member might make for a Genre, picked by the Request's seed. */
const SHOUTS = ['Play some {genre}!', 'Got any {genre}?', 'Give us some {genre}!', '{genre}, please!'] as const;

const pick = <T,>(list: readonly T[], seed: number): T => list[Math.min(list.length - 1, Math.floor(Math.abs(seed) * list.length))]!;

/** The words of a crowd member's shout for a Request, the same for the same seed: the Venue's own shouts, if it has them. */
export function requestShout(genre: Genre, seed: number, requests: VenueRequests = DEFAULT_VENUE_REQUESTS): string {
  return pick(requests.shouts ?? SHOUTS, seed).replace('{genre}', genre);
}

/**
 * Who's asking, for the HUD: the guest who walked up to shout a Request
 * (the Venue's `who`), the Stream's chat, or nobody named.
 */
export function requestCaller(seed: number, requests: VenueRequests = DEFAULT_VENUE_REQUESTS, audience: Audience = 'room'): string | null {
  if (audience === 'stream') return 'In the chat';
  if (!requests.shouted) return null;
  // A different pick from the shout's, so the same guest doesn't always say the same thing.
  const who = requests.who ? pick(requests.who, (Math.abs(seed) * 7.31) % 1) : 'A guest';
  return `${who[0]!.toUpperCase()}${who.slice(1)} shouts`;
}

/** What the HUD says, briefly, when a Request closes; null for events that aren't about a Request closing. */
export function requestOutcome(event: GameEvent): { kind: 'met' | 'missed' | 'withdrawn'; text: string } | null {
  if (event.type === 'RequestMet') return { kind: 'met', text: `Request met: ${event.genre}. The crowd loves it!` };
  if (event.type === 'RequestMissed') return { kind: 'missed', text: `Request missed: nobody played ${event.genre}.` };
  if (event.type === 'RequestWithdrawn') return { kind: 'withdrawn', text: `Request dropped: no Track in this Set is ${event.genre} any more.` };
  return null;
}

/** The Venue Genre fit line, or null when the Venue favours no Genres. */
export function genreFitLine(snapshot: Pick<GameSnapshot, 'genreFit'>, venueName: string | null): { favoured: boolean; text: string } | null {
  const { favouredGenres, leadGenre, favoured } = snapshot.genreFit;
  if (favouredGenres.length === 0) return null;
  const where = venueName ? `${venueName[0]!.toUpperCase()}${venueName.slice(1)}` : 'This Venue';
  if (favoured && leadGenre) return { favoured: true, text: `${where} loves ${leadGenre}` };
  return { favoured: false, text: `${where} loves ${listGenres(favouredGenres)}` };
}

function listGenres(genres: readonly Genre[]): string {
  if (genres.length <= 1) return genres.join('');
  return `${genres.slice(0, -1).join(', ')} and ${genres.at(-1)}`;
}
