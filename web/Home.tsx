import type { ReactNode } from 'react';
import { addDays, formatDay, periodOf, weekStart } from '../shared/dates.ts';
import { onTarget } from '../shared/goals.ts';
import { NUTRIENT, format, type NutrientKey } from '../shared/nutrients.ts';
import { api, useApi, type CustomFood, type DayTotals, type Goal, type Meal, type Recipe, type Saved } from './api.ts';
import { standing, Stats, useDay } from './Stats.tsx';
import { ChevronIcon, ErrorNote, PlusIcon, plural, useAction } from './ui.tsx';

function PageBox({ to, tint, title, about, facts }: {
  to: string;
  tint: NutrientKey;
  title: string;
  about: string;
  facts?: [label: string, value: ReactNode][];
}) {
  return (
    <a className="card page-box" data-nutrient={tint} href={to}>
      <h2>{title}<ChevronIcon /></h2>
      <p className="muted">{about}</p>
      <dl>
        {facts?.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </a>
  );
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

function goalAmount(goal: Goal | undefined, key: NutrientKey): ReactNode {
  const target = goal?.targets[key];
  if (!target) return <small>Not set</small>;
  return (
    <>
      {format(target.amount, key)}
      <small>{key !== 'kcal' && ` ${NUTRIENT[key].unit}`} {target.kind === 'limit' ? 'or less' : 'or more'}</small>
    </>
  );
}

export function Home({ now, username }: { now: string; username: string }) {
  const day = useDay(now, now);
  const month = periodOf('month', now);
  const totals = useApi<DayTotals>(`/totals?from=${weekStart(month.from)}&to=${addDays(weekStart(month.to), 6)}`);
  const goals = useApi<Goal[]>('/goals');
  const recipes = useApi<Saved<Recipe>[]>('/recipes');
  const foods = useApi<Saved<CustomFood>[]>('/custom-foods');
  const { busy, error, run } = useAction();

  // Goes straight to picking a food for the new meal.
  const add = (kind: Meal['kind']) => run(async () => {
    const { id } = await api<{ id: number }>('POST', '/meals', { day: now, kind });
    location.hash = `#/log/${now}/add/${id}`;
  });

  const calories = day.results.find((r) => r.key === 'kcal');
  const count = (kind: string) => day.meals?.filter((m) => m.kind === kind).length ?? 0;
  const tally = totals.data && goals.data && onTarget(goals.data, totals.data, month.from, month.to, now);
  const logged = Object.keys(totals.data ?? {}).filter((d) => d >= month.from && d <= month.to).length;
  const met = !tally ? ''
    : tally.days.of ? <>{tally.days.hit}<small> of {plural(tally.days.of, 'day')}</small></>
    : tally.weeks.of ? <>{tally.weeks.hit}<small> of {plural(tally.weeks.of, 'week')}</small></>
    : <small>Nothing to show yet</small>;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{greeting()}, {username}</h1>
          <p className="muted">
            {formatDay(now, { weekday: 'long', month: 'long', day: 'numeric' })}
            {calories && `. Calories: ${standing(calories, day.open).text} ${day.weekly ? 'this week' : 'today'}.`}
          </p>
        </div>
        <div className="actions">
          <button type="button" className="primary" disabled={busy} onClick={() => add('meal')}><PlusIcon />Add meal</button>
          <button type="button" disabled={busy} onClick={() => add('snack')}><PlusIcon />Add snack</button>
        </div>
      </header>
      <ErrorNote>{error ?? day.error ?? totals.error}</ErrorNote>
      <Stats day={day} />
      <div className="page-boxes">
        <PageBox
          to="#/log"
          tint="kcal"
          title="Log"
          about="See and edit what you ate today"
          facts={day.meals && [['Meals', count('meal')], ['Snacks', count('snack')]]}
        />
        <PageBox
          to="#/goals"
          tint="protein"
          title="Goals"
          about={!day.goalsLoaded ? ' ' : !day.goal ? 'Set your calorie and macro targets' : day.weekly ? 'Your targets for each week' : 'Your targets for each day'}
          facts={day.goalsLoaded ? [['Calories', goalAmount(day.goal, 'kcal')], ['Protein', goalAmount(day.goal, 'protein')]] : undefined}
        />
        <PageBox
          to="#/history"
          tint="carbs"
          title="History"
          about="How this month is going"
          facts={totals.data && [['On target', met], ['Days logged', logged]]}
        />
        <PageBox
          to="#/foods"
          tint="fat"
          title="My foods"
          about="Recipes and foods you added"
          facts={recipes.data && foods.data && [['Recipes', recipes.data.length], ['Foods', foods.data.length]]}
        />
      </div>
    </>
  );
}
