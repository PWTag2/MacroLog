import { periodOf } from '../shared/dates.ts';
import { evaluate, evaluateWeek, goalFor, type Result } from '../shared/goals.ts';
import { MAIN, NUTRIENT, format, sum, type NutrientKey } from '../shared/nutrients.ts';
import { useApi, type DayTotals, type Goal, type Meal } from './api.ts';

export const mealName = (m: Pick<Meal, 'kind' | 'number'>) => `${m.kind === 'meal' ? 'Meal' : 'Snack'} ${m.number}`;

/** Everything about one day: its meals, totals, and how it stands against its goal. */
export function useDay(day: string, now: string) {
  const week = periodOf('week', day);
  const meals = useApi<Meal[]>(`/meals?day=${day}`);
  const totals = useApi<DayTotals>(`/totals?from=${week.from}&to=${week.to}`);
  const goals = useApi<Goal[]>('/goals');

  const entries = meals.data?.flatMap((m) => m.entries) ?? [];
  const total = sum(entries.map((e) => e.nutrients));
  const goal = goals.data && goalFor(goals.data, day);
  const weekly = goal?.mode === 'weekly';
  // The open day's entries are always the freshest, so they win over the week's saved totals.
  const weekTotals: DayTotals = { ...totals.data, [day]: total };
  const results = !goal ? [] : weekly ? evaluateWeek(goals.data!, goal, day, weekTotals) : evaluate(goal, total);
  return {
    meals: meals.data,
    entries,
    total,
    goal,
    goalsLoaded: !!goals.data,
    results,
    weekly,
    /** There's still time to eat, so an unmet minimum isn't a miss yet. */
    open: weekly ? week.to >= now : day >= now,
    error: meals.error ?? goals.error ?? totals.error,
    reload: () => {
      meals.reload();
      totals.reload();
    },
  };
}

/** How a target stands, in words. */
export function standing(r: Result, open: boolean): { text: string; tone: 'ok' | 'off' | 'open' } {
  const unit = r.key === 'kcal' ? '' : ` ${NUTRIENT[r.key].unit}`;
  const gap = `${format(Math.abs(r.difference), r.key)}${unit}`;
  if (r.target.kind === 'limit') {
    if (!r.onTarget) return { text: `${gap} over`, tone: 'off' };
    if (r.difference > 0) return { text: `${gap} over, within range`, tone: 'ok' };
    return { text: open ? `${gap} left` : `${gap} under`, tone: 'ok' };
  }
  if (r.difference >= 0) return { text: r.difference ? `Reached, ${gap} extra` : 'Reached', tone: 'ok' };
  if (open) return { text: `${gap} to go`, tone: 'open' };
  return r.onTarget ? { text: `${gap} short, within range`, tone: 'ok' } : { text: `${gap} short`, tone: 'off' };
}

export function Stats({ day }: { day: ReturnType<typeof useDay> }) {
  const { total, results, weekly, open } = day;
  const keys: NutrientKey[] = [...MAIN, ...results.map((r) => r.key).filter((k) => !MAIN.includes(k))];
  return (
    <div className="card stats">
      {keys.map((key) => {
        const { label, unit } = NUTRIENT[key];
        const r = results.find((x) => x.key === key);
        const status = r && standing(r, open);
        const suffix = key === 'kcal' ? '' : ` ${unit}`;
        return (
          <section key={key} data-nutrient={key}>
            <h3>{label}</h3>
            <p className="value">
              {format(total[key] ?? 0, key)}
              <span>{suffix}{weekly ? ' today' : r && ` of ${format(r.target.amount, key)}${suffix}`}</span>
            </p>
            {r && status && (
              <>
                <div className="meter" data-tone={status.tone} role="img" aria-label={`${format(r.value, key)} of ${format(r.target.amount, key)}`}>
                  <div style={{ width: `${Math.min(100, (r.value / r.target.amount) * 100)}%` }} />
                </div>
                <p className="status" data-tone={status.tone}>{status.text}</p>
                {weekly && <small>{format(r.value, key)} of {format(r.target.amount, key)}{suffix} this week</small>}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
