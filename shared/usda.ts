import type { State } from './food.ts';

const COOKED =
  /\b(cooked|roasted|boiled|broiled|braised|baked|grilled|fried|stewed|steamed|microwaved|simmered|poached|scrambled|toasted|pan-browned|sauteed|sautéed|barbecued|rotisserie|heated)\b/i;
const RAW = /\b(raw|uncooked|unprepared|unheated)\b/i;
/** "Dry" means uncooked for pasta, grains and beans, but not for things like dry milk. */
const DRY = /^dry$/i;
const DRY_CATEGORY = /cereal|pasta|legumes/i;
/** Notes that say nothing useful about the food itself. */
const NOISE = / ?\(Includes foods for USDA's Food Distribution Program\)|, mature seeds\b/gi;
/** Words that go with a cooking state and shouldn't split one food into several. */
const DETAIL = /^(fresh|drained|drained solids|with(out)? (added )?salt( added)?|dry heat|moist heat|patty|patties|crumbles|loaf|from (raw|fresh|frozen|pre-cooked|canned).*)$/i;

/**
 * Splits a USDA description into the food and how it was prepared, so that
 * "Broccoli, raw" and "Broccoli, cooked, boiled, drained" become one food with two states.
 */
export function parseDescription(description: string, category = ''): { name: string; state: State; method?: string } {
  const name: string[] = [];
  const method: string[] = [];
  const details: string[] = [];
  let state: State = 'na';
  description
    .replace(NOISE, '')
    .replace(/\bNFS\b/, 'any kind')
    // "Fish, tuna, yellowfin" reads better, and searches better, as "Tuna, yellowfin".
    .replace(/^(Fish|Nuts|Crustaceans|Mollusks|Seeds), (.)/i, (_, _group, first: string) => first.toUpperCase())
    .split(/,(?![^(]*\))/)
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part, i) => {
      if (i > 0 && DETAIL.test(part)) details.push(part);
      else if (i > 0 && RAW.test(part)) state = 'raw';
      else if (i > 0 && COOKED.test(part)) {
        state = 'cooked';
        method.push(part);
      } else if (i > 0 && DRY.test(part) && DRY_CATEGORY.test(category)) {
        if (state === 'na') state = 'raw';
      } else name.push(part);
    });
  if (state === 'na') {
    // "Scrambled eggs" and the like carry their cooking in the name itself.
    if (COOKED.test(name[0] ?? '')) state = 'cooked';
    return { name: [...name, ...details].join(', '), state };
  }
  const specific = method.map((m) => m.replace(/^cooked\b[ ,]*/i, '')).filter(Boolean);
  const label = [...specific, ...details].join(', ');
  return { name: name.join(', '), state, method: label || undefined };
}

/** Same food, whatever order USDA listed its qualifiers in. */
export const groupKey = (name: string) => name.toLowerCase().split(', ').sort().join('|');
