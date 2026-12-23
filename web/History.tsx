import { useState } from 'react';
import { addDays, formatDay, periodOf, range, weekStart, type Period } from '../shared/dates.ts';
import { evaluate, evaluateWeek, goalFor, onTarget, type Goal, type Result } from '../shared/goals.ts';
import { MAIN, NUTRIENT, NUTRIENTS, format, scale, sum, type NutrientKey, type Nutrients } from '../shared/nutrients.ts';
import { useApi, type DayTotals } from './api.ts';
import { BarChart, type Bar } from './Chart.tsx';
import { standing } from './Stats.tsx';
import { Choice, ErrorNote, Field, MoreNutrients, plural } from './ui.tsx';

const openDay = (day: string) => (location.hash = `#/log/${day}`);

function title(period: Period, from: string, to: string): string {
  if (period === 'day') return formatDay(from, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  if (period === 'month') return formatDay(from, { month: 'long', year: 'numeric' });
  if (period === 'year') return from.slice(0, 4);
  return `${formatDay(from, { month: 'short', day: 'numeric' })} to ${formatDay(to, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

function Verdict({ results, open }: { results: Result[]; open: boolean }) {
  const missed = results.filter((r) => !r.onTarget);
  if (open) return <span className="muted">In progress</span>;
  if (!missed.length) return <span className="status" data-tone="ok">On target</span>;
  return (
    <span className="status" data-tone="off">
      {missed.map((r) => `${NUTRIENT[r.key].label} ${standing(r, false).text}`).join(', ')}
    </span>
  );
}

/** Averages leave out today, since it isn't finished, and days with nothing logged. */
function average(totals: DayTotals, days: string[], now: string): Nutrients | undefined {
  const finished = days.filter((d) => d < now && totals[d]);
  return finished.length ? scale(sum(finished.map((d) => totals[d]!)), 1 / finished.length) : undefined;
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <section className="stat">
      <h3>{label}</h3>
      <p className="value">{value}</p>
      {note && <small>{note}</small>}
    </section>
  );
}

interface TableRow {
  id: string;
  label: string;
  values: Nutrients;
  verdict?: { results: Result[]; open: boolean };
  onOpen?: () => void;
}

function RowsTable({ rows, first, caption }: { rows: TableRow[]; first: string; caption: string }) {
  if (!rows.length) return null;
  const verdicts = rows.some((r) => r.verdict);
  return (
    <section className="card">
      <header><h2>{caption}</h2></header>
      <table>
        <thead>
          <tr>
            <th>{first}</th>
            {MAIN.map((k) => <th key={k} className="num">{NUTRIENT[k].label}</th>)}
            {verdicts && <th>Goal</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.onOpen ? <button type="button" className="entry" onClick={r.onOpen}>{r.label}</button> : r.label}</th>
              {MAIN.map((k) => <td key={k} className="num">{format(r.values[k], k)}</td>)}
              {verdicts && <td>{r.verdict && <Verdict {...r.verdict} />}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A month at a glance. Each day opens its log. */
function Calendar({ days, totals, nutrient, now, verdict }: {
  days: string[];
  totals: DayTotals;
  nutrient: NutrientKey;
  now: string;
  verdict: (day: string) => { results: Result[]; open: boolean } | undefined;
}) {
  const blanks = range(weekStart(days[0]!), addDays(days[0]!, -1));
  return (
    <section className="card">
      <header><h2>Calendar</h2></header>
      <div className="calendar">
        {range(weekStart(now), addDays(weekStart(now), 6)).map((d) => <span key={d}>{formatDay(d, { weekday: 'short' })}</span>)}
        {blanks.map((d) => <i key={d} />)}
        {days.map((d) => {
          const v = verdict(d);
          const missed = v?.results.find((r) => !r.onTarget);
          const status = d === now ? 'Today' : !v ? '' : !missed ? 'On target' : missed.target.kind === 'limit' ? 'Over' : 'Short';
          return (
            <a
              key={d}
              href={`#/log/${d}`}
              data-tone={d === now ? 'now' : v && (missed ? 'off' : 'ok')}
              aria-label={`${formatDay(d, { month: 'long', day: 'numeric' })}${totals[d] ? '' : ', nothing logged'}`}
            >
              <span>{Number(d.slice(8))}<small>{status}</small></span>
              {totals[d] && <b>{format(totals[d][nutrient] ?? 0, nutrient)}</b>}
            </a>
          );
        })}
      </div>
    </section>
  );
}

export function History({ now }: { now: string }) {
  const [period, setPeriod] = useState<Period>('week');
  const [anchor, setAnchor] = useState(now);
  const [nutrient, setNutrient] = useState<NutrientKey>('kcal');
  const { from, to } = periodOf(period, anchor);
  // Weekly goals need whole weeks, which can spill past the ends of a month or year.
  const loaded = useApi<DayTotals>(`/totals?from=${weekStart(from)}&to=${addDays(weekStart(to), 6)}`);
  const goalList = useApi<Goal[]>('/goals');
  const totals = loaded.data;
  const goals = goalList.data;

  const days = range(from, to);
  const logged = totals ? days.filter((d) => totals[d]) : [];
  const total = totals ? sum(logged.map((d) => totals[d]!)) : {};
  const mean = totals && average(totals, days, now);
  const tally = totals && goals && onTarget(goals, totals, from, to, now);

  const dayVerdict = (d: string) => {
    const goal = goalFor(goals ?? [], d);
    return goal?.mode === 'daily' && totals?.[d] ? { results: evaluate(goal, totals[d]), open: d >= now } : undefined;
  };

  const months = Array.from({ length: 12 }, (_, i) => `${from.slice(0, 4)}-${String(i + 1).padStart(2, '0')}-01`);
  const byMonth = period === 'year' && totals
    ? months.map((m) => {
        const inMonth = range(m, periodOf('month', m).to);
        return { m, mean: average(totals, inMonth, now), total: sum(inMonth.map((d) => totals[d] ?? {})) };
      })
    : [];
  const openMonth = (m: string) => {
    setPeriod('month');
    setAnchor(m);
  };

  const bars: Bar[] = period === 'year'
    ? byMonth.map(({ m, mean: v }) => ({
        id: m,
        tick: formatDay(m, { month: 'short' }),
        title: `${formatDay(m, { month: 'long' })}, daily average`,
        value: v && (v[nutrient] ?? 0),
        onClick: () => openMonth(m),
      }))
    : days.map((d, i) => {
        const goal = goalFor(goals ?? [], d);
        return {
          id: d,
          tick: period === 'week' ? formatDay(d, { weekday: 'short' }) : i % 5 === 0 ? String(i + 1) : undefined,
          title: formatDay(d, { weekday: 'short', month: 'short', day: 'numeric' }),
          value: totals?.[d] && (totals[d][nutrient] ?? 0),
          target: goal?.mode === 'daily' ? goal.targets[nutrient]?.amount : undefined,
          onClick: () => openDay(d),
        };
      });

  const weekRows: TableRow[] = totals && goals && period !== 'day'
    ? [...new Set(days.map(weekStart))].flatMap((w) => {
        const goalsInWeek = new Map(
          range(w, addDays(w, 6)).map((d) => goalFor(goals, d)).filter((g) => g?.mode === 'weekly').map((g) => [g!.id, g!]),
        );
        const inWeek = range(w, addDays(w, 6)).filter((d) => totals[d]);
        if (!goalsInWeek.size || !inWeek.length) return [];
        return [...goalsInWeek.values()].map((goal) => {
          const day = range(w, addDays(w, 6)).find((d) => goalFor(goals, d)?.id === goal.id)!;
          return {
            id: `${w}:${goal.id}`,
            label: `Week of ${formatDay(w, { month: 'short', day: 'numeric' })}`,
            values: sum(inWeek.map((d) => totals[d]!)),
            verdict: { results: evaluateWeek(goals, goal, day, totals), open: addDays(w, 6) >= now },
          };
        });
      })
    : [];

  const hits = tally && [
    tally.days.of && `${tally.days.hit} of ${plural(tally.days.of, 'day')}`,
    tally.weeks.of && `${tally.weeks.hit} of ${plural(tally.weeks.of, 'week')}`,
  ].filter(Boolean).join(', ');
  const unit = nutrient === 'kcal' ? '' : ` ${NUTRIENT[nutrient].unit}`;
  const move = (step: 1 | -1) => setAnchor(step === 1 ? addDays(to, 1) : addDays(from, -1));

  return (
    <>
      <header className="page-head">
        <div>
          <h1>History</h1>
          <p className="muted">{title(period, from, to)}</p>
        </div>
        <div className="actions">
          <Choice
            label="Period"
            value={period}
            onChange={setPeriod}
            options={(['day', 'week', 'month', 'year'] as const).map((p) => ({ value: p, label: p[0]!.toUpperCase() + p.slice(1) }))}
          />
          <button type="button" onClick={() => move(-1)}>Previous</button>
          <button type="button" onClick={() => move(1)} disabled={to >= now}>Next</button>
        </div>
      </header>
      <ErrorNote>{loaded.error ?? goalList.error}</ErrorNote>

      {totals && goals && logged.length === 0 && (
        <section className="card"><p className="muted">Nothing was logged in this {period}.</p></section>
      )}
      {totals && goals && logged.length > 0 && (
        <>
          <section className="card">
            <header>
              <h2>{NUTRIENT[nutrient].label}{period === 'year' && ', daily average by month'}</h2>
              <Field label="Show">
                <select value={nutrient} onChange={(e) => setNutrient(e.target.value as NutrientKey)}>
                  {NUTRIENTS.map((n) => <option key={n.key} value={n.key}>{n.label}</option>)}
                </select>
              </Field>
            </header>
            <div className="summary">
              <Stat label="Total" value={format(total[nutrient] ?? 0, nutrient) + unit} />
              {period !== 'day' && (
                <Stat
                  label="Daily average"
                  value={mean ? format(mean[nutrient] ?? 0, nutrient) + unit : '–'}
                  note={mean ? 'Finished days with food logged' : 'Ready after your first full day'}
                />
              )}
              {period !== 'day' && <Stat label="Days logged" value={`${logged.length}`} note={`of ${days.filter((d) => d <= now).length} so far`} />}
              <Stat
                label="On target"
                value={hits || '–'}
                note={hits ? 'Met every target in the goal' : 'No finished days or weeks with a goal'}
              />
            </div>
            {period !== 'day' && <BarChart bars={bars} nutrient={nutrient} label={`${NUTRIENT[nutrient].label}, ${title(period, from, to)}`} />}
          </section>

          {period === 'month' && <Calendar days={days} totals={totals} nutrient={nutrient} now={now} verdict={dayVerdict} />}
          <RowsTable rows={weekRows} first="Week" caption="Weekly goals" />
          {period === 'year' ? (
            <RowsTable
              first="Month"
              caption="Monthly totals"
              rows={byMonth.filter((r) => r.total.kcal !== undefined).map((r) => ({
                id: r.m, label: formatDay(r.m, { month: 'long' }), values: r.total, onOpen: () => openMonth(r.m),
              }))}
            />
          ) : (
            <RowsTable
              first="Day"
              caption={period === 'day' ? 'Day total' : 'Day by day'}
              rows={logged.map((d) => ({
                id: d,
                label: formatDay(d, { weekday: 'short', month: 'short', day: 'numeric' }),
                values: totals[d]!,
                verdict: dayVerdict(d),
                onOpen: () => openDay(d),
              }))}
            />
          )}
          <section className="card">
            <MoreNutrients columns={[{ label: 'Total', values: total }, ...(mean && period !== 'day' ? [{ label: 'Daily average', values: mean }] : [])]} />
          </section>
        </>
      )}
    </>
  );
}
