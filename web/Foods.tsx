import { useState } from 'react';
import { recipeToFood, recipeTotal, unitsFor, type CustomFood, type Ingredient, type Recipe } from '../shared/food.ts';
import { format, scale } from '../shared/nutrients.ts';
import { api, useApi, type Saved } from './api.ts';
import { CustomFoodForm } from './CustomFoodForm.tsx';
import { FoodPicker, preparation } from './FoodPicker.tsx';
import { Dialog, ErrorNote, Field, Macros, MoreNutrients, NumberInput, plural, useAction } from './ui.tsx';

function RecipeForm({ edit, autoBrands, onSaved, onCancel }: {
  edit?: Saved<Recipe>;
  autoBrands: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(edit?.name ?? '');
  const [servings, setServings] = useState(String(edit?.servings ?? ''));
  const [weight, setWeight] = useState(edit?.finishedWeight ? String(edit.finishedWeight) : '');
  const [weightUnit, setWeightUnit] = useState<'g' | 'oz'>('g');
  const [ingredients, setIngredients] = useState<Ingredient[]>(edit?.ingredients ?? []);
  const [adding, setAdding] = useState(false);
  const { busy, error, submit } = useAction();

  const perServing = scale(recipeTotal({ ingredients }), 1 / (Number(servings) || 1));
  if (adding) {
    return (
      <div className="stack">
        <FoodPicker
          title="Add an ingredient"
          back="Back to the recipe"
          confirm="Add ingredient"
          autoBrands={autoBrands}
          onBack={() => setAdding(false)}
          onPick={async ({ food, amount, unit }) => {
            setIngredients([...ingredients, { food, amount, unitId: unit }]);
            setAdding(false);
          }}
        />
      </div>
    );
  }
  return (
    <form
      className="stack"
      onSubmit={submit(async () => {
        await api(edit ? 'PUT' : 'POST', `/recipes${edit ? `/${edit.id}` : ''}`, {
          name,
          servings: Number(servings),
          finishedWeight: Number(weight) * (weightUnit === 'oz' ? 28.349523125 : 1) || undefined,
          ingredients: ingredients.map((i) => ({ ref: i.food.ref, amount: i.amount, unitId: i.unitId })),
        });
        onSaved();
      })}
    >
      <Field label="Recipe name"><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
      <div>
        <h4>Ingredients</h4>
        <p className="muted">Enter what goes into the pot, weighed before cooking.</p>
      </div>
      {ingredients.length > 0 && (
        <ul className="lines">
          {ingredients.map((ing, i) => (
            <li key={i}>
              <span>
                {ing.food.name}
                <small>
                  {ing.amount} {unitsFor(ing.food).find((u) => u.id === ing.unitId)?.label}
                  {preparation(ing.food) && ` · ${preparation(ing.food)}`}
                </small>
              </span>
              <button type="button" className="quiet" aria-label={`Remove ${ing.food.name}`} onClick={() => setIngredients(ingredients.filter((_, j) => j !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div><button type="button" onClick={() => setAdding(true)}>Add ingredient</button></div>
      <div className="row">
        <Field label="Makes how many servings?"><NumberInput value={servings} onChange={setServings} required /></Field>
        <Field label="Finished dish weighs" hint="Leave blank to log it by the serving only">
          <div className="joined">
            <NumberInput value={weight} onChange={setWeight} aria-label="Finished weight" />
            <select aria-label="Weight unit" value={weightUnit} onChange={(e) => setWeightUnit(e.target.value as 'g' | 'oz')}>
              <option>g</option>
              <option>oz</option>
            </select>
          </div>
        </Field>
      </div>
      <small>Weigh the dish after cooking, without the pan. Food loses or soaks up water, so this is what makes a cooked portion come out right.</small>
      {ingredients.length > 0 && (
        <>
          <h4>Per serving</h4>
          <Macros of={perServing} />
          <MoreNutrients columns={[{ label: 'Per serving', values: perServing }]} />
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="actions">
        <button className="primary" disabled={busy || !ingredients.length}>Save recipe</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

type Open = { kind: 'food'; edit?: Saved<CustomFood> } | { kind: 'recipe'; edit?: Saved<Recipe> };

export function Foods({ autoBrands }: { autoBrands: boolean }) {
  const foods = useApi<Saved<CustomFood>[]>('/custom-foods');
  const recipes = useApi<Saved<Recipe>[]>('/recipes');
  const [open, setOpen] = useState<Open>();
  const { error, run } = useAction();
  const done = () => {
    setOpen(undefined);
    foods.reload();
    recipes.reload();
  };
  const remove = (path: string, name: string) => {
    if (confirm(`Delete ${name}? Days you've already logged stay as they are.`)) {
      void run(async () => {
        await api('DELETE', path);
        done();
      });
    }
  };

  return (
    <>
      <header className="page-head"><h1>My foods</h1></header>
      <ErrorNote>{error ?? foods.error ?? recipes.error}</ErrorNote>
      <section className="card">
        <header>
          <h2>Recipes</h2>
          <button type="button" onClick={() => setOpen({ kind: 'recipe' })}>New recipe</button>
        </header>
        {recipes.data?.length === 0 && <p className="muted">Save a dish once, then log a portion of it whenever you eat it.</p>}
        <ul className="lines">
          {recipes.data?.map((r) => {
            const serving = scale(recipeTotal(r), 1 / r.servings);
            const portion = recipeToFood(r.id, r).portions[0]!;
            return (
              <li key={r.id}>
                <span>
                  {r.name}
                  <small>
                    {format(serving.kcal, 'kcal')} calories and {format(serving.protein, 'protein')} g protein a serving
                    {r.finishedWeight && ` (${Math.round(portion.qty)} g)`}, {plural(r.ingredients.length, 'ingredient')}
                  </small>
                </span>
                <button type="button" className="quiet" onClick={() => setOpen({ kind: 'recipe', edit: r })}>Edit</button>
                <button type="button" className="quiet" onClick={() => remove(`/recipes/${r.id}`, r.name)}>Delete</button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="card">
        <header>
          <h2>Custom foods</h2>
          <button type="button" onClick={() => setOpen({ kind: 'food' })}>New food</button>
        </header>
        {foods.data?.length === 0 && <p className="muted">Add foods the search doesn't have, or correct ones that don't match your label.</p>}
        <ul className="lines">
          {foods.data?.map((f) => (
            <li key={f.id}>
              <span>
                {f.name}
                <small>
                  {format(f.nutrients.kcal, 'kcal')} calories per {f.servingName}
                  {f.brand && ` · ${f.brand}`}{preparation(f) && ` · ${preparation(f)}`}{f.replaces && ' · Corrected'}
                </small>
              </span>
              <button type="button" className="quiet" onClick={() => setOpen({ kind: 'food', edit: f })}>Edit</button>
              <button type="button" className="quiet" onClick={() => remove(`/custom-foods/${f.id}`, f.name)}>Delete</button>
            </li>
          ))}
        </ul>
      </section>
      {open?.kind === 'food' && (
        <Dialog title={open.edit ? 'Edit food' : 'New food'} onClose={() => setOpen(undefined)}>
          <CustomFoodForm edit={open.edit} onSaved={done} onCancel={() => setOpen(undefined)} />
        </Dialog>
      )}
      {open?.kind === 'recipe' && (
        <Dialog title={open.edit ? 'Edit recipe' : 'New recipe'} wide onClose={() => setOpen(undefined)}>
          <RecipeForm edit={open.edit} autoBrands={autoBrands} onSaved={done} onCancel={() => setOpen(undefined)} />
        </Dialog>
      )}
    </>
  );
}
