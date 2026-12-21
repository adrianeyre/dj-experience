/** Set Summaries for the progression tests. */
import { summariseSet, xpForScore, type SetSummary } from '../src/index.ts';
import { Scenario } from './scenario.ts';

/** A Set Summary with the numbers a test cares about; XP follows the Score and Mode unless given. */
export function setSummary(overrides: Partial<SetSummary> = {}): SetSummary {
  const base = summariseSet(new Scenario().simulation.getSnapshot(), [], { difficulty: 'forgiving' });
  const summary = { ...base, ...overrides };
  return { ...summary, xpEarned: overrides.xpEarned ?? (summary.mode === 'freePlay' ? 0 : xpForScore(summary.score)) };
}
