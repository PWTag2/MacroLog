import { useState } from 'react';
import { STATE_LABEL, nutrientsFor, unitsFor, type Food, type State, type Unit } from '../shared/food.ts';
import { MAIN, NUTRIENT, format } from '../shared/nutrients.ts';
import { FOOD_TYPES, type FoodType } from '../shared/types.ts';
import { useApi, useDebounced, type Group, type Loaded, type Recent, type Variant } from './api.ts';
import { CustomFoodForm, type Correction } from './CustomFoodForm.tsx';
import { Choice, ErrorNote, Field, MoreNutrients, NumberInput, useAction } from './ui.tsx';

export interface Picked {
  food: Food;
  amount: number;
  unit: string;
}

const statesIn = (variants: Variant[]) =>
  (['raw', 'cooked', 'as_sold', 'na'] as State[]).filter((s) => variants.some((v) => v.state === s));

function tagFor(group: Group): string {
  if (group.incomplete) return 'Numbers missing';
  if (group.source === 'custom') return 'My food';
  if (group.source === 'recipe') return 'My recipe';
  const states = statesIn(group.variants);
  if (states.includes('raw') && states.includes('cooked')) return 'Raw or cooked';
  return states.length === 1 && group.source === 'usda' ? STATE_LABEL[states[0]!] : '';
}

export const preparation = (f: { state: State; method?: string }) =>
  [STATE_LABEL[f.state], f.method].filter(Boolean).join(', ');

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const UNIT_NAMES: Record<string, string> = {
  g: 'grams', oz: 'ounces', lb: 'pounds', kg: 'kilograms',
  ml: 'milliliters', tsp: 'teaspoons', tbsp: 'tablespoons', 'fl oz': 'fluid ounces', cup: 'cups', l: 'liters',
};

export const unitLabel = (unit: Unit | undefined, amount: number) =>
  unit?.id === 'cup' && amount > 1 ? 'cups' : (unit?.label ?? '');

function groupOf(food: Food): Group {
  return {
    name: food.name,
    brand: food.brand,
    source: food.ref.split(':')[0] as Group['source'],
    variants: [{ ref: food.ref, state: food.state, method: food.method }],
  };
}

/** Type any amount, then choose its unit. Also used when editing something already logged. */
export function AmountFields({ food, amount, unit, onAmount, onUnit }: {
  food: Food;
  amount: string;
  unit: string;
  onAmount: (v: string) => void;
  onUnit: (v: string) => void;
}) {
  return (
    <div className="field">
      <div className="amount">
        <Field label="Amount">
          <NumberInput value={amount} onChange={onAmount} placeholder="Type an amount" required autoFocus />
        </Field>
        <Field label="Unit">
          <select value={unit} onChange={(e) => onUnit(e.target.value)}>
            {unitsFor(food).map((u) => (
              <option key={u.id} value={u.id}>
                {UNIT_NAMES[u.id] ?? u.label}
                {u.id.startsWith('p') && food.basis !== 'serving' && ` (${+u.qty.toFixed(1)} ${food.basis})`}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {food.basis === 'g' && food.density && /^(ml|tsp|tbsp|fl oz|cup|l)$/.test(unit) && <small>Based on {food.density.from}.</small>}
      {food.basis === 'g' && !food.density && (
        <small>Cups and ml aren't offered because there's no data on what a cup of this weighs.</small>
      )}
    </div>
  );
}

export function previewOf(food: Food, amount: string, unit: string) {
  return nutrientsFor(food, Math.max(0, Number(amount) || 0), unit);
}

/** Second step: how much, and whether it was weighed raw or cooked. */
function AmountStep({ group, start, title, confirm, onChange, onPick, onCorrect }: {
  group: Group;
  start?: Recent;
  title: string;
  confirm: string;
  onChange: () => void;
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
  // Until they answer, the first version stands in so the units can be shown. Its numbers are not.
  const ref = options.find((v) => v.ref === chosen)?.ref ?? options[0]?.ref ?? group.variants[0]!.ref;
  const loaded = useApi<Food>(start?.food.ref === ref ? null : `/foods/${encodeURIComponent(ref)}`);
  const [last, setLast] = useState(start?.food);
  if (loaded.data && loaded.data !== last) setLast(loaded.data);
  // Keeps the form in place while another version loads.
  const food = start?.food.ref === ref ? start.food : (loaded.data ?? last);
  const ready = state !== undefined && food?.ref === ref;

  const [amount, setAmount] = useState(start ? String(start.amount) : '');
  // Raw and cooked versions list different portions, so the choice is remembered by name.
  const [wanted, setWanted] = useState(start && unitsFor(start.food).find((u) => u.id === start.unit)?.label);
  const units = food ? unitsFor(food) : [];
  const usual = food && food.ref.startsWith('usda:') ? units[0] : (units.find((u) => u.id.startsWith('p')) ?? units[0]);
  const unit = units.find((u) => u.label === wanted) ?? usual;
  const [nudge, setNudge] = useState(false);
  const { busy, error, submit } = useAction();
  const nutrients = ready && food && unit ? previewOf(food, amount, unit.id) : undefined;
  const missing = ready && food ? MAIN.filter((k) => food.nutrients[k] === undefined).map((k) => NUTRIENT[k].label.toLowerCase()) : [];

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{group.name}</h1>
          <p className="muted">{[group.brand, title].filter(Boolean).join(', ')}</p>
        </div>
        <button type="button" onClick={onChange}>Change food</button>
      </header>
      <ErrorNote>{loaded.error}</ErrorNote>
      {food && unit && (
        <form
          className="amount-step"
          onSubmit={submit(async () => {
            if (!ready) return setNudge(state === undefined);
            await onPick({ food, amount: Number(amount), unit: unit.id });
          })}
        >
          <div className="card stack">
            <AmountFields
              food={food}
              amount={amount}
              unit={unit.id}
              onAmount={setAmount}
              onUnit={(id) => setWanted(units.find((u) => u.id === id)?.label)}
            />
            {wanted && unit.label !== wanted && (
              <p className="note">“{wanted}” isn't available for this version, so the unit is now {UNIT_NAMES[unit.id] ?? unit.label}.</p>
            )}
            {mustAsk && (
              <div className="field">
                <span>{rawOrCooked ? 'Weighed' : 'Which one is it?'}</span>
                <Choice
                  label="Raw or cooked"
                  options={states.map((s) => ({ value: s, label: STATE_LABEL[s] || (rawOrCooked ? 'Not sure' : 'Plain') }))}
                  value={state}
                  onChange={(s) => {
                    setState(s);
                    setNudge(false);
                  }}
                />
              </div>
            )}
            {!mustAsk && (state === 'raw' || state === 'cooked') && (
              <p className="note">
                These numbers are for {state} food. Weigh it {state === 'raw' ? 'before' : 'after'} cooking, or the totals will be off.
              </p>
            )}
            {state === 'as_sold' && (
              <p className="note">
                Label numbers describe the food as sold. For something you cook, like dry pasta, weigh it before cooking.
              </p>
            )}
            {options.length > 1 && (
              <div className="field">
                <span>{state === 'cooked' ? 'Cooking method' : 'Type'}</span>
                {options.length <= 6 ? (
                  <Choice
                    label="Cooking method"
                    options={options.map((v) => ({ value: v.ref, label: sentenceCase(v.method ?? 'Not specified') }))}
                    value={ref}
                    onChange={setChosen}
                  />
                ) : (
                  <select aria-label="Cooking method" value={ref} onChange={(e) => setChosen(e.target.value)}>
                    {options.map((v) => <option key={v.ref} value={v.ref}>{sentenceCase(v.method ?? 'Not specified')}</option>)}
                  </select>
                )}
                {state === 'cooked' && <small>Log added oil or butter separately.</small>}
              </div>
            )}
            {options.length === 1 && options[0]!.method && <p className="muted">Prepared: {options[0]!.method}</p>}
          </div>

          <div className="card stack adds">
            <h2>This adds</h2>
            <dl>
              {MAIN.map((k) => (
                <div key={k} data-nutrient={k}>
                  <dt>{NUTRIENT[k].label}</dt>
                  <dd>{format(nutrients?.[k], k)}{nutrients && k !== 'kcal' && ' g'}</dd>
                </div>
              ))}
            </dl>
            {nutrients && <MoreNutrients columns={[{ label: 'Amount', values: nutrients }]} />}
            {missing.length > 0 && (
              <p className="note">
                There's no number for {new Intl.ListFormat('en-US').format(missing)}, so your totals would come out too low.
                {food.ref.startsWith('brand:') && ' Use “Correct these numbers” to copy them from the label.'}
              </p>
            )}
            <ErrorNote>{nudge ? `Choose ${rawOrCooked ? 'raw or cooked' : 'which one it is'} first.` : error}</ErrorNote>
            <button className="primary" disabled={busy}>{confirm}</button>
            {ready && /^(usda|brand):/.test(food.ref) && (
              <button type="button" className="quiet" onClick={() => onCorrect(food)}>Correct these numbers</button>
            )}
          </div>
        </form>
      )}
    </>
  );
}

function Results({ of, none, onSelect }: { of: Loaded<Group[]>; none: string; onSelect: (g: Group) => void }) {
  return (
    <>
      <ErrorNote>{of.error}</ErrorNote>
      {of.loading && <p className="muted">Searching…</p>}
      {of.data?.length === 0 && <p className="muted">{none}</p>}
      {of.data && of.data.length > 0 && (
        <ul className="card lines results">
          {of.data.map((g) => (
            <li key={g.variants[0]!.ref}>
              <button type="button" onClick={() => onSelect(g)}>
                <span>{g.name}{g.brand && <small>{g.brand}</small>}</span>
                <small>{tagFor(g)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type Shelf = FoodType | 'packaged' | 'recipe' | 'custom';
const SHELF_NAMES: Record<Shelf, string> = {
  ...FOOD_TYPES,
  packaged: 'Packaged foods',
  recipe: 'My recipes',
  custom: 'My foods',
};

/** First step: search, browse a type, or add something recent again. */
export function FoodPicker({ title, back, confirm, autoBrands, onBack, onPick }: {
  title: string;
  back: string;
  confirm: string;
  autoBrands: boolean;
  onBack: () => void;
  onPick: (picked: Picked) => Promise<unknown>;
}) {
  const [text, setText] = useState('');
  const [shelf, setShelf] = useState<Shelf>();
  const [selected, setSelected] = useState<{ group: Group; start?: Recent }>();
  const [form, setForm] = useState<{ name?: string; correct?: Correction }>();
  const [brandQuery, setBrandQuery] = useState('');
  const { busy, error, run } = useAction();

  const typed = text.trim();
  const query = useDebounced(typed, 200);
  const slow = useDebounced(typed, 700);
  const wanted = autoBrands ? slow : brandQuery;
  const showBrands = wanted.length > 2 && wanted === typed;

  const recent = useApi<Recent[]>('/recent');
  const found = useApi<Group[]>(query && shelf !== 'packaged' ? `/search?q=${encodeURIComponent(query)}` : null);
  const brands = useApi<Group[]>(showBrands ? `/search/brands?q=${encodeURIComponent(wanted)}` : null);
  const own = useApi<Group[]>(!query && (shelf === 'recipe' || shelf === 'custom') ? '/search?q=' : null);
  const browsed = useApi<Group[]>(!query && shelf && shelf in FOOD_TYPES ? `/browse/${shelf}` : null);
  const select = (group: Group) => setSelected({ group });

  if (form) {
    return (
      <>
        <header className="page-head"><h1>{form.correct ? 'Correct this food' : 'Add a new food'}</h1></header>
        <section className="card">
          <CustomFoodForm
            name={form.name}
            correct={form.correct}
            onCancel={() => setForm(undefined)}
            onSaved={(food) => {
              setForm(undefined);
              setSelected({ group: groupOf(food) });
            }}
          />
        </section>
      </>
    );
  }
  if (selected) {
    return (
      <AmountStep
        key={selected.group.variants[0]!.ref}
        group={selected.group}
        start={selected.start}
        title={title.replace('Add food', 'Adding')}
        confirm={confirm}
        onChange={() => setSelected(undefined)}
        onPick={onPick}
        onCorrect={(food) => setForm({ correct: { food } })}
      />
    );
  }

  return (
    <>
      <header className="page-head">
        <h1>{title}</h1>
        <button type="button" onClick={onBack}>{back}</button>
      </header>
      <input
        className="search"
        type="search"
        placeholder={shelf === 'packaged' ? 'Type a brand or product, then press Enter' : 'Search foods, brands or your recipes'}
        aria-label="Search foods"
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          setBrandQuery(typed);
        }}
      />
      <ErrorNote>{error}</ErrorNote>

      {shelf && (
        <div className="shelf">
          <h2>{SHELF_NAMES[shelf]}</h2>
          <button type="button" className="quiet" onClick={() => setShelf(undefined)}>All types</button>
        </div>
      )}
      {!query && shelf && shelf in FOOD_TYPES && (
        <>
          <Results of={browsed} none="Nothing here yet." onSelect={select} />
          {browsed.data && <p className="muted">These are the most common ones. Search above for anything else.</p>}
        </>
      )}
      {!query && (shelf === 'recipe' || shelf === 'custom') && (
        <Results
          of={{ ...own, data: own.data?.filter((g) => g.source === shelf) }}
          none={shelf === 'recipe' ? "You haven't saved any recipes yet. Create them on the My foods page." : "You haven't added any foods yet."}
          onSelect={select}
        />
      )}

      {!query && !shelf && (
        <>
          <section>
            <h2>Browse by type</h2>
            <div className="types">
              {([...Object.keys(FOOD_TYPES), 'packaged'] as Shelf[]).map((s) => (
                <button key={s} type="button" onClick={() => setShelf(s)}>{SHELF_NAMES[s]}</button>
              ))}
            </div>
          </section>
          {recent.data && recent.data.length > 0 && (
            <section>
              <h2>Recent</h2>
              <ul className="card lines">
                {recent.data.map((r) => {
                  const unit = unitsFor(r.food).find((u) => u.id === r.unit);
                  return (
                    <li key={r.food.ref}>
                      <button type="button" className="entry" onClick={() => setSelected({ group: groupOf(r.food), start: r })}>
                        {r.food.name}
                        <small>
                          {[`${+r.amount.toFixed(2)} ${unitLabel(unit, r.amount)}`, preparation(r.food).toLowerCase()].filter(Boolean).join(', ')}
                        </small>
                      </button>
                      <span className="num">{format(nutrientsFor(r.food, r.amount, r.unit).kcal, 'kcal')} cal</span>
                      <button
                        type="button"
                        aria-label={`Add ${r.food.name} again`}
                        disabled={busy}
                        onClick={() => run(() => onPick({ food: r.food, amount: r.amount, unit: r.unit }))}
                      >
                        Add
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <section>
            <h2>Your own</h2>
            <div className="actions">
              <button type="button" onClick={() => setShelf('recipe')}>My recipes</button>
              <button type="button" onClick={() => setShelf('custom')}>My foods</button>
              <button type="button" onClick={() => setForm({})}>Add a new food</button>
            </div>
          </section>
        </>
      )}

      {query && shelf !== 'packaged' && <Results of={found} none={`No basic foods match “${query}”.`} onSelect={select} />}
      {query.length > 2 && (
        <section>
          {shelf !== 'packaged' && <h2>Packaged foods</h2>}
          {!showBrands && !autoBrands && (
            <button type="button" onClick={() => setBrandQuery(typed)}>Search packaged foods for “{typed}”</button>
          )}
          {showBrands && <Results of={brands} none="No packaged foods match." onSelect={select} />}
        </section>
      )}
      {query && <div><button type="button" onClick={() => setForm({ name: typed })}>Not listed? Add it yourself</button></div>}
    </>
  );
}
