/** Days are plain YYYY-MM-DD strings in the user's own time zone, so a day always ends at their midnight. */
export type Day = string;

export function today(now = new Date()): Day {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const utc = (day: Day) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date): Day => d.toISOString().slice(0, 10);

export function isDay(value: unknown): value is Day {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !isNaN(+utc(value)) && iso(utc(value)) === value;
}

export function addDays(day: Day, n: number): Day {
  const d = utc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

export function range(from: Day, to: Day): Day[] {
  const days: Day[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Weeks run Sunday to Saturday. */
export const weekStart = (day: Day): Day => addDays(day, -utc(day).getUTCDay());

export type Period = 'day' | 'week' | 'month' | 'year';

export function periodOf(kind: Period, day: Day): { from: Day; to: Day } {
  if (kind === 'day') return { from: day, to: day };
  if (kind === 'week') return { from: weekStart(day), to: addDays(weekStart(day), 6) };
  if (kind === 'year') return { from: `${day.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` };
  const from = `${day.slice(0, 7)}-01`;
  return { from, to: addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1) };
}

export function formatDay(day: Day, options: Intl.DateTimeFormatOptions): string {
  return utc(day).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
}
