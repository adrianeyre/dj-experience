/**
 * The lighting output stage and its flash limiter (ADR-0016, PRD §7.4): the
 * one place every light source and full-screen effect passes through on its
 * way to the screen.
 *
 * A light show only ever *requests* a colour for a channel. The 3D fixtures
 * only ever *read* a channel's colour, and the only thing that writes what
 * they read is `commit`, which runs every channel through the limiter. There
 * is no other way to light a fixture, so no light show (and no Venue's data)
 * can get around it: the safety is in the API, not in each light show.
 *
 * In reduced-flash mode:
 *
 * - **No channel flashes more than 3 times a second** (WCAG 2.3.1). A flash is
 *   a pair of opposing brightness changes of at least `FLASH_THRESHOLD`. Each
 *   channel tracks its turning points; a turn that would come too soon after
 *   the last one is refused, and the channel holds its colour until it's
 *   allowed. Channels in a group (the strobes, blinders, crowd flash and
 *   screen glare) share one allowance, so lights flashing out of step can't
 *   add up to a faster flicker.
 * - **Large areas change brightness slowly**: a channel that can fill a large
 *   part of the screen (an LED wall, the blinders lighting the crowd, the
 *   screen glare) moves at most `LARGE_AREA_MAX_CHANGE_PER_SECOND`.
 *
 * Pure TypeScript over typed arrays, so it's cheap enough for hundreds of LED
 * pixels a frame and Vitest feeds it strobe patterns directly.
 */

/** WCAG 2.3.1: no more than three flashes in any one second. */
export const REDUCED_FLASH_MAX_PER_SECOND = 3;
/** Every flash is two opposing changes, so at most this many turns in any second. */
export const MAX_TURNS_PER_SECOND = REDUCED_FLASH_MAX_PER_SECOND * 2;
/** Turns are kept at least this far apart, so allowed flashes are spread out rather than bunched. */
export const MIN_TURN_GAP_SECONDS = 1 / MAX_TURNS_PER_SECOND;
/** A change in brightness this big (a tenth of full, as WCAG counts luminance) is half of a flash. Smaller ones aren't counted. */
export const FLASH_THRESHOLD = 0.1;
/** In reduced-flash mode, a large-area channel moves at most this much brightness a second: dark to full in a quarter of a second. */
export const LARGE_AREA_MAX_CHANGE_PER_SECOND = 4;
/** A frame longer than this counts as this long, so a stalled tab doesn't let a large area jump. */
const MAX_FRAME_SECONDS = 0.1;

/** How much of the screen a channel can fill. */
export type ChannelArea = 'small' | 'large';

export interface ChannelOptions {
  area: ChannelArea;
  /** Channels with the same group share one flash allowance. Without one, a channel has its own. */
  group?: string;
}

/** A block of channels for one fixture or set of fixtures. */
export interface LightChannels {
  readonly start: number;
  readonly count: number;
  readonly area: ChannelArea;
}

export interface LightSafety {
  /** Caps every channel at 3 flashes a second and slows large areas (ADR-0016). */
  reducedFlash: boolean;
  /** The strobe setting (PRD §7.4): false keeps the strobes dark. Blinders still hit on Drops. */
  strobes?: boolean;
}

/** Where a light show asks for colours: linear RGB, 0 to 1 each, colour times brightness. */
export interface LightRequests {
  request(channel: number, r: number, g: number, b: number): void;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** What the fixtures read: the limited colours, written only by `commit`. */
export interface LightReader {
  readonly size: number;
  /** Copies a channel's colour into `target` (a three.js `Color` works) and returns it. */
  colour<T extends Rgb>(channel: number, target: T): T;
  /** A channel's brightness: its brightest component, 0 to 1. */
  brightness(channel: number): number;
}

export interface LightingOutput {
  readonly requests: LightRequests;
  readonly reader: LightReader;
  /** Adds channels for a fixture. Only the lighting system calls it, when it builds the rig. */
  addChannels(count: number, options: ChannelOptions): LightChannels;
  /**
   * Runs every requested colour through the limiter into what the fixtures
   * read, then clears the requests. `power` (0 to 1) scales every request
   * first, so a power cut (#118) goes through the limiter like any other change.
   */
  commit(seconds: number, safety: LightSafety, power?: number): void;
}

/** A group's shared allowance of turns (half-flashes). */
class TurnAllowance {
  private readonly times: number[] = [];

  allows(seconds: number): boolean {
    const last = this.times.at(-1);
    if (last === undefined) return true;
    // Channels turning in the same frame share one turn: they flash together, as one.
    if (last === seconds) return true;
    if (seconds - last < MIN_TURN_GAP_SECONDS) return false;
    return this.recent(seconds) < MAX_TURNS_PER_SECOND;
  }

  record(seconds: number): void {
    if (this.times.at(-1) !== seconds) this.times.push(seconds);
    while (this.times.length > MAX_TURNS_PER_SECOND * 2) this.times.shift();
  }

  /** Turns in the second up to now. */
  private recent(seconds: number): number {
    let count = 0;
    for (const time of this.times) if (time > seconds - 1) count += 1;
    return count;
  }
}

const UP = 1;
const DOWN = -1;

/** A longer copy of a typed array. */
function copy<T extends Float32Array | Int8Array | Uint8Array>(from: T, make: (length: number) => T, length: number): T {
  const to = make(length);
  to.set(from);
  return to;
}

const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);

export function createLightingOutput(): LightingOutput {
  let size = 0;
  let requested = new Float32Array(0);
  let output = new Float32Array(0);
  /** Each channel's direction (rising or falling) and its last turning point's brightness. */
  let direction = new Int8Array(0);
  let extreme = new Float32Array(0);
  let large = new Uint8Array(0);
  const allowances: TurnAllowance[] = [];
  const groupOf: number[] = [];
  const groups = new Map<string, number>();
  let lastSeconds: number | null = null;

  const grow = (count: number) => {
    const next = size + count;
    requested = copy(requested, (n) => new Float32Array(n), next * 3);
    output = copy(output, (n) => new Float32Array(n), next * 3);
    direction = copy(direction, (n) => new Int8Array(n), next);
    extreme = copy(extreme, (n) => new Float32Array(n), next);
    large = copy(large, (n) => new Uint8Array(n), next);
    direction.fill(DOWN, size, next);
    size = next;
  };

  const requests: LightRequests = Object.freeze({
    request(channel: number, r: number, g: number, b: number) {
      if (!(channel >= 0 && channel < size)) return;
      requested[channel * 3] = clamp01(r);
      requested[channel * 3 + 1] = clamp01(g);
      requested[channel * 3 + 2] = clamp01(b);
    },
  });

  const reader: LightReader = Object.freeze({
    get size() {
      return size;
    },
    colour<T extends Rgb>(channel: number, target: T): T {
      const index = channel * 3;
      target.r = output[index] ?? 0;
      target.g = output[index + 1] ?? 0;
      target.b = output[index + 2] ?? 0;
      return target;
    },
    brightness(channel: number) {
      const index = channel * 3;
      return Math.max(output[index] ?? 0, output[index + 1] ?? 0, output[index + 2] ?? 0);
    },
  });

  return {
    requests,
    reader,
    addChannels(count, options) {
      const start = size;
      grow(count);
      let group: number;
      if (options.group === undefined) group = -1;
      else {
        const known = groups.get(options.group);
        if (known === undefined) {
          allowances.push(new TurnAllowance());
          group = allowances.length - 1;
          groups.set(options.group, group);
        } else group = known;
      }
      for (let channel = start; channel < size; channel += 1) {
        large[channel] = options.area === 'large' ? 1 : 0;
        if (group >= 0) groupOf[channel] = group;
        else {
          allowances.push(new TurnAllowance());
          groupOf[channel] = allowances.length - 1;
        }
      }
      return Object.freeze({ start, count, area: options.area });
    },
    commit(seconds, { reducedFlash }, power = 1) {
      const supply = clamp01(power);
      const frame = lastSeconds === null ? 0 : Math.min(MAX_FRAME_SECONDS, Math.max(0, seconds - lastSeconds));
      lastSeconds = seconds;
      const maxStep = LARGE_AREA_MAX_CHANGE_PER_SECOND * frame;
      for (let channel = 0; channel < size; channel += 1) {
        const index = channel * 3;
        let r = requested[index]! * supply;
        let g = requested[index + 1]! * supply;
        let b = requested[index + 2]! * supply;
        if (reducedFlash && large[channel]) {
          // Large areas: move towards the request no faster than the limit, in every component.
          const pr = output[index]!;
          const pg = output[index + 1]!;
          const pb = output[index + 2]!;
          const change = Math.max(Math.abs(r - pr), Math.abs(g - pg), Math.abs(b - pb));
          if (change > maxStep) {
            const t = change > 0 ? maxStep / change : 0;
            r = pr + (r - pr) * t;
            g = pg + (g - pg) * t;
            b = pb + (b - pb) * t;
          }
        }
        const brightness = Math.max(r, g, b);
        const rising = direction[channel] === UP;
        let turns = false;
        if (rising ? brightness >= extreme[channel]! : brightness <= extreme[channel]!) extreme[channel] = brightness;
        else if (Math.abs(brightness - extreme[channel]!) >= FLASH_THRESHOLD) turns = true;
        if (turns) {
          const allowance = allowances[groupOf[channel]!]!;
          if (reducedFlash && !allowance.allows(seconds)) continue; // Too soon to turn: hold the colour already showing.
          allowance.record(seconds);
          direction[channel] = rising ? DOWN : UP;
          extreme[channel] = brightness;
        }
        output[index] = r;
        output[index + 1] = g;
        output[index + 2] = b;
      }
      requested.fill(0);
    },
  };
}

/**
 * Counts flashes in a brightness signal the way the limiter does: pairs of
 * opposing changes of at least `FLASH_THRESHOLD`. Returns the most flashes in
 * any one second, for the tests and the browser test hook.
 */
export function maxFlashesPerSecond(samples: readonly { seconds: number; brightness: number }[]): number {
  const turns: number[] = [];
  let rising = false;
  let extreme = samples[0]?.brightness ?? 0;
  for (const { seconds, brightness } of samples) {
    if (rising ? brightness >= extreme : brightness <= extreme) extreme = brightness;
    else if (Math.abs(brightness - extreme) >= FLASH_THRESHOLD) {
      turns.push(seconds);
      rising = !rising;
      extreme = brightness;
    }
  }
  let most = 0;
  let from = 0;
  for (let to = 0; to < turns.length; to += 1) {
    while (turns[to]! - turns[from]! >= 1) from += 1;
    most = Math.max(most, to - from + 1);
  }
  // Two turns make one flash.
  return Math.floor(most / 2);
}
