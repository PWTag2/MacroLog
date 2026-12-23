import type { FdcFood } from '../scripts/convert.ts';

/** A handful of foods in USDA's download format. Numbers are rounded and only meant for tests. */
const food = (
  fdcId: number,
  description: string,
  [kcal, protein, carbs, fat]: [number, number, number, number],
  portions: [string, number][] = [],
  category = 'Other',
): FdcFood => ({
  fdcId,
  description,
  foodCategory: { description: category },
  foodNutrients: [
    { nutrient: { id: 1008, unitName: 'kcal' }, amount: kcal },
    { nutrient: { id: 1003, unitName: 'g' }, amount: protein },
    { nutrient: { id: 1005, unitName: 'g' }, amount: carbs },
    { nutrient: { id: 1004, unitName: 'g' }, amount: fat },
  ],
  foodPortions: portions.map(([modifier, gramWeight]) => ({
    amount: 1,
    modifier,
    gramWeight,
    measureUnit: { name: 'undetermined' },
  })),
});

export const USDA: FdcFood[] = [
  food(1, 'Chicken, broilers or fryers, breast, meat only, raw', [120, 22.5, 0, 2.6], [['oz', 28.35]], 'Poultry Products'),
  food(2, 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', [165, 31, 0, 3.6], [['cup, chopped or diced', 140]]),
  food(3, 'Chicken, broilers or fryers, breast, meat only, cooked, fried', [187, 33.4, 0.5, 4.7]),
  food(4, 'Rice, white, long-grain, regular, raw, enriched', [365, 7.1, 80, 0.7], [['cup', 185]], 'Cereal Grains and Pasta'),
  food(5, 'Rice, white, long-grain, regular, enriched, cooked', [130, 2.7, 28, 0.3], [['cup', 158]], 'Cereal Grains and Pasta'),
  food(6, 'Egg, whole, raw, fresh', [143, 12.6, 0.7, 9.5], [['large', 50], ['cup (4.86 large eggs)', 243]]),
  food(7, 'Oil, olive, salad or cooking', [884, 0, 0, 100], [['tablespoon', 13.5], ['cup', 216]]),
  food(8, 'Pasta, dry, enriched', [371, 13, 75, 1.5], [], 'Cereal Grains and Pasta'),
  food(9, 'Pasta, cooked, enriched, without added salt', [158, 5.8, 31, 0.9], [['cup spaghetti not packed', 124]], 'Cereal Grains and Pasta'),
  food(10, 'Bananas, raw', [89, 1.1, 22.8, 0.3], [['medium (7" to 7-7/8" long)', 118]]),
];
