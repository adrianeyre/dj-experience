/** Formats seconds as m:ss.t, as players show elapsed time. */
export function formatTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

/** Formats a playback rate as a signed percentage change, for example +8.00%. */
export function formatRate(rate: number): string {
  const percent = (rate - 1) * 100;
  const rounded = Math.abs(percent) < 0.005 ? 0 : percent;
  return `${rounded >= 0 ? '+' : '−'}${Math.abs(rounded).toFixed(2)}%`;
}

const wholeNumber = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/** Formats a Score or XP as a whole number with thousands separators, for example 12,345. */
export function formatPoints(points: number): string {
  return wholeNumber.format(Math.round(points));
}

/** Formats a multiplier to one decimal place, for example ×1.5. */
export function formatMultiplier(multiplier: number): string {
  return `×${multiplier.toFixed(1)}`;
}

/** Formats a Set's length as minutes and seconds, for example 12:05. */
export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Formats a whole-number change with its sign, for example +8, −3 or ±0. */
export function formatChange(change: number): string {
  const whole = Math.round(change);
  if (whole === 0) return '±0';
  return `${whole > 0 ? '+' : '−'}${wholeNumber.format(Math.abs(whole))}`;
}
