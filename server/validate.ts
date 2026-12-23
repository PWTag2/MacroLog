import { HTTPException } from 'hono/http-exception';
import { isDay } from '../shared/dates.ts';
import type { CustomFood, State } from '../shared/food.ts';
import type { Goal } from '../shared/goals.ts';
import { isNutrientKey, type NutrientKey, type Nutrients } from '../shared/nutrients.ts';

type Body = Record<string, unknown>;

export function bad(message: string): never {
  throw new HTTPException(400, { message });
}

export function text(value: unknown, what: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim()) bad(`Enter ${what}.`);
  if (value.length > max) bad(`Keep ${what} under ${max} characters.`);
  return value.trim();
}

export function positive(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1e6) {
    bad(`Enter ${what} as a number above zero.`);
  }
  return value;
}

export function day(value: unknown): string {
  if (!isDay(value)) bad('That date is not valid.');
  return value;
}

export function meal(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 50) bad('Choose a meal or snacks.');
  return value;
}

const list = (value: unknown): value is Body => typeof value === 'object' && value !== null && !Array.isArray(value);

export function customFood(body: Body): CustomFood {
  const nutrients: Nutrients = {};
  if (!list(body.nutrients)) bad('Enter the nutrition numbers.');
  for (const [key, value] of Object.entries(body.nutrients)) {
    if (!isNutrientKey(key)) bad(`Unknown nutrient "${key}".`);
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) bad('Nutrition numbers must be zero or more.');
    nutrients[key] = value;
  }
  if (nutrients.kcal === undefined) bad('Enter the calories.');
  if (!['raw', 'cooked', 'as_sold', 'na'].includes(body.state as string)) bad('Choose raw, cooked or as sold.');
  return {
    name: text(body.name, 'a name'),
    brand: body.brand ? text(body.brand, 'the brand') : undefined,
    state: body.state as State,
    servingName: text(body.servingName, 'a serving name', 60),
    servingSize: body.servingSize ? positive(body.servingSize, 'the serving size') : undefined,
    servingUnit: body.servingUnit === 'ml' ? 'ml' : 'g',
    gramsPerCup: body.gramsPerCup ? positive(body.gramsPerCup, 'the weight of a cup') : undefined,
    nutrients,
    replaces: body.replaces ? text(body.replaces, 'the food to correct') : undefined,
  };
}

export function goal(body: Body): Omit<Goal, 'id'> {
  const start = day(body.start);
  const end = body.end ? day(body.end) : undefined;
  if (end && end < start) bad('The end date is before the start date.');
  if (body.mode !== 'daily' && body.mode !== 'weekly') bad('Choose daily or weekly.');
  const { tolerance } = body;
  if (typeof tolerance !== 'number' || !(tolerance >= 0 && tolerance <= 50)) bad('Tolerance must be from 0 to 50 percent.');
  if (!list(body.targets) || !Object.keys(body.targets).length) bad('Set at least one target.');
  const targets: Goal['targets'] = {};
  for (const [key, t] of Object.entries(body.targets)) {
    if (!isNutrientKey(key) || !list(t)) bad('That target is not valid.');
    if (t.kind !== 'limit' && t.kind !== 'minimum') bad('Choose limit or minimum for each target.');
    targets[key as NutrientKey] = { amount: positive(t.amount, 'each target'), kind: t.kind };
  }
  return { start, end, mode: body.mode, tolerance, targets };
}
