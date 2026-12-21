/**
 * What the Booth builder lets the player pick (#79, #81, PRD §3.1, §8.1):
 * gear and Venues unlocked, locked with how to unlock them, or coming soon,
 * everything built unlocked in Free Play; and the Career's Venue ladder.
 */
import { describe, expect, it } from 'vitest';
import { availability, EMPTY_PROGRESS, UNLOCKS, VENUE_LADDER, type Progress } from '../src/index.ts';

const withXp = (xp: number): Progress => ({ ...EMPTY_PROGRESS, xp });

describe('The Venue ladder', () => {
  it('runs from a house party to the festival headline slot, every rung a Venue that unlocks with XP', () => {
    expect(VENUE_LADDER[0]).toMatchObject({ id: 'house-party', name: 'House party' });
    expect(VENUE_LADDER.at(-1)).toMatchObject({ id: 'festival', name: 'Festival headline' });
    for (const rung of VENUE_LADDER) expect(UNLOCKS.find((unlock) => unlock.id === rung.id)?.kind).toBe('venue');
  });

  it('shows a Venue that isn’t built as coming soon, with what will unlock it, even in Free Play', () => {
    expect(availability('festival', { mode: 'career', progress: EMPTY_PROGRESS, built: false })).toEqual({
      status: 'coming-soon',
      xp: 12_000,
      how: 'Coming soon: reach 12,000 XP to unlock',
    });
    expect(availability('festival', { mode: 'freePlay', progress: EMPTY_PROGRESS, built: false }).status).toBe('coming-soon');
  });

  it('opens the house party, where the Career starts, and the Club from the start', () => {
    expect(availability('house-party', { mode: 'career', progress: EMPTY_PROGRESS })).toEqual({ status: 'unlocked' });
    expect(availability('club', { mode: 'career', progress: EMPTY_PROGRESS })).toEqual({ status: 'unlocked' });
  });
});

describe('Gear and Venue availability', () => {
  it('locks gear until its XP is reached, saying how to unlock it', () => {
    expect(availability('vinyl-turntable', { mode: 'career', progress: withXp(999) })).toEqual({ status: 'locked', xp: 1000, how: 'Reach 1,000 XP to unlock' });
    expect(availability('vinyl-turntable', { mode: 'challenge', progress: withXp(1000) })).toEqual({ status: 'unlocked' });
  });

  it('locks the Sampler Model until a mid-Career threshold, saying how to unlock it (#177)', () => {
    const sampler = UNLOCKS.find((unlock) => unlock.kind === 'samplerModel');
    expect(sampler).toBeDefined();
    const ladderTop = UNLOCKS.find((unlock) => unlock.id === VENUE_LADDER.at(-1)!.id)!.xp;
    // Mid-Career: after the first gear upgrades, well before the top of the ladder.
    expect(sampler!.xp).toBeGreaterThan(UNLOCKS.find((unlock) => unlock.id === 'vinyl-turntable')!.xp);
    expect(sampler!.xp).toBeLessThan(ladderTop / 2);
    expect(availability(sampler!.id, { mode: 'career', progress: withXp(sampler!.xp - 1) })).toEqual({
      status: 'locked',
      xp: sampler!.xp,
      how: `Reach ${new Intl.NumberFormat('en-GB').format(sampler!.xp)} XP to unlock`,
    });
    expect(availability(sampler!.id, { mode: 'career', progress: withXp(sampler!.xp) })).toEqual({ status: 'unlocked' });
    expect(availability(sampler!.id, { mode: 'freePlay', progress: EMPTY_PROGRESS })).toEqual({ status: 'unlocked' });
  });

  it('keeps gear unlocked once saved as unlocked, even below its XP', () => {
    expect(availability('battle-mixer', { mode: 'career', progress: { ...EMPTY_PROGRESS, unlocks: ['battle-mixer'] } })).toEqual({ status: 'unlocked' });
  });

  it('unlocks everything that’s built in Free Play, whatever the XP', () => {
    for (const id of ['vinyl-turntable', 'battle-mixer', 'warehouse']) expect(availability(id, { mode: 'freePlay', progress: EMPTY_PROGRESS })).toEqual({ status: 'unlocked' });
  });

  it('unlocks gear with no threshold from the start', () => {
    expect(availability('compact-digital', { mode: 'career', progress: EMPTY_PROGRESS })).toEqual({ status: 'unlocked' });
    expect(availability('not-in-the-table', { mode: 'tutorial', progress: EMPTY_PROGRESS })).toEqual({ status: 'unlocked' });
  });
});
