import { scale, sum, type Nutrients } from './nutrients.ts';
import type { FoodType } from './types.ts';

/** How the food was when its nutrition numbers were measured. `na` means it makes no difference. */
export type State = 'raw' | 'cooked' | 'as_sold' | 'na';

export interface Portion {
  label: string;
  /** Size of one portion, in the food's basis unit. */
  qty: number;
}

export interface Food {
  /** usda:<fdcId>, brand:<fdcId>, custom:<id> or recipe:<id> */
  ref: string;
  name: string;
  brand?: string;
  state: State;
  /** Cooking details, such as "roasted" or "boiled, drained". */
  method?: string;
  /** Nutrients are per 100 g, per 100 ml, or per single serving. */
  basis: 'g' | 'ml' | 'serving';
  nutrients: Nutrients;
  portions: Portion[];
  density?: { gPerMl: number; from: string };
  /** An everyday food, which ranks first in search. */
  common?: boolean;
  type?: FoodType;
}

export interface Unit extends Portion {
  id: string;
}

const WEIGHT = { g: 1, oz: 28.349523125, lb: 453.59237, kg: 1000 };
const VOLUME = {
  ml: 1,
  tsp: 4.92892159375,
  tbsp: 14.78676478125,
  'fl oz': 29.5735295625,
  cup: 236.5882365,
  l: 1000,
};

/**
 * The units a food can be measured in. Volume needs a density for foods known by
 * weight (and weight for foods known by volume), so those units only appear when we have one.
 */
export function unitsFor(food: Food): Unit[] {
  const portions = food.portions.map((p, i) => ({ id: `p${i}`, ...p }));
  if (food.basis === 'serving') return portions.length ? portions : [{ id: 'serving', label: 'serving', qty: 1 }];

  const table = (sizes: Record<string, number>, factor: number) =>
    Object.entries(sizes).map(([id, size]) => ({ id, label: id, qty: size * factor }));
  const density = food.density?.gPerMl;
  if (food.basis === 'g') return [...table(WEIGHT, 1), ...(density ? table(VOLUME, density) : []), ...portions];
  return [...table(VOLUME, 1), ...(density ? table(WEIGHT, 1 / density) : []), ...portions];
}

export function nutrientsFor(food: Food, amount: number, unitId: string): Nutrients {
  const unit = unitsFor(food).find((u) => u.id === unitId);
  if (!unit) throw new Error(`${food.name} can't be measured in "${unitId}"`);
  return scale(food.nutrients, (amount * unit.qty) / (food.basis === 'serving' ? 1 : 100));
}

const VOLUME_WORDS: [RegExp, number][] = [
  [/^cups?\b/i, VOLUME.cup],
  [/^(tbsp|tablespoons?)\b/i, VOLUME.tbsp],
  [/^(tsp|teaspoons?)\b/i, VOLUME.tsp],
  [/^(fl oz|fluid ounces?)\b/i, VOLUME['fl oz']],
];

/** Works out grams per ml from a portion such as "cup, chopped" = 140 g. Plain and larger measures win. */
export function densityFrom(portions: Portion[]): Food['density'] {
  let best: { rank: number; density: NonNullable<Food['density']> } | undefined;
  for (const { label, qty } of portions) {
    const measure = VOLUME_WORDS.find(([word]) => word.test(label));
    if (!measure) continue;
    const plain = label.replace(measure[0], '').trim() === '';
    const rank = (plain ? 1000 : 0) + measure[1];
    if (!best || rank > best.rank) {
      best = { rank, density: { gPerMl: qty / measure[1], from: `1 ${label} = ${+qty.toFixed(1)} g` } };
    }
  }
  return best?.density;
}

/** What the user types to add or correct a food. Nutrients are per serving, as on a label. */
export interface CustomFood {
  name: string;
  brand?: string;
  state: State;
  servingName: string;
  /** Leave out when the serving's weight or volume isn't known. */
  servingSize?: number;
  servingUnit: 'g' | 'ml';
  gramsPerCup?: number;
  nutrients: Nutrients;
  /** The food this one corrects, if any. */
  replaces?: string;
}

export function customToFood(id: number, c: CustomFood): Food {
  const base = { ref: `custom:${id}`, name: c.name, brand: c.brand || undefined, state: c.state };
  if (!c.servingSize) {
    return { ...base, basis: 'serving', nutrients: c.nutrients, portions: [{ label: c.servingName, qty: 1 }] };
  }
  return {
    ...base,
    basis: c.servingUnit,
    nutrients: scale(c.nutrients, 100 / c.servingSize),
    portions: [{ label: c.servingName, qty: c.servingSize }],
    density: c.gramsPerCup
      ? { gPerMl: c.gramsPerCup / VOLUME.cup, from: `1 cup = ${c.gramsPerCup} g` }
      : undefined,
  };
}

export interface Ingredient {
  food: Food;
  amount: number;
  unitId: string;
}

export interface Recipe {
  name: string;
  ingredients: Ingredient[];
  servings: number;
  /** Grams of the finished dish. Without it only servings can be logged. */
  finishedWeight?: number;
}

export const recipeTotal = (r: Pick<Recipe, 'ingredients'>): Nutrients =>
  sum(r.ingredients.map((i) => nutrientsFor(i.food, i.amount, i.unitId)));

export function recipeToFood(id: number, r: Recipe): Food {
  const total = recipeTotal(r);
  const base = { ref: `recipe:${id}`, name: r.name, state: 'na' as const };
  if (!r.finishedWeight) {
    return { ...base, basis: 'serving', nutrients: scale(total, 1 / r.servings), portions: [{ label: 'serving', qty: 1 }] };
  }
  return {
    ...base,
    basis: 'g',
    nutrients: scale(total, 100 / r.finishedWeight),
    portions: [{ label: 'serving', qty: r.finishedWeight / r.servings }],
  };
}

export const STATE_LABEL: Record<State, string> = { raw: 'Raw', cooked: 'Cooked', as_sold: 'As sold', na: '' };
