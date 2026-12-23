import { densityFrom, type Food, type Portion } from '../shared/food.ts';
import { fromFdc } from '../shared/nutrients.ts';
import { foodType } from '../shared/types.ts';
import { parseDescription } from '../shared/usda.ts';

export interface FdcFood {
  fdcId: number;
  description: string;
  foodCategory?: { description: string };
  /** Survey foods use this instead of foodCategory. */
  wweiaFoodCategory?: { wweiaFoodCategoryDescription: string };
  foodNutrients: { nutrient: { id: number; unitName: string }; amount?: number }[];
  foodPortions?: {
    amount?: number;
    modifier?: string;
    portionDescription?: string;
    gramWeight: number;
    measureUnit?: { name: string };
  }[];
}

function toPortion(p: NonNullable<FdcFood['foodPortions']>[number]): Portion | undefined {
  // Survey foods describe a portion in words ("1 cup, cooked") and use codes as modifiers.
  const described = p.portionDescription?.match(/^([\d.]+) (.+)$/);
  if (p.portionDescription) {
    if (!described || /not specified/i.test(p.portionDescription)) return undefined;
    return { label: described[2]!, qty: p.gramWeight / +described[1]! };
  }
  const unit = p.measureUnit?.name === 'undetermined' ? undefined : p.measureUnit?.name;
  const label = [unit, p.modifier].filter(Boolean).join(', ');
  return label ? { label, qty: p.gramWeight / (p.amount || 1) } : undefined;
}

export function convert(f: FdcFood): Food[] {
  const category = f.foodCategory?.description ?? f.wweiaFoodCategory?.wweiaFoodCategoryDescription ?? '';
  const nutrients = fromFdc(
    f.foodNutrients.map((n) => ({ id: n.nutrient.id, unit: n.nutrient.unitName, value: n.amount })),
  );
  // A few lab samples have no energy value, so they can't be logged.
  if (nutrients.kcal === undefined || nutrients.protein === undefined) return [];
  const portions = (f.foodPortions ?? [])
    .map(toPortion)
    .filter((p): p is Portion => !!p && p.qty > 0 && !/^(oz|lb|g|gram|RACC)\b/i.test(p.label))
    .filter((p, i, list) => list.findIndex((q) => q.label === p.label) === i)
    .map((p) => ({ label: p.label, qty: +p.qty.toFixed(2) }));
  return [
    {
      ref: `usda:${f.fdcId}`,
      ...parseDescription(f.description, category),
      type: foodType(category),
      basis: 'g',
      nutrients,
      portions,
      density: densityFrom(portions),
    },
  ];
}
