import { useState } from 'react';
import { customToFood, unitsFor, type CustomFood, type Food, type State } from '../shared/food.ts';
import { MAIN, NUTRIENTS, scale, type NutrientKey, type Nutrients } from '../shared/nutrients.ts';
import { api, type Saved } from './api.ts';
import { Choice, ErrorNote, Field, NumberInput, useAction } from './ui.tsx';

export interface Correction {
  food: Food;
}

/** Turns an existing food into a filled-in label, ready to be corrected. */
function labelFrom(food: Food): CustomFood {
  const portion = unitsFor(food).find((u) => u.id.startsWith('p'));
  const size = portion?.qty ?? 100;
  return {
    name: [food.name, food.method].filter(Boolean).join(', '),
    brand: food.brand,
    state: food.state,
    servingName: portion?.label ?? `100 ${food.basis}`,
    servingSize: food.basis === 'serving' ? undefined : size,
    servingUnit: food.basis === 'ml' ? 'ml' : 'g',
    gramsPerCup: food.density && food.basis === 'g' ? +(food.density.gPerMl * 236.5882365).toFixed(1) : undefined,
    nutrients: scale(food.nutrients, food.basis === 'serving' ? 1 : size / 100),
    replaces: food.ref,
  };
}

const str = (n?: number) => (n === undefined ? '' : String(+n.toFixed(2)));

export function CustomFoodForm({ name = '', correct, edit, onSaved, onCancel }: {
  name?: string;
  correct?: Correction;
  edit?: Saved<CustomFood>;
  onSaved: (food: Food) => void;
  onCancel: () => void;
}) {
  const from = edit ?? (correct && labelFrom(correct.food));
  const [f, setF] = useState({
    name: from?.name ?? name,
    brand: from?.brand ?? '',
    state: from?.state as State | undefined,
    servingName: from?.servingName ?? '',
    servingSize: str(from?.servingSize),
    servingUnit: from?.servingUnit ?? 'g',
    gramsPerCup: str(from?.gramsPerCup),
  });
  const [values, setValues] = useState<Partial<Record<NutrientKey, string>>>(
    Object.fromEntries(Object.entries(from?.nutrients ?? {}).map(([k, v]) => [k, str(v)])),
  );
  const [needState, setNeedState] = useState(false);
  const { busy, error, submit } = useAction();
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });

  const save = async () => {
    if (!f.state) return setNeedState(true);
    const nutrients: Nutrients = {};
    for (const { key } of NUTRIENTS) {
      const typed = values[key];
      // Fields show two decimals. Keep the full number when it wasn't touched.
      if (typed) nutrients[key] = typed === str(from?.nutrients[key]) ? from!.nutrients[key]! : Number(typed);
    }
    const body: CustomFood = {
      name: f.name,
      brand: f.brand || undefined,
      state: f.state,
      servingName: f.servingName,
      servingSize: Number(f.servingSize) || undefined,
      servingUnit: f.servingUnit,
      gramsPerCup: Number(f.gramsPerCup) || undefined,
      nutrients,
      replaces: from?.replaces,
    };
    const saved = await api<Saved<CustomFood>>(edit ? 'PUT' : 'POST', `/custom-foods${edit ? `/${edit.id}` : ''}`, body);
    onSaved(customToFood(saved.id, saved));
  };

  const nutrientField = ({ key, label, unit }: (typeof NUTRIENTS)[number]) => (
    <Field key={key} label={key === 'kcal' ? label : `${label} (${unit})`}>
      <NumberInput
        value={values[key] ?? ''}
        onChange={(v) => setValues({ ...values, [key]: v })}
        required={MAIN.includes(key)}
      />
    </Field>
  );

  return (
    <form className="stack" onSubmit={submit(save)}>
      {correct && <p className="note">Your version will replace this food in your searches. Days you've already logged stay as they are.</p>}
      <div className="row">
        <Field label="Name"><input value={f.name} onChange={(e) => set({ name: e.target.value })} required autoFocus /></Field>
        <Field label="Brand (optional)"><input value={f.brand} onChange={(e) => set({ brand: e.target.value })} /></Field>
      </div>
      <div className="field">
        <span>What do these numbers describe?</span>
        <Choice
          label="State of the food"
          value={f.state}
          onChange={(state) => {
            set({ state });
            setNeedState(false);
          }}
          options={[
            { value: 'raw', label: 'Raw' },
            { value: 'cooked', label: 'Cooked' },
            { value: 'as_sold', label: 'As sold (package label)' },
            { value: 'na', label: 'Makes no difference' },
          ]}
        />
      </div>
      <div className="row">
        <Field label="Serving name" hint="Such as bar, slice or 2 tbsp">
          <input value={f.servingName} onChange={(e) => set({ servingName: e.target.value })} required />
        </Field>
        <Field label="One serving is" hint="Leave blank if you don't know">
          <div className="joined">
            <NumberInput value={f.servingSize} onChange={(servingSize) => set({ servingSize })} aria-label="Serving size" />
            <select aria-label="Serving unit" value={f.servingUnit} onChange={(e) => set({ servingUnit: e.target.value as 'g' | 'ml' })}>
              <option>g</option>
              <option>ml</option>
            </select>
          </div>
        </Field>
        {f.servingSize && f.servingUnit === 'g' && (
          <Field label="One cup weighs (g)" hint="Optional, lets you log by volume">
            <NumberInput value={f.gramsPerCup} onChange={(gramsPerCup) => set({ gramsPerCup })} />
          </Field>
        )}
      </div>
      <h4>Per serving</h4>
      <div className="grid4">{NUTRIENTS.filter((n) => MAIN.includes(n.key)).map(nutrientField)}</div>
      <details className="more">
        <summary>Other nutrients (optional)</summary>
        <div className="grid4">{NUTRIENTS.filter((n) => !MAIN.includes(n.key)).map(nutrientField)}</div>
      </details>
      <ErrorNote>{needState ? 'Choose what the numbers describe: raw, cooked, as sold, or no difference.' : error}</ErrorNote>
      <div className="actions">
        <button className="primary" disabled={busy}>Save food</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
