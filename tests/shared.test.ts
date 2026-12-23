import { describe, expect, it } from 'vitest';
import { convert } from '../scripts/convert.ts';
import { periodOf, today, weekStart } from '../shared/dates.ts';
import { customToFood, nutrientsFor, recipeToFood, unitsFor, type Food } from '../shared/food.ts';
import { evaluate, evaluateWeek, goalFor, onTarget, type Goal } from '../shared/goals.ts';
import { groupKey, parseDescription } from '../shared/usda.ts';
import { USDA } from './fixtures.ts';

const foods = USDA.flatMap(convert);
const byId = (id: number) => foods.find((f) => f.ref === `usda:${id}`)!;

describe('amounts and units', () => {
  it('converts weights', () => {
    expect(nutrientsFor(byId(1), 200, 'g').protein).toBeCloseTo(45);
    expect(nutrientsFor(byId(1), 1, 'lb').kcal).toBeCloseTo(544.3, 1);
    expect(nutrientsFor(byId(1), 4, 'oz').kcal).toBeCloseTo(136.1, 1);
  });

  it("uses each food's own weight per cup", () => {
    expect(nutrientsFor(byId(5), 1, 'cup').kcal).toBeCloseTo(130 * 1.58);
    expect(nutrientsFor(byId(4), 1, 'cup').kcal).toBeCloseTo(365 * 1.85);
    expect(nutrientsFor(byId(7), 1, 'tbsp').kcal).toBeCloseTo(884 * 0.135, 1);
  });

  it('offers volume only when the weight of a volume is known', () => {
    const ids = (f: Food) => unitsFor(f).map((u) => u.id);
    expect(ids(byId(1))).not.toContain('cup');
    expect(ids(byId(2))).toContain('ml');
    expect(() => nutrientsFor(byId(1), 1, 'cup')).toThrow();
  });

  it('uses household portions', () => {
    const large = unitsFor(byId(6)).find((u) => u.label === 'large')!;
    expect(nutrientsFor(byId(6), 2, large.id).kcal).toBeCloseTo(143);
  });
});

describe('raw and cooked', () => {
  const parse = (d: string, c?: string) => parseDescription(d, c);

  it('groups every preparation of one food', () => {
    const names = [1, 2, 3].map((id) => groupKey(byId(id).name));
    expect(new Set(names).size).toBe(1);
    expect(groupKey(byId(4).name)).toBe(groupKey(byId(5).name));
    expect(groupKey(byId(8).name)).toBe(groupKey(byId(9).name));
    expect([1, 2, 3].map((id) => [byId(id).state, byId(id).method])).toEqual([
      ['raw', undefined],
      ['cooked', 'roasted'],
      ['cooked', 'fried'],
    ]);
  });

  it('reads the state from USDA wording', () => {
    expect(parse('Broccoli, cooked, boiled, drained, without salt')).toMatchObject({
      name: 'Broccoli',
      state: 'cooked',
      method: 'boiled, drained, without salt',
    });
    expect(parse('Pasta, dry, enriched', 'Cereal Grains and Pasta').state).toBe('raw');
    expect(parse('Milk, dry, nonfat', 'Dairy and Egg Products').state).toBe('na');
    expect(parse('Chicken breast, grilled, from raw').state).toBe('cooked');
    expect(parse('Beef, ground, uncooked').state).toBe('raw');
    expect(parse("Fish, cod, Atlantic, raw (Includes foods for USDA's Food Distribution Program)")).toMatchObject({
      name: 'Cod, Atlantic',
      state: 'raw',
    });
    expect(parse('Beans, black, mature seeds, canned', 'Legumes and Legume Products').state).toBe('na');
    expect(parse('Oil, olive, salad or cooking').state).toBe('na');
  });
});

describe('custom foods and recipes', () => {
  it('gives back exactly what the label says', () => {
    const bar = customToFood(1, {
      name: 'Bar', state: 'as_sold', servingName: 'bar', servingSize: 43, servingUnit: 'g',
      nutrients: { kcal: 190, protein: 7 },
    });
    expect(nutrientsFor(bar, 1, 'p0').kcal).toBeCloseTo(190, 10);
    expect(nutrientsFor(bar, 86, 'g').protein).toBeCloseTo(14, 10);
  });

  it('works by the serving when the weight is unknown', () => {
    const bowl = customToFood(2, {
      name: 'Bowl', state: 'na', servingName: 'bowl', servingUnit: 'g', nutrients: { kcal: 700 },
    });
    expect(unitsFor(bowl).map((u) => u.label)).toEqual(['bowl']);
    expect(nutrientsFor(bowl, 0.5, 'p0').kcal).toBe(350);
  });

  it('uses the finished weight, so water lost or gained in cooking is counted', () => {
    const recipe = { name: 'Rice', servings: 4, ingredients: [{ food: byId(4), amount: 200, unitId: 'g' }] };
    const cooked = recipeToFood(1, { ...recipe, finishedWeight: 600 });
    expect(nutrientsFor(cooked, 600, 'g').kcal).toBeCloseTo(730);
    expect(nutrientsFor(cooked, 1, 'p0').kcal).toBeCloseTo(182.5);
    expect(unitsFor(recipeToFood(1, recipe)).map((u) => u.label)).toEqual(['serving']);
  });
});

describe('dates', () => {
  it('finds periods', () => {
    expect(periodOf('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodOf('month', '2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(weekStart('2026-12-23')).toBe('2026-12-20');
  });

  it('changes day at local midnight', () => {
    expect(today(new Date(2026, 11, 23, 23, 59, 59))).toBe('2026-12-23');
    expect(today(new Date(2026, 11, 24, 0, 0, 0))).toBe('2026-12-24');
  });
});

describe('goals', () => {
  const daily: Goal = {
    id: 1, start: '2026-12-01', mode: 'daily', tolerance: 5,
    targets: { kcal: { amount: 2000, kind: 'limit' }, protein: { amount: 150, kind: 'minimum' } },
  };
  const weekly: Goal = {
    id: 2, start: '2026-12-13', mode: 'weekly', tolerance: 0, targets: { kcal: { amount: 14000, kind: 'limit' } },
  };

  it('allows the tolerance on both kinds of target', () => {
    const met = (kcal: number, protein: number) => evaluate(daily, { kcal, protein }).map((r) => r.onTarget);
    expect(met(2100, 142.5)).toEqual([true, true]);
    expect(met(2101, 142)).toEqual([false, false]);
    expect(met(1200, 200)).toEqual([true, true]);
  });

  it('uses the goal that starts later', () => {
    const goals = [daily, { ...weekly, end: '2026-12-19' }];
    expect(goalFor(goals, '2026-12-12')?.id).toBe(1);
    expect(goalFor(goals, '2026-12-15')?.id).toBe(2);
    expect(goalFor(goals, '2026-12-20')?.id).toBe(1);
    expect(goalFor(goals, '2026-11-30')).toBeUndefined();
  });

  it('lets a low day balance a high one in weekly goals', () => {
    const totals = { '2026-12-14': { kcal: 9000 }, '2026-12-15': { kcal: 5000 } };
    expect(evaluateWeek([weekly], weekly, '2026-12-14', totals)[0]).toMatchObject({ value: 14000, onTarget: true });
  });

  it('shrinks the target when a weekly goal starts midweek', () => {
    const midweek = { ...weekly, start: '2026-12-16' };
    const [r] = evaluateWeek([midweek], midweek, '2026-12-17', { '2026-12-14': { kcal: 9000 }, '2026-12-17': { kcal: 100 } });
    expect(r!.target.amount).toBeCloseTo(8000);
    expect(r!.value).toBe(100);
  });

  it('counts only finished days that have something logged', () => {
    const good = { kcal: 1900, protein: 160 };
    const totals = { '2026-12-01': good, '2026-12-02': { kcal: 2500, protein: 160 }, '2026-12-04': good };
    expect(onTarget([daily], totals, '2026-12-01', '2026-12-31', '2026-12-04').days).toEqual({ hit: 1, of: 2 });
  });

  it('counts a week once, after it ends', () => {
    const totals = { '2026-12-14': { kcal: 9000 }, '2026-12-21': { kcal: 100 } };
    const tally = onTarget([weekly], totals, '2026-12-01', '2026-12-31', '2026-12-23');
    expect(tally).toEqual({ days: { hit: 0, of: 0 }, weeks: { hit: 1, of: 1 } });
  });
});
