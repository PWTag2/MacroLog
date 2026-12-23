import { useState } from 'react';
import { addDays, formatDay } from '../shared/dates.ts';
import { goalFor, type Target } from '../shared/goals.ts';
import { MAIN, NUTRIENT, NUTRIENTS, format, type NutrientKey } from '../shared/nutrients.ts';
import { api, useApi, type Goal } from './api.ts';
import { Choice, Dialog, ErrorNote, Field, NumberInput, useAction } from './ui.tsx';

type Row = { key: NutrientKey; amount: string; kind: Target['kind'] };

function GoalForm({ edit, now, onSaved, onCancel }: { edit?: Goal; now: string; onSaved: () => void; onCancel: () => void }) {
  const [start, setStart] = useState(edit?.start ?? now);
  const [end, setEnd] = useState(edit?.end ?? '');
  const [mode, setMode] = useState<Goal['mode']>(edit?.mode ?? 'daily');
  const [tolerance, setTolerance] = useState(String(edit?.tolerance ?? 5));
  const [rows, setRows] = useState<Row[]>(() => {
    const extra = Object.keys(edit?.targets ?? {}).filter((k) => !MAIN.includes(k as NutrientKey)) as NutrientKey[];
    return [...MAIN, ...extra].map((key) => {
      const target = edit?.targets[key];
      return { key, amount: target ? String(target.amount) : '', kind: target?.kind ?? (key === 'protein' ? 'minimum' : 'limit') };
    });
  });
  const { busy, error, submit } = useAction();
  const change = (key: NutrientKey, patch: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const unused = NUTRIENTS.filter((n) => !rows.some((r) => r.key === n.key));

  return (
    <form
      className="stack"
      onSubmit={submit(async () => {
        const targets = Object.fromEntries(
          rows.filter((r) => Number(r.amount) > 0).map((r) => [r.key, { amount: Number(r.amount), kind: r.kind }]),
        );
        await api(edit ? 'PUT' : 'POST', `/goals${edit ? `/${edit.id}` : ''}`, {
          start, end: end || undefined, mode, tolerance: Number(tolerance), targets,
        });
        onSaved();
      })}
    >
      <div className="field">
        <span>Track it</span>
        <Choice
          label="Daily or weekly"
          value={mode}
          onChange={setMode}
          options={[{ value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Over a week' }]}
        />
        <small>
          {mode === 'daily'
            ? 'Each day is measured on its own.'
            : 'Enter totals for a whole week, Sunday to Saturday. A high day can be balanced by a low one.'}
        </small>
      </div>
      <div className="targets">
        {rows.map((r) => (
          <div key={r.key} data-nutrient={r.key}>
            <span>{NUTRIENT[r.key].label}</span>
            <NumberInput
              value={r.amount}
              onChange={(amount) => change(r.key, { amount })}
              placeholder="No target"
              aria-label={`${NUTRIENT[r.key].label} target`}
            />
            <span className="muted">{r.key === 'kcal' ? '' : NUTRIENT[r.key].unit}</span>
            <Choice
              label={`${NUTRIENT[r.key].label} target type`}
              value={r.kind}
              onChange={(kind) => change(r.key, { kind })}
              options={[{ value: 'limit', label: 'Limit' }, { value: 'minimum', label: 'Minimum' }]}
            />
          </div>
        ))}
      </div>
      <select
        aria-label="Add another nutrient"
        value=""
        onChange={(e) => setRows([...rows, { key: e.target.value as NutrientKey, amount: '', kind: 'limit' }])}
      >
        <option value="" disabled>Add another nutrient</option>
        {unused.map((n) => <option key={n.key} value={n.key}>{n.label}</option>)}
      </select>
      <div className="row">
        <Field label="Starts"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
        <Field label="Ends" hint="Leave blank to keep it going">
          <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </Field>
        <Field label="On target within (%)" hint="How far past a target still counts">
          <NumberInput value={tolerance} onChange={setTolerance} required />
        </Field>
      </div>
      <div className="actions">
        {[4, 8, 12].map((weeks) => (
          <button key={weeks} type="button" className="quiet" onClick={() => setEnd(addDays(start, weeks * 7 - 1))}>
            {weeks} weeks
          </button>
        ))}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="actions">
        <button className="primary" disabled={busy}>Save goal</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

const short = (day: string) => formatDay(day, { month: 'short', day: 'numeric', year: 'numeric' });

export function Goals({ now }: { now: string }) {
  const goals = useApi<Goal[]>('/goals');
  const [open, setOpen] = useState<{ edit?: Goal }>();
  const { error, run } = useAction();
  const active = goals.data && goalFor(goals.data, now);
  const status = (g: Goal) =>
    g.id === active?.id ? 'Active now'
    : g.start > now ? 'Upcoming'
    : g.end && g.end < now ? 'Finished'
    : 'Paused by a later goal';
  const done = () => {
    setOpen(undefined);
    goals.reload();
  };

  return (
    <>
      <header className="page-head">
        <h1>Goals</h1>
        <button type="button" className="primary" onClick={() => setOpen({})}>New goal</button>
      </header>
      <ErrorNote>{error ?? goals.error}</ErrorNote>
      {goals.data?.length === 0 && (
        <p className="muted">Set targets for calories, macros or any other nutrient, for as long as you like. Your log then shows what's left.</p>
      )}
      {goals.data && goals.data.length > 1 && <p className="muted">When two goals cover the same day, the one that starts later is used.</p>}
      {[...(goals.data ?? [])].sort((a, b) => b.start.localeCompare(a.start)).map((g) => (
        <section key={g.id} className="card">
          <header>
            <div>
              <h2>{status(g)}</h2>
              <p className="muted">
                {g.mode === 'daily' ? 'Daily' : 'Weekly'}, {short(g.start)} {g.end ? `to ${short(g.end)}` : 'onward'}, within {g.tolerance}%
              </p>
            </div>
            <div className="actions">
              <button type="button" className="quiet" onClick={() => setOpen({ edit: g })}>Edit</button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  if (confirm('Delete this goal? Your food log stays as it is.')) {
                    void run(async () => {
                      await api('DELETE', `/goals/${g.id}`);
                      done();
                    });
                  }
                }}
              >
                Delete
              </button>
            </div>
          </header>
          <dl className="macros">
            {(Object.entries(g.targets) as [NutrientKey, Target][]).map(([key, t]) => (
              <div key={key} data-nutrient={key}>
                <dt>{NUTRIENT[key].label} {t.kind}</dt>
                <dd>{format(t.amount, key)}{key !== 'kcal' && <i> {NUTRIENT[key].unit}</i>}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {open && (
        <Dialog title={open.edit ? 'Edit goal' : 'New goal'} onClose={() => setOpen(undefined)}>
          <GoalForm edit={open.edit} now={now} onSaved={done} onCancel={() => setOpen(undefined)} />
        </Dialog>
      )}
    </>
  );
}
