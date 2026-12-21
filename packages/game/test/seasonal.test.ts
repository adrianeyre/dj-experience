import { describe, expect, it } from 'vitest';
import { EMPTY_PROGRESS } from '../src/progress.ts';
import { availability } from '../src/progression.ts';
import { describeSeason, inSeason, isMonthDay, monthDay, SEASONAL_VENUES, seasonalVenue, venueInSeason, type SeasonalVenue } from '../src/seasonal.ts';

/** Midday in the player's own calendar, so no time zone moves the day. */
const on = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);

describe('Seasonal Venues: date gating', () => {
  it("opens New Year's Eve from 27 December to 1 January, over the new year", () => {
    const nye = seasonalVenue('new-years-eve')!;
    expect(nye.name).toBe("New Year's Eve");
    expect(inSeason(nye.season, on(2026, 12, 26))).toBe(false);
    expect(inSeason(nye.season, on(2026, 12, 27))).toBe(true);
    expect(inSeason(nye.season, on(2026, 12, 31))).toBe(true);
    expect(inSeason(nye.season, on(2027, 1, 1))).toBe(true);
    expect(inSeason(nye.season, on(2027, 1, 2))).toBe(false);
    expect(inSeason(nye.season, on(2027, 6, 15))).toBe(false);
  });

  it('includes both ends of a season within the year', () => {
    const halloween = { from: '10-25', to: '10-31' };
    expect(inSeason(halloween, on(2026, 10, 24))).toBe(false);
    expect(inSeason(halloween, on(2026, 10, 25))).toBe(true);
    expect(inSeason(halloween, on(2026, 10, 31))).toBe(true);
    expect(inSeason(halloween, on(2026, 11, 1))).toBe(false);
    // A one-day season.
    expect(inSeason({ from: '02-29', to: '02-29' }, on(2028, 2, 29))).toBe(true);
    expect(inSeason({ from: '02-29', to: '02-29' }, on(2027, 3, 1))).toBe(false);
  });

  it('reads the date in the player’s own calendar', () => {
    expect(monthDay(new Date(2026, 0, 5, 0, 0, 1))).toBe('01-05');
    expect(monthDay(new Date(2026, 11, 31, 23, 59, 59))).toBe('12-31');
  });

  it('checks that a season is made of real days', () => {
    expect(isMonthDay('12-27')).toBe(true);
    expect(isMonthDay('02-29')).toBe(true);
    for (const bad of ['13-01', '02-30', '1-1', '00-10', 1227, null]) expect(isMonthDay(bad)).toBe(false);
    expect(() => inSeason({ from: '12-32', to: '01-01' }, on(2026, 12, 31))).toThrow(RangeError);
    for (const entry of SEASONAL_VENUES) expect(isMonthDay(entry.season.from) && isMonthDay(entry.season.to), entry.venue).toBe(true);
  });

  it('says when a season is open', () => {
    expect(describeSeason({ from: '12-27', to: '01-01' })).toBe('Open from 27 December to 1 January');
  });

  it('keeps every other Venue open all year', () => {
    expect(seasonalVenue('club')).toBeNull();
    expect(venueInSeason('club', on(2026, 6, 1))).toBe(true);
    expect(venueInSeason('new-years-eve', on(2026, 6, 1))).toBe(false);
    expect(venueInSeason('new-years-eve', on(2026, 12, 30))).toBe(true);
  });

  it('makes a Seasonal Venue out of season in every Mode, even Free Play, and open in season', () => {
    for (const mode of ['career', 'freePlay'] as const) {
      expect(availability('new-years-eve', { mode, progress: EMPTY_PROGRESS, date: on(2026, 7, 1) })).toEqual({ status: 'out-of-season', how: 'Open from 27 December to 1 January' });
      expect(availability('new-years-eve', { mode, progress: EMPTY_PROGRESS, date: on(2026, 12, 31) })).toEqual({ status: 'unlocked' });
    }
  });

  it('gates any Venue or variant listed as seasonal, with its XP still needed in season', () => {
    const seasonal: SeasonalVenue[] = [{ venue: 'warehouse', name: 'Halloween warehouse', season: { from: '10-25', to: '10-31' } }];
    expect(availability('warehouse', { mode: 'career', progress: EMPTY_PROGRESS, date: on(2026, 3, 1) }, undefined, seasonal).status).toBe('out-of-season');
    expect(availability('warehouse', { mode: 'career', progress: EMPTY_PROGRESS, date: on(2026, 10, 28) }, undefined, seasonal).status).toBe('locked');
    expect(availability('warehouse', { mode: 'career', progress: { ...EMPTY_PROGRESS, xp: 4000 }, date: on(2026, 10, 28) }, undefined, seasonal).status).toBe('unlocked');
  });
});
