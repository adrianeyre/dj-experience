/**
 * The Stream's chat (PRD §7.1, pirate radio or a bedroom stream): with nobody
 * in the room, the audience is a live chat. Viewers come and go with Crowd
 * Energy, and the chat reacts to the same game events the crowd does: it
 * cheers a clean Transition, winces at a Trainwreck, loses it on a Drop and
 * asks for Requests. Plain data first, so it's unit-tested; `StreamChat`
 * draws it.
 */
import { createRng, type GameEvent } from '@dj-experience/game';
import { requestShout } from './request.ts';

export interface ChatLine {
  /** Unique within a Set, for React keys. */
  id: number;
  name: string;
  text: string;
  kind: 'chat' | 'request' | 'cheer' | 'boo' | 'roar' | 'met' | 'missed';
}

/** Invented handles: nobody real. */
export const CHAT_NAMES = [
  'basslinebex',
  'nightbus_nico',
  'vinylvic',
  'subfreq_sam',
  'kettle_on',
  'mo_from_floor3',
  'lofi_lou',
  'twotone_tash',
  'deckhand_dev',
  'echo_ellie',
  'warehouse_will',
  'cratedigger_cj',
] as const;

const LINES: Record<Exclude<ChatLine['kind'], 'request'>, readonly string[]> = {
  chat: ['evening all', 'tuning in from the night bus', 'sound is lovely tonight', 'what are we listening to?', 'this is my study playlist now', 'hello from the kitchen'],
  cheer: ['smooth mix!', 'didn’t even hear that come in', 'clean blend', 'that transition though', 'buttery'],
  boo: ['ouch, trainwreck', 'the beats are fighting', 'oof', 'my ears…'],
  roar: ['THAT DROP', 'neighbours are going to complain', 'volume up!!', 'goosebumps'],
  met: ['yesss, that’s the one', 'thank you!!', 'request delivered'],
  missed: ['still waiting on that one…', 'guess not then'],
};

/** Viewers watching at a Crowd Energy: a handful on a quiet night, a few hundred when it's going off. */
export function viewerCount(crowdEnergy: number): number {
  const energy = Math.min(100, Math.max(0, crowdEnergy));
  return Math.round(8 + (energy / 100) ** 2 * 340);
}

/** The chat's response to a game event, or null when the chat doesn't react to it. `seed` picks the viewer and their words. */
export function chatLineFor(event: GameEvent, seed: number, id: number): ChatLine | null {
  const random = createRng(Math.floor(Math.abs(seed) * 1_000_000) + id);
  const name = CHAT_NAMES[Math.floor(random() * CHAT_NAMES.length)]!;
  const say = (kind: Exclude<ChatLine['kind'], 'request'>): ChatLine => ({ id, name, kind, text: LINES[kind][Math.floor(random() * LINES[kind].length)]! });
  switch (event.type) {
    case 'RequestMade':
      return { id, name, kind: 'request', text: requestShout(event.genre, event.seed) };
    case 'RequestMet':
      return say('met');
    case 'RequestMissed':
      return say('missed');
    case 'CrowdCheered':
      return say('cheer');
    case 'CrowdBooed':
      return say('boo');
    case 'CrowdRoared':
      return say('roar');
    default:
      return null;
  }
}

/** Idle chat between events, so the stream feels live. */
export function idleChatLine(seed: number, id: number): ChatLine {
  const random = createRng(Math.floor(Math.abs(seed) * 1_000_000) + id);
  const name = CHAT_NAMES[Math.floor(random() * CHAT_NAMES.length)]!;
  return { id, name, kind: 'chat', text: LINES.chat[Math.floor(random() * LINES.chat.length)]! };
}

/** Lines kept on screen. */
export const CHAT_LINES_SHOWN = 6;

/** Adds a line to the chat, keeping only the newest few. */
export function pushChatLine(lines: readonly ChatLine[], line: ChatLine): ChatLine[] {
  return [...lines, line].slice(-CHAT_LINES_SHOWN);
}
