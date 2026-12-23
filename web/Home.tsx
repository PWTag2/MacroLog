import type { ReactNode } from 'react';
import { addDays, formatDay, periodOf, weekStart } from '../shared/dates.ts';
import { onTarget } from '../shared/goals.ts';
import { useApi, type CustomFood, type DayTotals, type Goal, type Recipe, type Saved } from './api.ts';
import { standing, Stats, useDay } from './Stats.tsx';
import { ErrorNote, plural } from './ui.tsx';

function PageBox({ to, tint, title, about, children }: {
  to: string;
  tint: string;
  title: string;
  about: string;
  children: ReactNode;
}) {
  return (
    <a className="card page-box" data-nutrient={tint} href={to}>
      <h2>{title}</h2>
      <p className="muted">{about}</p>
      <p>{children}</p>
    </a>
  );
}

export function Home({ now }: { now: string }) {
  const day = useDay(now, now);
  const month = periodOf('month', now);
  const totals = useApi<DayTotals>(`/totals?from=${weekStart(month.from)}&to=${addDays(weekStart(month.to), 6)}`);
  const goals = useApi<Goal[]>('/goals');
  const recipes = useApi<Saved<Recipe>[]>('/recipes');
  const foods = useApi<Saved<CustomFood>[]>('/custom-foods');

  const calories = day.results.find((r) => r.key === 'kcal');
  const count = (kind: string) => day.meals?.filter((m) => m.kind === kind).length ?? 0;
  const tally = totals.data && goals.data && onTarget(goals.data, totals.data, month.from, month.to, now);
  const met = !tally ? ''
    : tally.days.of ? `${tally.days.hit} of ${plural(tally.days.of, 'day')} on target this month`
    : tally.weeks.of ? `${tally.weeks.hit} of ${plural(tally.weeks.of, 'week')} on target this month`
    : `${plural(Object.keys(totals.data!).filter((d) => d >= month.from && d <= month.to).length, 'day')} logged this month`;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{formatDay(now, { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
          {calories && <p className="muted">Calories: {standing(calories, day.open).text} {day.weekly ? 'this week' : 'today'}</p>}
        </div>
        <a className="button primary" href="#/log">Open today's log</a>
      </header>
      <ErrorNote>{day.error ?? totals.error}</ErrorNote>
      <Stats day={day} />
      <div className="page-boxes">
        <PageBox to="#/log" tint="kcal" title="Log" about="Add meals and snacks for today">
          {day.meals && (day.meals.length ? `${plural(count('meal'), 'meal')}, ${plural(count('snack'), 'snack')}` : 'Nothing logged yet')}
        </PageBox>
        <PageBox to="#/history" tint="carbs" title="History" about="Past days, weeks, months and years">{met}</PageBox>
        <PageBox to="#/goals" tint="protein" title="Goals" about="Calorie and macro targets">
          {day.goalsLoaded && (day.goal ? `${day.weekly ? 'Weekly' : 'Daily'} goal, ${day.goal.tolerance}% tolerance` : 'No goal set')}
        </PageBox>
        <PageBox to="#/foods" tint="fat" title="My foods" about="Recipes and foods you added">
          {recipes.data && foods.data && `${plural(recipes.data.length, 'recipe')}, ${plural(foods.data.length, 'food')}`}
        </PageBox>
      </div>
    </>
  );
}
