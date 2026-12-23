/** Every nutrient the app tracks. `fdc` lists USDA nutrient ids, most preferred first. */
export const NUTRIENTS = [
  { key: 'kcal', label: 'Calories', unit: 'kcal', fdc: [1008, 2048, 2047] },
  { key: 'protein', label: 'Protein', unit: 'g', fdc: [1003] },
  { key: 'carbs', label: 'Carbs', unit: 'g', fdc: [1005] },
  { key: 'fat', label: 'Fat', unit: 'g', fdc: [1004] },
  { key: 'fiber', label: 'Fiber', unit: 'g', fdc: [1079] },
  { key: 'sugar', label: 'Sugar', unit: 'g', fdc: [2000, 1063] },
  { key: 'addedSugar', label: 'Added sugar', unit: 'g', fdc: [1235] },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', fdc: [1258] },
  { key: 'transFat', label: 'Trans fat', unit: 'g', fdc: [1257] },
  { key: 'monoFat', label: 'Monounsaturated fat', unit: 'g', fdc: [1292] },
  { key: 'polyFat', label: 'Polyunsaturated fat', unit: 'g', fdc: [1293] },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg', fdc: [1253] },
  { key: 'sodium', label: 'Sodium', unit: 'mg', fdc: [1093] },
  { key: 'potassium', label: 'Potassium', unit: 'mg', fdc: [1092] },
  { key: 'calcium', label: 'Calcium', unit: 'mg', fdc: [1087] },
  { key: 'iron', label: 'Iron', unit: 'mg', fdc: [1089] },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', fdc: [1090] },
  { key: 'phosphorus', label: 'Phosphorus', unit: 'mg', fdc: [1091] },
  { key: 'zinc', label: 'Zinc', unit: 'mg', fdc: [1095] },
  { key: 'selenium', label: 'Selenium', unit: 'µg', fdc: [1103] },
  { key: 'vitaminA', label: 'Vitamin A', unit: 'µg', fdc: [1106] },
  { key: 'vitaminC', label: 'Vitamin C', unit: 'mg', fdc: [1162] },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'µg', fdc: [1114] },
  { key: 'vitaminE', label: 'Vitamin E', unit: 'mg', fdc: [1109] },
  { key: 'vitaminK', label: 'Vitamin K', unit: 'µg', fdc: [1185] },
  { key: 'vitaminB6', label: 'Vitamin B6', unit: 'mg', fdc: [1175] },
  { key: 'folate', label: 'Folate', unit: 'µg', fdc: [1177] },
  { key: 'vitaminB12', label: 'Vitamin B12', unit: 'µg', fdc: [1178] },
  { key: 'caffeine', label: 'Caffeine', unit: 'mg', fdc: [1057] },
  { key: 'alcohol', label: 'Alcohol', unit: 'g', fdc: [1018] },
] as const;

export type NutrientKey = (typeof NUTRIENTS)[number]['key'];
/** A missing key means "no data", which is different from zero. */
export type Nutrients = Partial<Record<NutrientKey, number>>;

export const MAIN: NutrientKey[] = ['kcal', 'protein', 'carbs', 'fat'];
export const NUTRIENT = Object.fromEntries(NUTRIENTS.map((n) => [n.key, n])) as Record<
  NutrientKey,
  (typeof NUTRIENTS)[number]
>;

export function isNutrientKey(key: string): key is NutrientKey {
  return key in NUTRIENT;
}

export function scale(n: Nutrients, factor: number): Nutrients {
  return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v * factor]));
}

export function sum(list: Nutrients[]): Nutrients {
  const total: Nutrients = {};
  for (const n of list) {
    for (const [k, v] of Object.entries(n) as [NutrientKey, number][]) total[k] = (total[k] ?? 0) + v;
  }
  return total;
}

/** Reads USDA nutrient rows ({id, unit, value}) into our keys. */
export function fromFdc(rows: { id: number; unit?: string; value?: number | null }[]): Nutrients {
  const byId = new Map(rows.filter((r) => typeof r.value === 'number').map((r) => [r.id, r]));
  const out: Nutrients = {};
  for (const { key, fdc } of NUTRIENTS) {
    const row = fdc.map((id) => byId.get(id)).find((r) => r !== undefined);
    if (row) out[key] = row.value!;
  }
  // Packaged foods report vitamin D in IU (nutrient 1110). 1 IU is 0.025 µg.
  const vitaminDIu = byId.get(1110);
  if (out.vitaminD === undefined && vitaminDIu) out.vitaminD = vitaminDIu.value! * 0.025;
  return out;
}

export function format(value: number | undefined, key: NutrientKey): string {
  if (value === undefined) return '–';
  const digits = key === 'kcal' || Math.abs(value) >= 100 ? 0 : Math.abs(value) < 1 ? 2 : 1;
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}
