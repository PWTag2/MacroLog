import { beforeEach, describe, expect, it } from 'vitest';
import { convert } from '../scripts/convert.ts';
import { createApp } from '../server/app.ts';
import { brandedToFood } from '../server/branded.ts';
import { openDb } from '../server/db.ts';
import { Library } from '../server/library.ts';
import { USDA } from './fixtures.ts';

const library = new Library(USDA.flatMap(convert));
const PEANUT_BUTTER = {
  fdcId: 99,
  description: 'CREAMY PEANUT BUTTER',
  brandOwner: 'Acme Foods',
  servingSize: 32,
  servingSizeUnit: 'g',
  householdServingFullText: '2 Tbsp',
  labelNutrients: { calories: { value: 190 }, protein: { value: 7 }, carbohydrates: { value: 8 }, fat: { value: 16 } },
  foodNutrients: [
    { nutrient: { id: 1008, unitName: 'KCAL' }, amount: 594 },
    { nutrient: { id: 1003, unitName: 'G' }, amount: 21.9 },
  ],
};

let app: ReturnType<typeof createApp>;
let fdcCalls: string[];

function client() {
  let cookie = '';
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`http://localhost/api${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { host: 'localhost', cookie, ...headers },
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!;
    return { status: res.status, body: (await res.json()) as any };
  };
}

beforeEach(async () => {
  fdcCalls = [];
  app = createApp({
    db: await openDb(':memory:'),
    library,
    allowSignups: true,
    fetcher: (async (url: string) => {
      fdcCalls.push(url);
      return Response.json(PEANUT_BUTTER);
    }) as unknown as typeof fetch,
  });
});

async function signedIn(username = 'pat') {
  const call = client();
  expect((await call('POST', '/signup', { username, password: 'correct horse' })).status).toBe(200);
  return call;
}

describe('sign-in', () => {
  it('requires an account for everything else', async () => {
    const call = client();
    for (const path of ['/entries?day=2026-12-23', '/search?q=egg', '/goals', '/recent']) {
      expect((await call('GET', path)).status).toBe(401);
    }
  });

  it('checks passwords, then locks after ten misses', async () => {
    await signedIn();
    const call = client();
    expect((await call('POST', '/login', { username: 'PAT', password: 'correct horse' })).status).toBe(200);
    for (let i = 0; i < 10; i++) {
      expect((await call('POST', '/login', { username: 'pat', password: 'wrong' })).status).toBe(401);
    }
    expect((await call('POST', '/login', { username: 'pat', password: 'correct horse' })).status).toBe(429);
  });

  it('closes sign-ups after the first account by default', async () => {
    app = createApp({ db: await openDb(':memory:'), library });
    await signedIn();
    expect((await client()('POST', '/signup', { username: 'b', password: 'long enough' })).status).toBe(403);
  });

  it('signs out and blocks other sites', async () => {
    const call = await signedIn();
    expect((await call('POST', '/logout', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('POST', '/logout', {}, { origin: 'http://localhost' })).status).toBe(200);
    expect((await call('GET', '/goals')).status).toBe(401);
  });
});

describe('search', () => {
  it('returns one food with its raw and cooked versions', async () => {
    const { body } = await (await signedIn())('GET', '/search?q=chicken%20breasts');
    expect(body).toHaveLength(1);
    expect(body[0].variants.map((v: any) => v.state)).toEqual(['raw', 'cooked', 'cooked']);
  });

  it('understands plurals and cooking words', async () => {
    const call = await signedIn();
    expect((await call('GET', '/search?q=eggs')).body[0].name).toMatch(/^Egg/);
    expect((await call('GET', '/search?q=roasted%20chicken')).body).toHaveLength(1);
    expect((await call('GET', '/search?q=roasted')).body).toEqual([]);
    expect((await call('GET', '/search?q=zebra')).body).toEqual([]);
  });

  it('shows a corrected food once', async () => {
    const call = await signedIn();
    const fix = { name: 'Bananas', state: 'raw', servingName: 'banana', servingUnit: 'g', servingSize: 118, nutrients: { kcal: 100 }, replaces: 'usda:10' };
    const { body: saved } = await call('POST', '/custom-foods', fix);
    const { body } = await call('GET', '/search?q=banana');
    expect(body.map((g: any) => g.variants[0].ref)).toEqual([`custom:${saved.id}`]);
  });
});

describe('packaged foods', () => {
  it('returns the exact label numbers and remembers them', async () => {
    const call = await signedIn();
    const entry = { day: '2026-12-23', meal: 1, ref: 'brand:99', amount: 1, unit: 'p0' };
    const { body } = await call('POST', '/entries', entry);
    expect(body.nutrients.kcal).toBeCloseTo(190, 8);
    expect(body.nutrients.protein).toBeCloseTo(7, 8);
    expect(body.food).toMatchObject({ name: 'Creamy peanut butter', state: 'as_sold' });
    const tbsp = await call('POST', '/entries', { ...entry, unit: 'tbsp' });
    expect(tbsp.body.nutrients.kcal).toBeCloseTo(95, 6);
    expect(fdcCalls).toHaveLength(1);
  });
});

describe('package label data', () => {
  const label = (householdServingFullText: string, servingSize: number, servingSizeUnit = 'g') =>
    brandedToFood({ ...PEANUT_BUTTER, householdServingFullText, servingSize, servingSizeUnit });

  it('cleans up unit codes', () => {
    expect(label('1 ONZ', 28).portions[0]!.label).toBe('serving (1 oz)');
    expect(label('8 OZA', 240, 'ml')).toMatchObject({ basis: 'ml', portions: [{ label: 'serving (8 fl oz)', qty: 240 }] });
  });

  it('ignores impossible cup weights', () => {
    expect(label('1 cup', 2).density).toBeUndefined();
    expect(label('0.25 cup', 28).density?.gPerMl).toBeCloseTo(0.473, 2);
  });
});

describe('log', () => {
  const egg = { day: '2026-12-23', meal: 1, ref: 'usda:6', amount: 100, unit: 'g' };

  it('adds, edits, totals and deletes', async () => {
    const call = await signedIn();
    const { body: a } = await call('POST', '/entries', egg);
    await call('POST', '/entries', { ...egg, meal: 0 });
    await call('POST', '/entries', { ...egg, day: '2026-12-22' });
    const { body: edited } = await call('PUT', `/entries/${a.id}`, { amount: 200, unit: 'g', meal: 2 });
    expect(edited).toMatchObject({ meal: 2, nutrients: { kcal: 286 } });
    expect((await call('GET', '/entries?day=2026-12-23')).body).toHaveLength(2);
    const totals = (await call('GET', '/totals?from=2026-12-01&to=2026-12-31')).body;
    expect(totals['2026-12-23'].kcal).toBeCloseTo(429);
    expect(totals['2026-12-22'].kcal).toBeCloseTo(143);
    await call('DELETE', `/entries/${a.id}`);
    expect((await call('GET', '/entries?day=2026-12-23')).body).toHaveLength(1);
    expect((await call('GET', '/recent')).body).toHaveLength(1);
  });

  it('rejects bad input with a readable message', async () => {
    const call = await signedIn();
    expect(await call('POST', '/entries', { ...egg, amount: 0 })).toMatchObject({ status: 400 });
    expect(await call('POST', '/entries', { ...egg, day: '2026-02-30' })).toMatchObject({ status: 400 });
    expect(await call('POST', '/entries', { ...egg, unit: 'mile' })).toMatchObject({ status: 400 });
    expect(await call('POST', '/entries', { ...egg, ref: 'usda:404' })).toMatchObject({ status: 404 });
  });

  it("keeps each person's data apart", async () => {
    const pat = await signedIn('pat');
    const sam = await signedIn('sam');
    const { body } = await pat('POST', '/entries', egg);
    expect((await sam('GET', '/entries?day=2026-12-23')).body).toEqual([]);
    expect((await sam('PUT', `/entries/${body.id}`, { amount: 1, unit: 'g', meal: 1 })).status).toBe(404);
    await sam('DELETE', `/entries/${body.id}`);
    expect((await pat('GET', '/entries?day=2026-12-23')).body).toHaveLength(1);
  });
});

describe('recipes and custom foods', () => {
  it('logs a cooked portion of a recipe and leaves past entries alone', async () => {
    const call = await signedIn();
    const recipe = { name: 'Plain rice', servings: 4, finishedWeight: 600, ingredients: [{ ref: 'usda:4', amount: 200, unitId: 'g' }] };
    const { body: saved } = await call('POST', '/recipes', recipe);
    const log = { day: '2026-12-23', meal: 1, ref: `recipe:${saved.id}`, amount: 150, unit: 'g' };
    expect((await call('POST', '/entries', log)).body.nutrients.kcal).toBeCloseTo(182.5);
    await call('PUT', `/recipes/${saved.id}`, { ...recipe, finishedWeight: 300 });
    expect((await call('GET', '/entries?day=2026-12-23')).body[0].nutrients.kcal).toBeCloseTo(182.5);
    expect((await call('POST', '/entries', log)).body.nutrients.kcal).toBeCloseTo(365);
  });

  it('keeps an ingredient whose food was deleted', async () => {
    const call = await signedIn();
    const custom = { name: 'Sauce', state: 'na', servingName: 'jar', servingUnit: 'g', nutrients: { kcal: 80 } };
    const { body: sauce } = await call('POST', '/custom-foods', custom);
    const recipe = { name: 'Dinner', servings: 2, ingredients: [{ ref: `custom:${sauce.id}`, amount: 1, unitId: 'p0' }] };
    const { body: saved } = await call('POST', '/recipes', recipe);
    await call('DELETE', `/custom-foods/${sauce.id}`);
    expect((await call('PUT', `/recipes/${saved.id}`, { ...recipe, servings: 4 })).status).toBe(200);
  });
});

describe('goals', () => {
  it('saves a goal and checks it', async () => {
    const call = await signedIn();
    const goal = { start: '2026-12-01', mode: 'daily', tolerance: 5, targets: { kcal: { amount: 2000, kind: 'limit' } } };
    expect((await call('POST', '/goals', goal)).status).toBe(201);
    expect((await call('POST', '/goals', { ...goal, end: '2026-11-01' })).status).toBe(400);
    expect((await call('POST', '/goals', { ...goal, targets: {} })).status).toBe(400);
    expect((await call('GET', '/goals')).body).toHaveLength(1);
  });
});
