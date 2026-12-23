import { addDays, range, weekStart, type Day } from './dates.ts';
import { sum, type NutrientKey, type Nutrients } from './nutrients.ts';

export interface Target {
  amount: number;
  kind: 'limit' | 'minimum';
}

export interface Goal {
  id: number;
  start: Day;
  /** Left out for a goal with no end date. */
  end?: Day;
  mode: 'daily' | 'weekly';
  /** How far past a target still counts as on target, in percent. */
  tolerance: number;
  targets: Partial<Record<NutrientKey, Target>>;
}

export type DayTotals = Record<Day, Nutrients>;

/** The goal for a day. When goals overlap, the one that starts later wins, then the newer one. */
export function goalFor(goals: Goal[], day: Day): Goal | undefined {
  return goals
    .filter((g) => g.start <= day && (!g.end || day <= g.end))
    .sort((a, b) => b.start.localeCompare(a.start) || b.id - a.id)[0];
}

export interface Result {
  key: NutrientKey;
  target: Target;
  value: number;
  /** Positive when over the target amount, negative when under it. */
  difference: number;
  onTarget: boolean;
}

export function evaluate(goal: Goal, totals: Nutrients, share = 1): Result[] {
  return (Object.entries(goal.targets) as [NutrientKey, Target][]).map(([key, t]) => {
    const target = { ...t, amount: t.amount * share };
    const value = totals[key] ?? 0;
    const slack = target.amount * (goal.tolerance / 100);
    // The epsilon stops floating point noise from failing an exact hit.
    const onTarget =
      t.kind === 'limit' ? value <= target.amount + slack + 1e-6 : value >= target.amount - slack - 1e-6;
    return { key, target, value, difference: value - target.amount, onTarget };
  });
}

/** The days of a week that a goal actually governs. A goal that starts midweek gets a matching share of its target. */
export function weekFor(goals: Goal[], goal: Goal, day: Day): { days: Day[]; share: number } {
  const start = weekStart(day);
  const days = range(start, addDays(start, 6)).filter((d) => goalFor(goals, d)?.id === goal.id);
  return { days, share: days.length / 7 };
}

export function evaluateWeek(goals: Goal[], goal: Goal, day: Day, totals: DayTotals): Result[] {
  const { days, share } = weekFor(goals, goal, day);
  return evaluate(goal, sum(days.map((d) => totals[d] ?? {})), share);
}

export interface Tally {
  hit: number;
  of: number;
}

/**
 * Counts finished days (daily goals) and finished weeks (weekly goals) that met every target.
 * Days with nothing logged are skipped, since an empty day would "meet" any limit.
 * `totals` must cover the whole of any week that overlaps the period.
 */
export function onTarget(goals: Goal[], totals: DayTotals, from: Day, to: Day, now: Day): { days: Tally; weeks: Tally } {
  const days = { hit: 0, of: 0 };
  const weeks = { hit: 0, of: 0 };
  const seen = new Set<string>();
  for (const day of range(from, to)) {
    const goal = goalFor(goals, day);
    if (!goal || day >= now) continue;
    if (goal.mode === 'daily') {
      if (!totals[day]) continue;
      days.of++;
      if (evaluate(goal, totals[day]).every((r) => r.onTarget)) days.hit++;
      continue;
    }
    const week = `${goal.id}:${weekStart(day)}`;
    if (seen.has(week)) continue;
    seen.add(week);
    const covered = weekFor(goals, goal, day).days;
    if (covered.at(-1)! >= now || !covered.some((d) => totals[d])) continue;
    weeks.of++;
    if (evaluateWeek(goals, goal, day, totals).every((r) => r.onTarget)) weeks.hit++;
  }
  return { days, weeks };
}
