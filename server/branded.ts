import type { Food } from '../shared/food.ts';
import { densityFrom } from '../shared/food.ts';
import { MAIN, fromFdc, type NutrientKey } from '../shared/nutrients.ts';
import type { Db } from './db.ts';
import { words, type Group } from './library.ts';
import { Limiter } from './limits.ts';

const API = 'https://api.nal.usda.gov/fdc/v1';

const LIMIT = 30;

/** Searches are kept for a day, because everyone on the site shares USDA's 1,000 requests an hour. */
const KEEP_MS = 86_400_000;
const KEEP_MAX = 500;

export class FdcError extends Error {}

interface SearchFood {
  fdcId: number;
  description: string;
  brandOwner?: string;
  brandName?: string;
  gtinUpc?: string;
  packageWeight?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  foodNutrients: { nutrientId: number; unitName: string; value?: number }[];
}

interface DetailFood extends Omit<SearchFood, 'foodNutrients'> {
  foodNutrients: { nutrient: { id: number; unitName: string }; amount?: number }[];
  labelNutrients?: Record<string, { value?: number }>;
}

const LABEL: Record<string, NutrientKey> = {
  calories: 'kcal',
  protein: 'protein',
  carbohydrates: 'carbs',
  fat: 'fat',
  fiber: 'fiber',
  sugars: 'sugar',
  addedSugar: 'addedSugar',
  saturatedFat: 'satFat',
  transFat: 'transFat',
  cholesterol: 'cholesterol',
  sodium: 'sodium',
  potassium: 'potassium',
  calcium: 'calcium',
  iron: 'iron',
};

/** Brand data is often in capitals: "PEANUT BUTTER CUPS" reads better as "Peanut butter cups". */
export const tidy = (text: string) =>
  text === text.toUpperCase() ? text.charAt(0) + text.slice(1).toLowerCase() : text;

function describe(f: { description: string; brandOwner?: string; brandName?: string }) {
  const brand = f.brandName || f.brandOwner;
  return { name: tidy(f.description), brand: brand && tidy(brand) };
}

export function brandedToFood(f: DetailFood): Food {
  const basis = /^ml/i.test(f.servingSizeUnit ?? '') ? 'ml' : 'g';
  const nutrients = fromFdc(
    f.foodNutrients.map((n) => ({ id: n.nutrient.id, unit: n.nutrient.unitName, value: n.amount })),
  );
  const size = f.servingSize;
  // Label values are what's printed on the package. The per-100 values are derived from them and rounded.
  if (size) {
    for (const [name, key] of Object.entries(LABEL)) {
      const value = f.labelNutrients?.[name]?.value;
      if (typeof value === 'number') nutrients[key] = (value * 100) / size;
    }
  }
  const household = f.householdServingFullText
    ?.trim()
    .toLowerCase()
    .replace(/\bonz\b/, 'oz')
    .replace(/\boza\b/, 'fl oz')
    .replace(/\bgrm\b/, 'g');
  const portions = size ? [{ label: household ? `serving (${household})` : 'serving', qty: size }] : [];
  // "0.5 cup" or "2 tbsp" on a label also tells us how much a cup of it weighs.
  const measure = household?.match(/^([\d.]+)\s*(.+)$/);
  const measured =
    basis === 'g' && size && measure && +measure[1]! > 0
      ? densityFrom([{ label: measure[2]!, qty: size / +measure[1]! }])
      : undefined;
  // No food is this light or heavy, so the label data has a typo or describes the prepared food (a tea bag's "1 cup").
  const density = measured && measured.gPerMl > 0.02 && measured.gPerMl < 2 ? measured : undefined;
  return { ref: `brand:${f.fdcId}`, ...describe(f), state: 'as_sold', basis, nutrients, portions, density };
}

export class Branded {
  private searches = new Map<string, { groups: Group[]; until: number }>();
  /** Keeps one person from using up everyone's requests. */
  private requests = new Limiter(200, 60);

  constructor(
    private db: Db,
    private key: string,
    private fetcher: typeof fetch = fetch,
  ) {}

  private async call<T>(userId: number, path: string, init?: RequestInit): Promise<T> {
    if (this.requests.full(String(userId))) {
      throw new FdcError("You've looked up a lot of packaged foods this hour. Try again later. Basic foods still work.");
    }
    this.requests.add(String(userId));
    let res: Response;
    try {
      res = await this.fetcher(`${API}${path}`, {
        ...init,
        headers: { 'X-Api-Key': this.key, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new FdcError("Couldn't reach the USDA packaged food search. Check your connection and try again.");
    }
    if (res.status === 429) {
      throw new FdcError(
        this.key === 'DEMO_KEY'
          ? "The shared USDA demo key is out of searches for now. Add your own free key as FDC_API_KEY to fix this."
          : 'USDA allows 1,000 searches an hour and that limit is used up. Try again later.',
      );
    }
    if (res.status === 403) throw new FdcError('USDA rejected the FDC_API_KEY. Check that it was copied correctly.');
    if (!res.ok) throw new FdcError(`The USDA packaged food search failed (error ${res.status}). Try again.`);
    return (await res.json()) as T;
  }

  private async find(userId: number, query: string, requireAllWords: boolean, pageSize = LIMIT) {
    const { foods } = await this.call<{ foods: SearchFood[] }>(userId, '/foods/search', {
      method: 'POST',
      body: JSON.stringify({ query, dataType: ['Branded'], pageSize, requireAllWords }),
    });
    return foods;
  }

  async search(query: string, userId: number): Promise<Group[]> {
    const key = query.toLowerCase().replace(/\s+/g, ' ');
    const kept = this.searches.get(key);
    if (kept && kept.until > Date.now()) return kept.groups;
    const groups = await this.lookUp(query, userId);
    this.searches.delete(key);
    this.searches.set(key, { groups, until: Date.now() + KEEP_MS });
    if (this.searches.size > KEEP_MAX) this.searches.delete(this.searches.keys().next().value!);
    return groups;
  }

  private async lookUp(query: string, userId: number): Promise<Group[]> {
    const asked = words(query);
    let foods = await this.find(userId, query, true);
    if (foods.length === 0 && asked.length > 1) {
      // One word that isn't in USDA's entry would hide everything, so settle for the closest matches.
      // USDA ranks these poorly, so look through many and keep the best.
      foods = await this.find(userId, query, false, 200);
      const matched = (f: SearchFood) => {
        const have = words(`${f.description} ${f.brandName ?? ''} ${f.brandOwner ?? ''}`);
        return asked.filter((w) => have.includes(w)).length;
      };
      foods = foods.toSorted((a, b) => matched(b) - matched(a));
    }
    const seen = new Set<string>();
    const groups = foods.flatMap((f): Group[] => {
      const { name, brand } = describe(f);
      const nutrients = fromFdc(f.foodNutrients.map((n) => ({ id: n.nutrientId, unit: n.unitName, value: n.value })));
      // The same product is listed again for each package size.
      const id = `${name}|${brand}|${f.servingSize}|${nutrients.kcal}`;
      if (seen.has(id)) return [];
      seen.add(id);
      return [{
        name,
        brand,
        source: 'brand',
        variants: [{ ref: `brand:${f.fdcId}`, state: 'as_sold' }],
        incomplete: MAIN.some((k) => nutrients[k] === undefined),
      }];
    });
    return groups.slice(0, LIMIT).toSorted((a, b) => Number(a.incomplete) - Number(b.incomplete));
  }

  async get(ref: string, userId: number): Promise<Food | undefined> {
    const id = ref.match(/^brand:(\d+)$/)?.[1];
    if (!id) return undefined;
    const { rows } = await this.db.execute({ sql: 'select data from brand_cache where ref = ?', args: [ref] });
    if (rows[0]) return JSON.parse(String(rows[0].data));
    const food = brandedToFood(await this.call<DetailFood>(userId, `/food/${id}`));
    await this.db.execute({ sql: 'insert or replace into brand_cache values (?, ?)', args: [ref, JSON.stringify(food)] });
    return food;
  }
}
