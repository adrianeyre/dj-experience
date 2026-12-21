import { Bar, Count, Meter, Roll, Stage, Window, type Act, type Layout } from './kit.ts';
import type { ReactNode } from 'react';
import { Lane } from './Waveform.tsx';
import './look.css';
import './hero-mix.css';

// The page's hero: the one thing the game is about, a mix. Deck 1 is on air
// at 124 BPM; Deck 2's Track runs at 126 and its Beat Grid is out of line.
// Beats: the cursor takes Deck 2's tempo fader up a little and the BPM rolls
// to 124.0 as its grid slides into line under Deck 1's; then the crossfader
// moves to the middle, Deck 2's waveform brightens as it joins the mix, and
// Crowd Energy rolls up to Jumping, hands up. It plays once as it comes into
// view and holds that result; the page's Replay button plays it again.
//
// Real words: the two Tracks, their BPMs, the tempo, and Crowd Energy with
// its mood and trend. Everything else on the Decks is placeholder.

type Mood = 'nodding' | 'jumping';
type S = { tempo: number; pitch: number; bpm: number; matched: boolean; xf: number; energy: number; mood: Mood; rising: boolean };

/** Deck 2's Track is 126 BPM; −1.6 % on its tempo fader plays it at 124.0, Deck 1's tempo. */
const NATIVE_BPM = 126;
const PITCH = -1.6;
/** The tempo fader's range, ±6 %, as most CDJs ship. */
const RANGE = 6;
/** How far out of line Deck 2's grid starts, in beats. */
const OFF_BEAT = 0.38;

const initial: S = { tempo: 0, pitch: 0, bpm: NATIVE_BPM, matched: false, xf: 0, energy: 58, mood: 'nodding', rising: false };

interface Geo {
  lane: number;
  fader: number;
  crossfader: number;
}
const GEO: Record<Layout, Geo> = {
  wide: { lane: 72, fader: 196, crossfader: 260 },
  compact: { lane: 54, fader: 158, crossfader: 236 },
};

const MOOD: Record<Mood, string> = { nodding: 'Nodding along', jumping: 'Jumping, hands up' };

async function script(a: Act<S>) {
  const geo = GEO[a.layout];
  await a.wait(900);

  // 1. Up on Deck 2's tempo fader: the handle follows the hand
  a.mark('tempo');
  const handle = a.rect('tempo-handle');
  const centre = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  await a.move(centre);
  const travel = (PITCH / RANGE) * (geo.fader / 2);
  await a.drag({ x: centre.x, y: centre.y + travel }, (at) => a.put({ tempo: Math.max(travel, Math.min(0, at.y - centre.y)) }), { duration: 900 });

  // 2. The BPM rolls to Deck 1's, and the grid slides into line
  a.mark('matched');
  await a.set({ tempo: travel, pitch: PITCH, bpm: NATIVE_BPM * (1 + PITCH / 100), matched: true });
  await a.wait(1500);

  // 3. The crossfader to the middle: Deck 2 joins the mix
  a.mark('mix');
  const knob = a.rect('xf-handle');
  const track = a.rect('xf-track');
  const from = { x: knob.x + knob.width / 2, y: knob.y + knob.height / 2 };
  await a.move(from);
  await a.drag({ x: track.x + track.width / 2, y: from.y }, (at) => a.put({ xf: Math.max(0, Math.min(0.5, (at.x - track.x) / track.width)) }), { duration: 1300 });
  await a.set({ xf: 0.5 });

  // 4. The crowd answers a clean blend
  a.mark('crowd');
  await a.wait(250);
  await a.set({ energy: 92, mood: 'jumping', rising: true });
  await a.move({ at: 'rest' });
}

export default function HeroMix() {
  return (
    <Stage<S>
      width={1120}
      height={540}
      compact={{ below: 720, width: 358, height: 500 }}
      theme="dark"
      play="once"
      initial={initial}
      poster={{ tempo: (PITCH / RANGE) * (GEO.wide.fader / 2), pitch: PITCH, bpm: 124, matched: true, xf: 0.5, energy: 92, mood: 'jumping', rising: true }}
      script={script}
      cursor={{ at: { at: 'rest' } }}
      className="dj hm"
    >
      {(s, _rect, layout) => {
        const geo = GEO[layout];
        const crowd = <Crowd s={s} />;
        return (
          <>
            <Window url="dj-experience.adrianeyre.co.uk/app/" urlShape="pill" className="hm-win" body={{ className: 'hm-body' }}>
              <div className="hm-decks">
                <div className="hm-lanes">
                  <Deck n={1} title="Last Train Home" bpm={124} lane={<Lane seed={3} height={geo.lane} rate={124 / 60} phase={0} level={1} rest={14} />} />
                  <Deck
                    n={2}
                    title="Warehouse Steps"
                    bpm={s.bpm}
                    lane={<Lane seed={6} height={geo.lane} rate={s.bpm / 60} phase={s.matched ? 0 : OFF_BEAT} level={Math.min(1, s.xf * 2)} rest={14} />}
                  />
                  <span className="hm-playhead" aria-hidden="true" />
                </div>
                <div className="hm-tempo">
                  <span className="hm-label">Tempo</span>
                  <span className="hm-fader" style={{ height: geo.fader }}>
                    <span className="hm-fader__notch" />
                    <span className="hm-fader__handle" data-target="tempo-handle" style={{ transform: `translateY(${s.tempo}px)` }} />
                  </span>
                  <span className="hm-pitch">
                    <Roll>{`${s.pitch < 0 ? '−' : ''}${Math.abs(s.pitch).toFixed(1)}%`}</Roll>
                  </span>
                </div>
              </div>
              <div className="hm-mixer">
                {layout === 'wide' && <Knobs />}
                <div className="hm-xf">
                  <span className="hm-xf__end">1</span>
                  <span className="hm-xf__track" data-target="xf-track" style={{ width: geo.crossfader }}>
                    <span className="hm-xf__handle" data-target="xf-handle" style={{ left: `${s.xf * 100}%` }} />
                  </span>
                  <span className="hm-xf__end">2</span>
                </div>
                {layout === 'wide' && <Knobs />}
              </div>
              {layout === 'wide' && (
                <div className="hm-pads" aria-hidden="true">
                  <Pads />
                  <span />
                  <Pads />
                </div>
              )}
            </Window>
            {crowd}
            <span className="hm-rest" data-target="rest" aria-hidden="true" />
          </>
        );
      }}
    </Stage>
  );
}

function Deck({ n, title, bpm, lane }: { n: number; title: string; bpm: number; lane: ReactNode }) {
  return (
    <div className="hm-deck">
      <div className="hm-deck__head">
        <span className="hm-deck__n">{n}</span>
        <span className="hm-deck__title">{title}</span>
        <Bar w={42} h={6} tone={2} className="hm-deck__filler" />
        <span className="hm-deck__bpm">
          <Count value={bpm} duration={600} format={(v) => v.toFixed(1)} />
          <span className="hm-deck__unit">BPM</span>
        </span>
      </div>
      {lane}
    </div>
  );
}

/** A Channel's EQ knobs, as placeholder: the mixer's context, not its story. */
function Knobs() {
  return (
    <div className="hm-knobs" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="hm-knob" style={{ rotate: `${[-40, 20, -10, 35][i]}deg` }} />
      ))}
    </div>
  );
}

/** A Deck's eight performance pads, as on the gear: placeholder, below the story. */
function Pads() {
  return (
    <div className="hm-padgroup">
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <span key={i} className="hm-pad" />
      ))}
    </div>
  );
}

/** The Crowd Energy meter, as the HUD draws it: the number, the mood in words and bars, and the trend. */
function Crowd({ s }: { s: S }) {
  const lit = s.mood === 'jumping' ? 3 : 2;
  return (
    <div className="hm-crowd">
      <div className="hm-crowd__head">
        <span className="hm-crowd__label">Crowd Energy</span>
        <span className="hm-crowd__trend" data-rising={s.rising || undefined}>
          <Roll>{s.rising ? '▲ Rising' : '● Steady'}</Roll>
        </span>
      </div>
      <span className="hm-crowd__value">
        <Count value={s.energy} duration={900} />
      </span>
      <span className="hm-crowd__mood">
        <svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <rect key={i} x={i * 6.5} y={10 - i * 4} width="4.5" height={4 + i * 4} rx="1" className={i < lit ? 'on' : 'off'} />
          ))}
        </svg>
        <Roll>{MOOD[s.mood]}</Roll>
      </span>
      <Meter value={s.energy / 100} className="hm-crowd__meter" />
    </div>
  );
}
