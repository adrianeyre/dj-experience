/**
 * Which Drops land (ADR-0027): every Deck reports crossing a Drop marker, but
 * the game counts it only when that Deck is the Lead Deck, the one with the
 * highest Audible Gain on the master (ADR-0013, ADR-0030).
 */
import { DECK_IDS, type DeckId, type EngineEvent, type MixerChannelSnapshot } from '@dj-experience/audio-engine';

/** The Mixer as these rules read it: each Channel's Audible Gain. */
export interface AudibleGains {
  channels: Record<DeckId, Pick<MixerChannelSnapshot, 'audibleGain'>>;
}

/** Gains closer than this are level: the crossfader's cos/sin curve can leave an ulp between two Decks at the centre. */
const LEVEL_TOLERANCE = 1e-9;

/** Whether each Deck is playing a Track: a stopped Deck makes no sound, whatever its Channel's gain. */
export type PlayingDecks = Record<DeckId, { track: unknown; playing: boolean }>;

/**
 * The Deck loudest on the master, or null when neither is audible or they're
 * level. Given the Decks, one with no Track or not playing counts as silent,
 * so a single Track playing with the crossfader in the middle leads (the
 * game passes them; the Mixer's gains alone would make the two Channels level).
 */
export function leadDeck(mixer: AudibleGains, decks?: PlayingDecks): DeckId | null {
  const gain = (deck: DeckId) => (decks && !(decks[deck].playing && decks[deck].track) ? 0 : mixer.channels[deck].audibleGain);
  const [first, second] = DECK_IDS.map((deck) => ({ deck, gain: gain(deck) })).toSorted((a, b) => b.gain - a.gain);
  if (!first || !(first.gain > 0) || Math.abs(first.gain - (second?.gain ?? 0)) <= LEVEL_TOLERANCE) return null;
  return first.deck;
}

/** True when a `DropCrossed` event is a landed Drop: its Deck leads the master at that moment. */
export function isLandedDrop(event: EngineEvent, snapshot: { mixer: AudibleGains; decks?: PlayingDecks }): event is Extract<EngineEvent, { type: 'DropCrossed' }> {
  return event.type === 'DropCrossed' && leadDeck(snapshot.mixer, snapshot.decks) === event.deck;
}
