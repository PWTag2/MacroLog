import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { STATE_LABEL, nutrientsFor, unitsFor, type Food, type State } from '../shared/food.ts';
import { useApi, useDebounced, type Group, type Recent, type Variant } from './api.ts';
import { CustomFoodForm, type Correction } from './CustomFoodForm.tsx';
import { Choice, ErrorNote, Field, Macros, MoreNutrients, NumberInput, useAction } from './ui.tsx';

export interface Picked {
  food: Food;
  amount: number;
  unit: string;
}

const SOURCE = { usda: '', brand: '', custom: 'My food', recipe: 'My recipe' };

const statesIn = (variants: Variant[]) =>
  (['raw', 'cooked', 'as_sold', 'na'] as State[]).filter((s) => variants.some((v) => v.state === s));

function tagFor(group: Group): string {
  if (SOURCE[group.source]) return SOURCE[group.source];
  const states = statesIn(group.variants);
  if (states.includes('raw') && states.includes('cooked')) return 'Raw or cooked';
  return states.length === 1 && group.source === 'usda' ? STATE_LABEL[states[0]!] : '';
}

export const preparation = (f: { state: State; method?: string }) =>
  [STATE_LABEL[f.state], f.method].filter(Boolean).join(', ');

function groupOf(food: Food): Group {
  return {
    name: food.name,
    brand: food.brand,
    source: food.ref.split(':')[0] as Group['source'],
    variants: [{ ref: food.ref, state: food.state, method: food.method }],
  };
}

/** Amount and unit fields. Also used when editing something already logged. */
export function AmountFields({ food, amount, unit, onAmount, onUnit }: {
  food: Food;
  amount: string;
  unit: string;
  onAmount: (v: string) => void;
  onUnit: (v: string) => void;
}) {
  const units = unitsFor(food);
  const noVolume = food.basis === 'g' && !food.density;
  const volume = /^(ml|tsp|tbsp|fl oz|cup|l)$/.test(unit);
  return (
    <>
      <div className="row">
        <Field label="Amount">
          <NumberInput value={amount} onChange={onAmount} required autoFocus />
        </Field>
        <Field label="Unit">
          <select value={unit} onChange={(e) => onUnit(e.target.value)}>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
                {u.id.startsWith('p') && food.basis !== 'serving' && ` (${+u.qty.toFixed(1)} ${food.basis})`}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {volume && food.basis === 'g' && food.density && <small>Based on {food.density.from}.</small>}
      {noVolume && <small>Cups and ml aren't offered because there's no data on what a cup of this weighs.</small>}
    </>
  );
}

export function previewOf(food: Food, amount: string, unit: string) {
  return nutrientsFor(food, Math.max(0, Number(amount) || 0), unit);
}

function Details({ group, start, extra, confirm, onPick, onCorrect }: {
  group: Group;
  start?: Recent;
  extra?: ReactNode;
  confirm: string;
  onPick: (picked: Picked) => Promise<unknown>;
  onCorrect: (food: Food) => void;
}) {
  const states = statesIn(group.variants);
  // With both raw and cooked numbers on hand, the user has to say which one they weighed.
  const mustAsk = states.length > 1;
  const rawOrCooked = states.includes('raw') && states.includes('cooked');
  const [state, setState] = useState<State | undefined>(mustAsk ? undefined : group.variants[0]!.state);
  const options = group.variants.filter((v) => v.state === state);
  const [chosen, setChosen] = useState<string>();
  const ref = options.find((v) => v.ref === chosen)?.ref ?? options[0]?.ref;
  const loaded = useApi<Food>(ref && start?.food.ref !== ref ? `/foods/${encodeURIComponent(ref)}` : null);
  const food = start && start.food.ref === ref ? start.food : loaded.data;

  const [amount, setAmount] = useState(start ? String(start.amount) : '100');
  const [picked, setUnit] = useState(start?.unit);
  const units = food ? unitsFor(food) : [];
  const unit = units.find((u) => u.id === picked)?.id ?? units[0]?.id ?? 'g';
  useEffect(() => {
    // "100" suits grams. Things counted in servings or packages start at one.
    if (!start && food && !picked) {
      const label = unitsFor(food).find((u) => u.id.startsWith('p'));
      if (food.basis === 'serving' || (/^(brand|custom|recipe):/.test(food.ref) && label)) {
        setAmount('1');
        setUnit(label?.id ?? 'serving');
      }
    }
  }, [food, picked, start]);

  const { busy, error, submit } = useAction();
  const nutrients = food && previewOf(food, amount, unit);

  return (
    <form
      className="stack"
      onSubmit={submit(async () => food && onPick({ food, amount: Number(amount), unit }))}
    >
      <div>
        <h3>{group.name}</h3>
        {group.brand && <p className="muted">{group.brand}</p>}
      </div>

      {mustAsk && (
        <div className="field">
          <span>{rawOrCooked ? 'Did you weigh it raw or cooked?' : 'Which one is it?'}</span>
          <Choice
            label="Raw or cooked"
            options={states.map((s) => ({ value: s, label: STATE_LABEL[s] || (rawOrCooked ? 'Not sure' : 'Plain') }))}
            value={state}
            onChange={setState}
          />
        </div>
      )}
      {!mustAsk && (state === 'raw' || state === 'cooked') && (
        <p className="note">
          These numbers are for <strong>{state}</strong> food. Weigh it {state === 'raw' ? 'before' : 'after'} cooking,
          or the totals will be off.
        </p>
      )}
      {state === 'as_sold' && (
        <p className="note">
          Label numbers describe the food <strong>as sold</strong>. For something you cook, like dry pasta, weigh it before cooking.
        </p>
      )}
      {options.length > 1 && (
        <Field label={state === 'cooked' ? 'Cooked how? Log added oil or butter separately.' : 'Type'}>
          <select value={ref} onChange={(e) => setChosen(e.target.value)}>
            {options.map((v) => <option key={v.ref} value={v.ref}>{v.method ?? 'No detail given'}</option>)}
          </select>
        </Field>
      )}

      {options.length === 1 && options[0]!.method && <p className="muted">Prepared: {options[0]!.method}</p>}

      <ErrorNote>{loaded.error}</ErrorNote>
      {loaded.loading && <p className="muted">Loading…</p>}
      {food && nutrients && (
        <>
          <AmountFields food={food} amount={amount} unit={unit} onAmount={setAmount} onUnit={setUnit} />
          {extra}
          <Macros of={nutrients} />
          <MoreNutrients columns={[{ label: 'Amount', values: nutrients }]} />
          <ErrorNote>{error}</ErrorNote>
          <button className="primary" disabled={busy}>{confirm}</button>
          {!/^(custom|recipe):/.test(food.ref) && (
            <button type="button" className="quiet" onClick={() => onCorrect(food)}>
              Doesn't match your label? Correct it
            </button>
          )}
        </>
      )}
    </form>
  );
}

function ResultList({ groups, selected, onSelect }: {
  groups: Group[];
  selected?: Group;
  onSelect: (g: Group) => void;
}) {
  return (
    <ul className="results">
      {groups.map((g) => {
        const tag = tagFor(g);
        return (
          <li key={g.variants[0]!.ref}>
            <button type="button" aria-pressed={selected?.variants[0]!.ref === g.variants[0]!.ref} onClick={() => onSelect(g)}>
              <span>{g.name}{g.brand && <small>{g.brand}</small>}</span>
              {tag && <em>{tag}</em>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Search on the left, the chosen food on the right. */
export function FoodPicker({ autoBrands, extra, confirm, onPick }: {
  autoBrands: boolean;
  extra?: ReactNode;
  confirm: string;
  onPick: (picked: Picked) => Promise<unknown>;
}) {
  const [text, setText] = useState('');
  const [selected, setSelected] = useState<{ group: Group; start?: Recent }>();
  const [form, setForm] = useState<{ name?: string; correct?: Correction }>();
  const [brandQuery, setBrandQuery] = useState('');
  const query = useDebounced(text.trim(), 200);
  const slow = useDebounced(text.trim(), 700);
  const wanted = autoBrands ? slow : brandQuery;

  const recent = useApi<Recent[]>('/recent');
  const found = useApi<Group[]>(query ? `/search?q=${encodeURIComponent(query)}` : null);
  const brands = useApi<Group[]>(wanted.length > 2 ? `/search/brands?q=${encodeURIComponent(wanted)}` : null);
  const recentGroups = useMemo(() => recent.data?.map((r) => ({ group: groupOf(r.food), start: r })) ?? [], [recent.data]);
  const showBrands = wanted.length > 2 && wanted === text.trim();

  if (form) {
    return (
      <CustomFoodForm
        name={form.name}
        correct={form.correct}
        onCancel={() => setForm(undefined)}
        onSaved={(food) => {
          setForm(undefined);
          setSelected({ group: groupOf(food) });
          found.reload();
        }}
      />
    );
  }

  return (
    <div className="picker">
      <div className="picker-search">
        <input
          type="search"
          placeholder="Search foods, brands or your recipes"
          aria-label="Search foods"
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && setBrandQuery(text.trim())}
        />
        <div className="picker-results">
          {!query && recentGroups.length > 0 && (
            <>
              <h4>Recent</h4>
              <ResultList
                groups={recentGroups.map((r) => r.group)}
                selected={selected?.group}
                onSelect={(g) => setSelected(recentGroups.find((r) => r.group === g))}
              />
            </>
          )}
          {!query && recent.data?.length === 0 && (
            <p className="muted">Type a food to search. Things you log will show up here for next time.</p>
          )}
          <ErrorNote>{found.error}</ErrorNote>
          {query && found.data && found.data.length > 0 && (
            <ResultList groups={found.data} selected={selected?.group} onSelect={(group) => setSelected({ group })} />
          )}
          {query && found.data?.length === 0 && <p className="muted">No basic foods match “{query}”.</p>}

          {query.length > 2 && (
            <>
              <h4>Packaged foods</h4>
              {!showBrands && !autoBrands && (
                <button type="button" onClick={() => setBrandQuery(text.trim())}>Search packaged foods</button>
              )}
              {(showBrands ? brands.loading : autoBrands) && <p className="muted">Searching…</p>}
              {showBrands && <ErrorNote>{brands.error}</ErrorNote>}
              {showBrands && brands.data?.length === 0 && <p className="muted">No packaged foods match.</p>}
              {showBrands && brands.data && (
                <ResultList groups={brands.data} selected={selected?.group} onSelect={(group) => setSelected({ group })} />
              )}
            </>
          )}
        </div>
        <button type="button" onClick={() => setForm({ name: text.trim() })}>Add a food that isn't listed</button>
      </div>
      <div className="picker-details">
        {selected ? (
          <Details
            key={selected.group.variants[0]!.ref}
            group={selected.group}
            start={selected.start}
            extra={extra}
            confirm={confirm}
            onPick={onPick}
            onCorrect={(food) => setForm({ correct: { food } })}
          />
        ) : (
          <p className="muted empty">Pick a food to see its numbers.</p>
        )}
      </div>
    </div>
  );
}
