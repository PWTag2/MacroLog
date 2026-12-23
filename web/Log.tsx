import { useState } from 'react';
import { addDays, formatDay } from '../shared/dates.ts';
import { unitsFor } from '../shared/food.ts';
import { MAIN, NUTRIENT, format, sum, type Nutrients } from '../shared/nutrients.ts';
import { api, type Entry, type Meal } from './api.ts';
import { AmountFields, FoodPicker, preparation, previewOf, unitLabel } from './FoodPicker.tsx';
import { mealName, Stats, useDay } from './Stats.tsx';
import { Dialog, ErrorNote, Field, Macros, MoreNutrients, PlusIcon, plural, useAction } from './ui.tsx';

function EditEntry({ entry, meals, onDone, onClose }: {
  entry: Entry;
  meals: Meal[];
  onDone: () => void;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(String(entry.amount));
  const [unit, setUnit] = useState(entry.unit);
  const [mealId, setMealId] = useState(entry.mealId);
  const { busy, error, run, submit } = useAction();
  const preview = previewOf(entry.food, amount, unit);
  return (
    <Dialog title={entry.food.name} onClose={onClose}>
      <form
        className="stack"
        onSubmit={submit(async () => {
          await api('PUT', `/entries/${entry.id}`, { amount: Number(amount), unit, mealId });
          onDone();
        })}
      >
        {preparation(entry.food) && (
          <p className="muted">
            Logged as {preparation(entry.food).toLowerCase()}. To change that, delete this and add the food again.
          </p>
        )}
        <AmountFields food={entry.food} amount={amount} unit={unit} onAmount={setAmount} onUnit={setUnit} />
        <Field label="In">
          <select value={mealId} onChange={(e) => setMealId(Number(e.target.value))}>
            {meals.map((m) => <option key={m.id} value={m.id}>{mealName(m)}</option>)}
          </select>
        </Field>
        <Macros of={preview} />
        <MoreNutrients columns={[{ label: 'Amount', values: preview }]} />
        <ErrorNote>{error}</ErrorNote>
        <div className="actions">
          <button className="primary" disabled={busy}>Save changes</button>
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => run(async () => {
              await api('DELETE', `/entries/${entry.id}`);
              onDone();
            })}
          >
            Delete from log
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function MealCard({ meal, addTo, onEdit, onRemove }: {
  meal: Meal;
  addTo: string;
  onEdit: (e: Entry) => void;
  onRemove: () => void;
}) {
  const total = sum(meal.entries.map((e) => e.nutrients));
  const name = mealName(meal);
  return (
    <section className="card meal" aria-label={name}>
      <header>
        <h2>{name}{meal.entries.length > 0 && <span className="muted">{format(total.kcal, 'kcal')} cal</span>}</h2>
        <div className="actions">
          <button type="button" className="quiet" aria-label={`Remove ${name}`} onClick={onRemove}>Remove</button>
          <a className="button" href={addTo} aria-label={`Add food to ${name}`}>Add food</a>
        </div>
      </header>
      {meal.entries.length > 0 && (
        <table className="entries">
          <thead>
            <tr>
              <th><span className="sr-only">Food</span></th>
              {MAIN.map((k) => <th key={k} className="num">{NUTRIENT[k].label}</th>)}
            </tr>
          </thead>
          <tbody>
            {meal.entries.map((e) => (
              <tr key={e.id} onClick={() => onEdit(e)}>
                <td>
                  <button type="button" className="entry" onClick={(ev) => { ev.stopPropagation(); onEdit(e); }}>{e.food.name}</button>
                  <small>
                    {[
                      `${+e.amount.toFixed(2)} ${unitLabel(unitsFor(e.food).find((u) => u.id === e.unit), e.amount)}`,
                      preparation(e.food).toLowerCase(),
                      e.food.brand,
                    ].filter(Boolean).join(', ')}
                  </small>
                </td>
                {MAIN.map((k) => <td key={k} className="num">{format(e.nutrients[k], k)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function Log({ day, now, addingTo, autoBrands }: { day: string; now: string; addingTo?: number; autoBrands: boolean }) {
  const data = useDay(day, now);
  const [editing, setEditing] = useState<Entry>();
  const { busy, error, run } = useAction();
  const { meals, entries, total, reload } = data;
  const path = (d: string) => (d === now ? '#/log' : `#/log/${d}`);
  const go = (to: string) => (location.hash = path(to));

  const meal = meals?.find((m) => m.id === addingTo);
  if (meal) {
    return (
      <FoodPicker
        title={`Add food to ${mealName(meal)}`}
        confirm={`Add to ${mealName(meal)}`}
        back={day === now ? 'Back to today' : 'Back to the day'}
        autoBrands={autoBrands}
        onBack={() => go(day)}
        onPick={async ({ food, amount, unit }) => {
          await api('POST', '/entries', { mealId: meal.id, ref: food.ref, amount, unit });
          reload();
          go(day);
        }}
      />
    );
  }

  const add = (kind: Meal['kind']) => run(async () => {
    await api('POST', '/meals', { day, kind });
    reload();
  });
  const remove = (m: Meal) => {
    const what = `${mealName(m)} and the ${plural(m.entries.length, 'food')} in it`;
    if (m.entries.length && !confirm(`Remove ${what}?`)) return;
    void run(async () => {
      await api('DELETE', `/meals/${m.id}`);
      reload();
    });
  };
  const coverage = (key: keyof Nutrients) => {
    const have = entries.filter((e) => e.nutrients[key] !== undefined).length;
    return have < entries.length ? `(from ${have} of ${plural(entries.length, 'food')})` : undefined;
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{day === now ? 'Today' : day === addDays(now, -1) ? 'Yesterday' : formatDay(day, { weekday: 'long' })}</h1>
          <p className="muted">{formatDay(day, { weekday: day >= addDays(now, -1) ? 'long' : undefined, month: 'long', day: 'numeric', year: 'numeric' })}</p>
        </div>
        <div className="actions">
          {day !== now && <button type="button" onClick={() => go(now)}>Today</button>}
          <button type="button" onClick={() => go(addDays(day, -1))}>Previous</button>
          <input type="date" aria-label="Go to a date" value={day} onChange={(e) => e.target.value && go(e.target.value)} />
          <button type="button" onClick={() => go(addDays(day, 1))}>Next</button>
        </div>
      </header>
      <ErrorNote>{data.error ?? error}</ErrorNote>
      <Stats day={data} />
      {data.goalsLoaded && !data.goal && (
        <p className="muted">No goal covers this day. <a href="#/goals">Set a goal</a> to see what's left.</p>
      )}
      <div className="add-row">
        <button type="button" className="primary" disabled={busy} onClick={() => add('meal')}><PlusIcon />Add meal</button>
        <button type="button" disabled={busy} onClick={() => add('snack')}><PlusIcon />Add snack</button>
      </div>
      {meals?.length === 0 && <p className="muted empty">Nothing logged yet. Add a meal or snack to start.</p>}
      {meals?.map((m) => (
        <MealCard key={m.id} meal={m} addTo={`#/log/${day}/add/${m.id}`} onEdit={setEditing} onRemove={() => remove(m)} />
      ))}
      {entries.length > 0 && (
        <section className="card"><MoreNutrients columns={[{ label: 'Total', values: total }]} note={coverage} /></section>
      )}
      {editing && meals && (
        <EditEntry
          entry={editing}
          meals={meals}
          onClose={() => setEditing(undefined)}
          onDone={() => {
            setEditing(undefined);
            reload();
          }}
        />
      )}
    </>
  );
}
