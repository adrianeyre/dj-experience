/** Which way Crowd Energy is heading, for the HUD meter: pure, so it's unit-tested. */
export type Trend = 'rising' | 'falling' | 'steady';

/** Change over the last second that counts as rising or falling. */
const TREND_THRESHOLD = 0.25;

/** Whether Crowd Energy has gone up or down over about the last second of the Set. */
export function crowdEnergyTrend(history: readonly { seconds: number; energy: number }[], now: { seconds: number; energy: number }): Trend {
  const past = history.find((entry) => now.seconds - entry.seconds <= 1);
  if (!past) return 'steady';
  const change = now.energy - past.energy;
  return change > TREND_THRESHOLD ? 'rising' : change < -TREND_THRESHOLD ? 'falling' : 'steady';
}
