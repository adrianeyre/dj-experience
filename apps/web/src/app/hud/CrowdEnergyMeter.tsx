import { CROWD_ENERGY_MAX, CROWD_ENERGY_MIN, DEFAULT_GAME_PARAMS, type CrowdMood, type GameSnapshot } from '@dj-experience/game';
import { useEffect, useRef, useState } from 'react';
import { useGameSnapshot } from '../game.ts';
import { crowdEnergyTrend, type Trend } from './trend.ts';

const MOOD_LABELS: Record<CrowdMood, string> = { idle: 'Idle', nodding: 'Nodding along', jumping: 'Jumping, hands up' };
const MOOD_BARS: Record<CrowdMood, number> = { idle: 1, nodding: 2, jumping: 3 };
const { noddingAt, jumpingAt } = DEFAULT_GAME_PARAMS.crowd;

/** How quickly the shown number catches up with Crowd Energy: the time constant in seconds. */
const EASE_SECONDS = 0.25;
/** Eases a value towards `target` every animation frame, for a number that rolls rather than jumps. */
function useEased(target: number): number {
  const [shown, setShown] = useState(target);
  const latest = useRef(target);
  useEffect(() => {
    latest.current = target;
  }, [target]);
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setShown((value) => {
        const next = value + (latest.current - value) * (1 - Math.exp(-dt / EASE_SECONDS));
        return Math.abs(latest.current - next) < 0.05 ? latest.current : next;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return shown;
}

function useTrend(snapshot: GameSnapshot): Trend {
  const history = useRef<{ seconds: number; energy: number }[]>([]);
  const [trend, setTrend] = useState<Trend>('steady');
  useEffect(() => {
    const now = { seconds: snapshot.seconds, energy: snapshot.crowdEnergy };
    history.current = history.current.filter((entry) => now.seconds - entry.seconds <= 1.5 && entry.seconds <= now.seconds);
    setTrend(crowdEnergyTrend(history.current, now));
    history.current.push(now);
  }, [snapshot.seconds, snapshot.crowdEnergy]);
  return trend;
}

/** One, two or three rising bars: the crowd's mood as a shape, not only a colour. */
function MoodIcon({ mood }: { mood: CrowdMood }) {
  const lit = MOOD_BARS[mood];
  return (
    <svg className="crowd-meter-mood-icon" viewBox="0 0 18 14" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <rect key={index} x={index * 6.5} y={10 - index * 4} width="4.5" height={4 + index * 4} rx="1" className={index < lit ? 'on' : 'off'} />
      ))}
    </svg>
  );
}

const TREND_TEXT: Record<Trend, string> = { rising: '▲ Rising', falling: '▼ Falling', steady: '● Steady' };

function Alerts({ snapshot }: { snapshot: GameSnapshot }) {
  const alerts: { key: string; text: string }[] = [];
  if (snapshot.crowd.booing) alerts.push({ key: 'boo', text: '✖ Booing' });
  else if (snapshot.clash.active) alerts.push({ key: 'clash', text: '! Clash' });
  if (snapshot.deadAir.active) alerts.push({ key: 'dead-air', text: '■ Dead Air' });
  return (
    <p className="crowd-meter-alerts" role="status">
      {alerts.map((alert) => (
        <span key={alert.key} className={`crowd-meter-alert crowd-meter-alert-${alert.key}`}>
          {alert.text}
        </span>
      ))}
    </p>
  );
}

/**
 * The Crowd Energy meter (PRD §6.1, §10): a 0–100 bar that moves smoothly,
 * with the number, the mood in words and as a shape, and which way it's
 * heading, so it never relies on colour alone.
 */
export function CrowdEnergyMeter() {
  const snapshot = useGameSnapshot();
  if (!snapshot) return null;
  return <Meter snapshot={snapshot} />;
}

function Meter({ snapshot }: { snapshot: GameSnapshot }) {
  const value = snapshot.crowdEnergy;
  const shown = useEased(value);
  const trend = useTrend(snapshot);
  const mood = snapshot.crowd.mood;
  const fraction = (shown - CROWD_ENERGY_MIN) / (CROWD_ENERGY_MAX - CROWD_ENERGY_MIN);
  return (
    <div className="crowd-meter" data-mood={mood} data-trend={trend}>
      <div className="crowd-meter-heading">
        <span id="crowd-meter-label" className="crowd-meter-label">
          Crowd Energy
        </span>
        <span className="crowd-meter-value" aria-hidden="true">
          {Math.round(shown)}
        </span>
      </div>
      <div
        className="crowd-meter-track"
        role="meter"
        aria-labelledby="crowd-meter-label"
        aria-valuemin={CROWD_ENERGY_MIN}
        aria-valuemax={CROWD_ENERGY_MAX}
        aria-valuenow={Math.round(value)}
        aria-valuetext={`${Math.round(value)} of ${CROWD_ENERGY_MAX}, ${MOOD_LABELS[mood].toLowerCase()}, ${trend}`}
      >
        <div className="crowd-meter-fill" style={{ transform: `scaleX(${fraction})` }} />
        {[noddingAt, jumpingAt].map((at) => (
          <span key={at} className="crowd-meter-notch" style={{ left: `${at}%` }} />
        ))}
      </div>
      <div className="crowd-meter-footer">
        <span className="crowd-meter-mood">
          <MoodIcon mood={mood} />
          {MOOD_LABELS[mood]}
        </span>
        <span className="crowd-meter-trend">{TREND_TEXT[trend]}</span>
      </div>
      <Alerts snapshot={snapshot} />
    </div>
  );
}
