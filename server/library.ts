import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Food } from '../shared/food.ts';
import type { FoodType } from '../shared/types.ts';
import { groupKey } from '../shared/usda.ts';

export interface Variant {
  ref: string;
  state: Food['state'];
  method?: string;
}

/** One food in the results list, with the raw and cooked versions we have numbers for. */
export interface Group {
  name: string;
  brand?: string;
  source: 'usda' | 'brand' | 'custom' | 'recipe';
  variants: Variant[];
  /** The source is missing calories, protein, carbs or fat, so logging it would undercount. */
  incomplete?: boolean;
}

interface Indexed extends Group {
  words: string[];
  common: boolean;
  type?: FoodType;
}

/** Drops plural endings so "eggs" finds "egg" and "berries" finds "berry". */
const stem = (word: string) =>
  word.length > 4 && word.endsWith('ies') ? `${word.slice(0, -3)}y`
  : word.length > 4 && /(oes|shes|ches|sses|xes)$/.test(word) ? word.slice(0, -2)
  : word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1)
  : word;

export const words = (text: string) => (text.toLowerCase().match(/[a-z0-9%]+/g) ?? []).map(stem);

/** Rarely what someone means when they type a plain food name. */
const UNUSUAL = /\b(babyfood|baby food|infant formula|alaska native|industrial|imitation|dehydrated|powder|flour|restaurant|fast foods?|navajo|snacks?|candies|glucose reduced|stabilized)\b/i;
/** Processed versions, which should come after the plain food. */
const PROCESSED = /\b(breaded|tenders|nuggets|coated|batter|roll|rolls)\b/i;

/** Higher is better; undefined means no match. */
function score(query: string[], item: { name: string; words: string[] }): number | undefined {
  let total = 0;
  for (const q of query) {
    const at = item.words.findIndex((w) => w === q);
    const prefix = at >= 0 ? at : item.words.findIndex((w) => w.startsWith(q));
    if (prefix < 0) return undefined;
    total += (at >= 0 ? 12 : 5) - Math.min(prefix, 8);
  }
  return total - item.words.length * 0.6;
}

/** Raw first, then the plainest version, so the default choice has nothing added to it. */
function plainness({ state, method = '' }: Variant): number {
  const added = /with (added )?salt|with (oil|butter)|honey/i.test(method) ? 2 : /fried/i.test(method) ? 1 : 0;
  return ['raw', 'na', 'cooked', 'as_sold'].indexOf(state) * 10 + added;
}

const strip = ({ name, source, variants }: Indexed): Group => ({ name, source, variants });

export class Library {
  private foods = new Map<string, Food>();
  private groups: Indexed[] = [];

  constructor(foods: Food[]) {
    const groups = new Map<string, Indexed>();
    for (const food of foods) {
      this.foods.set(food.ref, food);
      const key = groupKey(food.name);
      let group = groups.get(key);
      if (!group) {
        group = { name: food.name, source: 'usda', variants: [], words: words(food.name), common: !!food.common, type: food.type };
        groups.set(key, group);
      }
      // The same preparation can appear in two USDA datasets. Foods are ordered best first, so keep the first.
      if (!group.variants.some((v) => v.state === food.state && v.method === food.method)) {
        group.variants.push({ ref: food.ref, state: food.state, method: food.method });
      }
    }
    this.groups = [...groups.values()];
    for (const g of this.groups) g.variants.sort((a, b) => plainness(a) - plainness(b));
  }

  static load(path: string): Library {
    if (!existsSync(path)) {
      console.warn(`No food data at ${path}. Run "npm run foods" to build it.`);
      return new Library([]);
    }
    return new Library(JSON.parse(gunzipSync(readFileSync(path)).toString()));
  }

  get size() {
    return this.foods.size;
  }

  get(ref: string): Food | undefined {
    return this.foods.get(ref);
  }

  /** Foods of one type: everyday ones first, then the plainest names. */
  browse(type: FoodType, limit = 60): Group[] {
    const rank = (g: Indexed) =>
      g.common ? 0 : g.words.length + (UNUSUAL.test(g.name) || PROCESSED.test(g.name) ? 50 : 0);
    return this.groups
      .filter((g) => g.type === type)
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .slice(0, limit)
      .map(strip);
  }

  search(text: string, limit = 40): Group[] {
    const query = words(text);
    if (!query.length) return [];
    const asked = text.toLowerCase();
    return this.groups
      .flatMap((g) => {
        if (!query.some((q) => g.words.some((w) => w.startsWith(q)))) return [];
        // "raw chicken breast" should still find the group whose name no longer says "raw".
        const extra = g.variants.flatMap((v) => [v.state, ...words(v.method ?? '')]);
        const base = score(query, { name: g.name, words: [...g.words, ...extra.filter((w) => query.includes(w))] });
        if (base === undefined) return [];
        const unusual = UNUSUAL.test(g.name) && !UNUSUAL.test(asked) ? 8 : 0;
        const processed = PROCESSED.test(g.name) && !PROCESSED.test(asked) ? 4 : 0;
        return [{ g, s: base - unusual - processed + (g.common ? 10 : 0) + (g.variants.length > 1 ? 1.5 : 0) }];
      })
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map(({ g }) => strip(g));
  }
}

/** Search over the user's own foods and recipes: every word has to match. */
export function matches(text: string, food: Pick<Food, 'name' | 'brand'>): boolean {
  const have = words(`${food.name} ${food.brand ?? ''}`);
  return words(text).every((q) => have.some((w) => w.startsWith(q)));
}
