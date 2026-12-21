/**
 * Seasonal Venues (PRD §7.1, #119): a Venue, or a variant of one, that's open
 * only between two dates each year, such as New Year's Eve. The dates are
 * data, read in the player's own calendar like the Daily Challenge's date
 * (ADR-0042), and a range can run over the new year.
 */

/** A day of the year, `MM-DD`. */
export type MonthDay = string;

/** From one day of the year to another, both included. `to` before `from` runs over the new year. */
export interface Season {
  from: MonthDay;
  to: MonthDay;
}

export interface SeasonalVenue {
  /** The Venue's id. */
  venue: string;
  /** What the season is called, for the menu. */
  name: string;
  season: Season;
}

/** Every Seasonal Venue. */
export const SEASONAL_VENUES: readonly SeasonalVenue[] = [{ venue: 'new-years-eve', name: "New Year's Eve", season: { from: '12-27', to: '01-01' } }];

const MONTH_DAY = /^(\d{2})-(\d{2})$/;
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Whether a string is a real day of the year, `MM-DD` (29 February included). */
export function isMonthDay(value: unknown): value is MonthDay {
  if (typeof value !== 'string') return false;
  const match = MONTH_DAY.exec(value);
  if (!match) return false;
  const month = Number(match[1]);
  const day = Number(match[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1]!;
}

/** A date's day of the year in the player's own calendar, `MM-DD`. */
export function monthDay(date: Date): MonthDay {
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Whether a date, in the player's own calendar, is in the season. `MM-DD` strings sort in calendar order, so this compares them directly. */
export function inSeason(season: Season, date: Date): boolean {
  if (!isMonthDay(season.from) || !isMonthDay(season.to)) throw new RangeError(`A season runs between two MM-DD days, got ${season.from} to ${season.to}`);
  const today = monthDay(date);
  return season.from <= season.to ? today >= season.from && today <= season.to : today >= season.from || today <= season.to;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "27 December" */
export function formatMonthDay(day: MonthDay): string {
  const [month, date] = day.split('-').map(Number);
  return `${date} ${MONTH_NAMES[month! - 1]}`;
}

/** "Open from 27 December to 1 January" */
export function describeSeason(season: Season): string {
  return `Open from ${formatMonthDay(season.from)} to ${formatMonthDay(season.to)}`;
}

/** The Seasonal Venue entry for a Venue, or null for a Venue that's open all year. */
export function seasonalVenue(id: string, seasonal: readonly SeasonalVenue[] = SEASONAL_VENUES): SeasonalVenue | null {
  return seasonal.find((entry) => entry.venue === id) ?? null;
}

/** Whether a Venue is open on a date: always, unless it's a Seasonal Venue out of its season. */
export function venueInSeason(id: string, date: Date, seasonal: readonly SeasonalVenue[] = SEASONAL_VENUES): boolean {
  const entry = seasonalVenue(id, seasonal);
  return entry === null || inSeason(entry.season, date);
}
