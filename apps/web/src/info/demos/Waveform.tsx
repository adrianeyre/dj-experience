import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { clock, useReducedMotion } from './kit.ts';

/** Pixels per beat in a lane: about two seconds of a Track across the lane, as the Deck screens zoom. */
export const BEAT_PX = 36;
/** The strip repeats every this many beats, so it can scroll for ever from one drawing. */
const STRIP_BEATS = 32;
/** Waveform columns per beat. */
const STEPS = 6;

/** A small seeded random, so a lane draws the same waveform every time. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

interface Column {
  low: number;
  mid: number;
  high: number;
}

/**
 * A dance Track's shape: a kick on every beat with the mids rising and falling
 * by the bar, and a breakdown every eight bars where the kick drops out and
 * the mids carry it. The highs are thin, on top, as the Deck screens draw them.
 */
function columns(seed: number): Column[] {
  const random = seeded(seed);
  const out: Column[] = [];
  for (let beat = 0; beat < STRIP_BEATS; beat++) {
    const bar = Math.floor(beat / 4);
    const breakdown = (bar + seed) % 8 >= 6;
    const swell = 0.45 + 0.3 * Math.sin(((bar + seed) / 8) * Math.PI * 2);
    for (let step = 0; step < STEPS; step++) {
      const kick = breakdown ? 0 : Math.max(0, 1 - step / 2.4);
      out.push({
        low: breakdown ? 0.18 + 0.08 * random() : 0.3 + 0.62 * kick + 0.06 * random(),
        mid: (breakdown ? 0.5 : 0.22) + (0.2 + 0.25 * random()) * swell,
        high: (step % 3 === 2 ? 0.22 : 0.08) + 0.1 * random(),
      });
    }
  }
  return out;
}

/** One band's outline, mirrored about the lane's centre line, as a single path. */
function bandPath(cols: Column[], band: keyof Column, height: number): string {
  const width = BEAT_PX / STEPS;
  const half = height / 2;
  let top = '';
  let bottom = '';
  cols.forEach((col, i) => {
    const x = i * width;
    const y = col[band] * half * 0.92;
    top += `${i === 0 ? 'M' : 'L'}${x} ${half - y}L${x + width} ${half - y}`;
    bottom = `L${x + width} ${half + y}L${x} ${half + y}${bottom}`;
  });
  return `${top}${bottom}Z`;
}

export interface LaneProps {
  /** Seeds the waveform, so each Track has its own. */
  seed: number;
  height: number;
  /** Beats per second this Deck plays at now. */
  rate: number;
  /** Where in the beat the Deck is against the other one, 0 when the two are in time. */
  phase: number;
  /** How loud this Deck is in the mix, 0 to 1: a quiet Deck's waveform is dimmer. */
  level: number;
  /** The beat the lane rests on under reduced motion and in stills. */
  rest: number;
}

/**
 * A Deck's scrolling waveform with its Beat Grid, as on the Deck screens: the
 * three frequency bands in the game's colours, a line on every beat and a
 * brighter one on each bar. It scrolls on the stage clock while it's on
 * screen, and holds still under reduced motion.
 */
export function Lane({ seed, height, rate, phase, level, rest }: LaneProps) {
  const reduced = useReducedMotion();
  const strip = useRef<SVGGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const live = useRef({ rate, phase });
  useLayoutEffect(() => {
    live.current = { rate, phase };
  }, [rate, phase]);
  const paths = useMemo(() => {
    const cols = columns(seed);
    return { low: bandPath(cols, 'low', height), mid: bandPath(cols, 'mid', height), high: bandPath(cols, 'high', height) };
  }, [seed, height]);

  useEffect(() => {
    const node = strip.current;
    const host = box.current;
    if (!node || !host) return;
    const place = (beats: number, shown: number) => {
      const offset = ((beats + shown) % STRIP_BEATS) * BEAT_PX;
      node.setAttribute('transform', `translate(${-offset} 0)`);
    };
    if (reduced) {
      place(rest, 0);
      return;
    }
    let beats = rest;
    let shownPhase = live.current.phase;
    let last = clock.now();
    let frame = 0;
    let running = false;
    const tick = () => {
      const now = clock.now();
      const seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      beats += seconds * live.current.rate;
      // The phase eases rather than jumps: the grid slides into line
      shownPhase += (live.current.phase - shownPhase) * (1 - Math.exp(-seconds / 0.22));
      place(beats, shownPhase);
      frame = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !running) {
        running = true;
        last = clock.now();
        frame = requestAnimationFrame(tick);
      } else if (!entry?.isIntersecting && running) {
        running = false;
        cancelAnimationFrame(frame);
      }
    });
    place(beats, shownPhase);
    observer.observe(host);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [reduced, rest]);

  const lines = [];
  for (let beat = -STRIP_BEATS; beat < STRIP_BEATS * 2; beat++) {
    lines.push(<line key={beat} x1={beat * BEAT_PX} x2={beat * BEAT_PX} y1={0} y2={height} className={(beat + STRIP_BEATS) % 4 === 0 ? 'dj-lane__bar' : 'dj-lane__beat'} />);
  }
  return (
    <div ref={box} className="dj-lane" data-crop="" style={{ height, opacity: 0.45 + 0.55 * level }}>
      <svg width="100%" height={height} aria-hidden="true">
        {/* The playhead sits at the lane's centre, so the strip starts there */}
        <svg x="50%" overflow="visible">
          <g ref={strip} data-snap="">
            {[-1, 0, 1].map((copy) => (
              <g key={copy} transform={`translate(${copy * STRIP_BEATS * BEAT_PX} 0)`}>
                <path d={paths.low} className="dj-lane__low" />
                <path d={paths.mid} className="dj-lane__mid" />
                <path d={paths.high} className="dj-lane__high" />
              </g>
            ))}
            {lines}
          </g>
        </svg>
      </svg>
    </div>
  );
}
