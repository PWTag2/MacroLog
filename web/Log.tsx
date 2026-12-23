import { useEffect, useState } from 'react';
import { addDays, formatDay, periodOf } from '../shared/dates.ts';
import { unitsFor } from '../shared/food.ts';
import { evaluate, evaluateWeek, goalFor, type Result } from '../shared/goals.ts';
import { MAIN, NUTRIENT, format, sum, type NutrientKey, type Nutrients } from '../shared/nutrients.ts';
import { api, useApi, type DayTotals, type Entry, type Goal } from './api.ts';
import { AmountFields, FoodPicker, preparation, previewOf } from './FoodPicker.tsx';
import { Dialog, ErrorNote, Field, Macros, MoreNutrients, plural, useAction } from './ui.tsx';

const mealName = (meal: number) => (meal ? `Meal ${meal}` : 'Snacks');

function MealSelect({ value, last, onChange }: { value: number; last: number; onChange: (meal: number) => void }) {
  return (
    <Field label="Add to">
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: last + 1 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{mealName(n)}</option>)}
        <option value={0}>Snacks</option>
      </select>
    </Field>
  );
}

/** How a target stands, in words. `open` means there's still time left to eat. */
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

function Tile({ nutrient, value, result, weekly, open }: {
  nutrient: NutrientKey;
  value: number | undefined;
  result?: Result;
  weekly: boolean;
  open: boolean;
}) {
  const { label, unit } = NUTRIENT[nutrient];
  const status = result && standing(result, open);
  return (
    <section className="tile" data-nutrient={nutrient}>
      <h3>{label}</h3>
      <p className="big">{format(value ?? 0, nutrient)}{nutrient !== 'kcal' && <i> {unit}</i>}</p>
      {result && status && (
        <>
          <div
            className="meter"
            data-tone={status.tone}
            role="img"
            aria-label={`${format(result.value, nutrient)} of ${format(result.target.amount, nutrient)}`}
          >
            <div style={{ width: `${Math.min(100, (result.value / result.target.amount) * 100)}%` }} />
          </div>
          <p className="status" data-tone={status.tone}>{status.text}</p>
          <small>
            {weekly && `${format(result.value, nutrient)} this week. `}
            {result.target.kind === 'limit' ? 'Limit' : 'Minimum'} {format(result.target.amount, nutrient)}
            {nutrient !== 'kcal' && ` ${unit}`}{weekly && ' a week'}
          </small>
        </>
      )}
    </section>
  );
}

function EditEntry({ entry, last, onDone, onClose }: { entry: Entry; last: number; onDone: () => void; onClose: () => void }) {
  const [amount, setAmount] = useState(String(entry.amount));
  const [unit, setUnit] = useState(entry.unit);
  const [meal, setMeal] = useState(entry.meal);
  const { busy, error, run, submit } = useAction();
  return (
    <Dialog title={entry.food.name} onClose={onClose}>
      <form
        className="stack"
        onSubmit={submit(async () => {
          await api('PUT', `/entries/${entry.id}`, { amount: Number(amount), unit, meal });
          onDone();
        })}
      >
        {preparation(entry.food) && (
          <p className="note">
            Logged as <strong>{preparation(entry.food).toLowerCase()}</strong>. To change that, delete this and add the food again.
          </p>
        )}
        <AmountFields food={entry.food} amount={amount} unit={unit} onAmount={setAmount} onUnit={setUnit} />
        <MealSelect value={meal} last={last} onChange={setMeal} />
        <Macros of={previewOf(entry.food, amount, unit)} />
        <MoreNutrients columns={[{ label: 'Amount', values: previewOf(entry.food, amount, unit) }]} />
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

function MealCard({ meal, entries, onAdd, onEdit }: {
  meal: number;
  entries: Entry[];
  onAdd: () => void;
  onEdit: (e: Entry) => void;
}) {
  const total = sum(entries.map((e) => e.nutrients));
  return (
    <section className="card meal">
      <header>
        <h2>{mealName(meal)}</h2>
        <button type="button" onClick={onAdd}>Add food</button>
      </header>
      {entries.length > 0 && (
        <table className="entries">
          <thead>
            <tr>
              <th>Food</th>
              {MAIN.map((k) => <th key={k} className="num">{NUTRIENT[k].label}</th>)}
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} onClick={() => onEdit(e)}>
                <td>
                  <button type="button" className="entry" onClick={(ev) => { ev.stopPropagation(); onEdit(e); }}>
                    {e.food.name}
                  </button>
                  <small>
                    {+e.amount.toFixed(2)} {unitsFor(e.food).find((u) => u.id === e.unit)?.label}
                    {preparation(e.food) && <> · <b>{preparation(e.food)}</b></>}
                    {e.food.brand && ` · ${e.food.brand}`}
                  </small>
                </td>
                {MAIN.map((k) => <td key={k} className="num">{format(e.nutrients[k], k)}</td>)}
              </tr>
            ))}
          </tbody>
          {entries.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                {MAIN.map((k) => <td key={k} className="num">{format(total[k], k)}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      )}
    </section>
  );
}

export function Log({ day, now, autoBrands }: { day: string; now: string; autoBrands: boolean }) {
  const week = periodOf('week', day);
  const entries = useApi<Entry[]>(`/entries?day=${day}`);
  const totals = useApi<DayTotals>(`/totals?from=${week.from}&to=${week.to}`);
  const goals = useApi<Goal[]>('/goals');
  const [adding, setAdding] = useState<number>();
  const [editing, setEditing] = useState<Entry>();
  const [extraMeals, setExtraMeals] = useState(1);
  useEffect(() => setExtraMeals(1), [day]);

  const list = entries.data ?? [];
  const last = Math.max(extraMeals, ...list.map((e) => e.meal));
  const total = sum(list.map((e) => e.nutrients));
  const goal = goals.data && goalFor(goals.data, day);
  const weekly = goal?.mode === 'weekly';
  // The open day's entries are always the freshest, so they win over the week's saved totals.
  const weekTotals: DayTotals = { ...totals.data, [day]: total };
  const results = !goal ? [] : weekly ? evaluateWeek(goals.data!, goal, day, weekTotals) : evaluate(goal, total);
  const open = weekly ? week.to >= now : day >= now;
  const shown = [...MAIN, ...results.map((r) => r.key).filter((k) => !MAIN.includes(k))];
  const refresh = () => {
    setAdding(undefined);
    setEditing(undefined);
    entries.reload();
    totals.reload();
  };
  const go = (to: string) => (location.hash = to === now ? '#/log' : `#/log/${to}`);
  const coverage = (key: keyof Nutrients) => {
    const have = list.filter((e) => e.nutrients[key] !== undefined).length;
    return have < list.length ? `(from ${have} of ${plural(list.length, 'food')})` : undefined;
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{day === now ? 'Today' : day === addDays(now, -1) ? 'Yesterday' : formatDay(day, { weekday: 'long' })}</h1>
          <p className="muted">{formatDay(day, { weekday: day >= addDays(now, -1) ? 'long' : undefined, month: 'long', day: 'numeric', year: 'numeric' })}</p>
        </div>
        <div className="actions">
          <button type="button" onClick={() => go(addDays(day, -1))}>Previous day</button>
          <input type="date" aria-label="Go to a date" value={day} onChange={(e) => e.target.value && go(e.target.value)} />
          <button type="button" onClick={() => go(addDays(day, 1))}>Next day</button>
          {day !== now && <button type="button" onClick={() => go(now)}>Today</button>}
        </div>
      </header>
      <ErrorNote>{entries.error ?? goals.error ?? totals.error}</ErrorNote>

      <div className="tiles">
        {shown.map((key) => (
          <Tile key={key} nutrient={key} value={total[key]} result={results.find((r) => r.key === key)} weekly={weekly} open={open} />
        ))}
      </div>
      {goals.data && !goal && <p className="muted">No goal covers this day. <a href="#/goals">Set a goal</a> to see what's left.</p>}

      {entries.data && (
        <>
          {[...Array.from({ length: last }, (_, i) => i + 1), 0].map((meal) => (
            <MealCard
              key={meal}
              meal={meal}
              entries={list.filter((e) => e.meal === meal)}
              onAdd={() => setAdding(meal)}
              onEdit={setEditing}
            />
          ))}
          <button type="button" onClick={() => setExtraMeals(last + 1)}>Add meal {last + 1}</button>
          {list.length > 0 && (
            <section className="card"><MoreNutrients columns={[{ label: 'Total', values: total }]} note={coverage} /></section>
          )}
        </>
      )}

      {adding !== undefined && (
        <Dialog title={`Add to ${mealName(adding).toLowerCase()}`} wide onClose={() => setAdding(undefined)}>
          <FoodPicker
            autoBrands={autoBrands}
            confirm={`Add to ${mealName(adding).toLowerCase()}`}
            extra={<MealSelect value={adding} last={last} onChange={setAdding} />}
            onPick={async ({ food, amount, unit }) => {
              await api('POST', '/entries', { day, meal: adding, ref: food.ref, amount, unit });
              refresh();
            }}
          />
        </Dialog>
      )}
      {editing && <EditEntry entry={editing} last={last} onDone={refresh} onClose={() => setEditing(undefined)} />}
    </>
  );
}
