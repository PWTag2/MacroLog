import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Food } from '../shared/food.ts';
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
}

interface Indexed extends Group {
  words: string[];
}

/** Drops plural endings so "eggs" finds "egg" and "berries" finds "berry". */
const stem = (word: string) =>
  word.length > 4 && word.endsWith('ies') ? `${word.slice(0, -3)}y`
  : word.length > 4 && /(oes|shes|ches|sses|xes)$/.test(word) ? word.slice(0, -2)
  : word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1)
  : word;

const words = (text: string) => (text.toLowerCase().match(/[a-z0-9%]+/g) ?? []).map(stem);

/** Rarely what someone means when they type a plain food name. */
const UNUSUAL = /\b(babyfood|baby food|infant formula|alaska native|industrial|imitation|dehydrated|powder|flour|restaurant|fast foods?|navajo|snacks?|candies|glucose reduced|stabilized)\b/i;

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
        group = { name: food.name, source: 'usda', variants: [], words: words(food.name) };
        groups.set(key, group);
      }
      // The same preparation can appear in two USDA datasets. Foods are ordered best first, so keep the first.
      if (!group.variants.some((v) => v.state === food.state && v.method === food.method)) {
        group.variants.push({ ref: food.ref, state: food.state, method: food.method });
      }
    }
    this.groups = [...groups.values()];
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

  search(text: string, limit = 40): Group[] {
    const query = words(text);
    if (!query.length) return [];
    const asked = text.toLowerCase();
    return this.groups
      .flatMap((g) => {
        // "raw chicken breast" should still find the group whose name no longer says "raw".
        const extra = g.variants.flatMap((v) => [v.state, ...words(v.method ?? '')]);
        const base = score(query, { name: g.name, words: [...g.words, ...extra.filter((w) => query.includes(w))] });
        if (base === undefined) return [];
        const unusual = UNUSUAL.test(g.name) && !UNUSUAL.test(asked) ? 8 : 0;
        const hasStates = g.variants.length > 1 ? 1.5 : 0;
        return [{ g, s: base - unusual + hasStates }];
      })
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map(({ g: { words: _, ...group } }) => group);
  }
}

/** Search over the user's own foods and recipes: every word has to match. */
export function matches(text: string, food: Pick<Food, 'name' | 'brand'>): boolean {
  const have = words(`${food.name} ${food.brand ?? ''}`);
  return words(text).every((q) => have.some((w) => w.startsWith(q)));
}
