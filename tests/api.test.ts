import { createClient } from '@libsql/client';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

type Call = ReturnType<typeof client>;
const newMeal = async (call: Call, day = '2026-12-23', kind = 'meal'): Promise<number> =>
  (await call('POST', '/meals', { day, kind })).body.id;

async function signedIn(username = 'pat') {
  const call = client();
  expect((await call('POST', '/signup', { username, password: 'correct horse' })).status).toBe(200);
  return call;
}

describe('sign-in', () => {
  it('requires an account for everything else', async () => {
    const call = client();
    for (const path of ['/meals?day=2026-12-23', '/search?q=egg', '/goals', '/recent']) {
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

describe('a public site', () => {
  const from = (ip: string) => ({ 'x-test-ip': ip });
  const login = (username: string, password: string, ip: string) =>
    client()('POST', '/login', { username, password }, from(ip));

  beforeEach(async () => {
    app = createApp({ db: await openDb(':memory:'), library, allowSignups: true, clientIp: (c) => c.req.header('x-test-ip') ?? 'home' });
  });

  it('does not let a stranger lock someone out', async () => {
    await signedIn('pat');
    for (let i = 0; i < 10; i++) await login('pat', 'wrong', '6.6.6.6');
    expect((await login('pat', 'correct horse', '6.6.6.6')).status).toBe(429);
    expect((await login('pat', 'correct horse', '1.1.1.1')).status).toBe(200);
  });

  it('counts guesses that arrive at the same moment', async () => {
    await signedIn('pat');
    const all = await Promise.all(Array.from({ length: 30 }, () => login('pat', 'wrong', '6.6.6.6')));
    expect(all.filter((r) => r.status === 401)).toHaveLength(10);
  });

  it('limits new accounts from one address, and refuses a taken name', async () => {
    const join = (username: string, ip: string) =>
      client()('POST', '/signup', { username, password: 'correct horse' }, from(ip));
    for (let i = 0; i < 10; i++) expect((await join(`user${i}`, '6.6.6.6')).status).toBe(200);
    expect((await join('user10', '6.6.6.6')).status).toBe(429);
    expect(await join('USER1', '1.1.1.1')).toMatchObject({ status: 400, body: { error: 'That username is taken.' } });
  });

  it('refuses oversized requests', async () => {
    expect((await client()('POST', '/login', { username: 'x'.repeat(200_000) })).status).toBe(413);
  });

  it('changes a password and signs out other devices', async () => {
    const laptop = await signedIn('pat');
    const phone = client();
    await phone('POST', '/login', { username: 'pat', password: 'correct horse' });
    const change = (current: string) => laptop('PUT', '/account/password', { current, password: 'battery staple' });
    expect((await change('wrong')).status).toBe(400);
    expect((await change('correct horse')).status).toBe(200);
    expect((await laptop('GET', '/goals')).status).toBe(200);
    expect((await phone('GET', '/goals')).status).toBe(401);
    expect((await login('pat', 'battery staple', 'home')).status).toBe(200);
  });

  it('deletes one account and leaves the others', async () => {
    const [pat, sam] = [await signedIn('pat'), await signedIn('sam')];
    for (const call of [pat, sam]) {
      await call('POST', '/entries', { mealId: await newMeal(call), ref: 'usda:6', amount: 100, unit: 'g' });
    }
    expect((await pat('DELETE', '/account', { password: 'wrong' })).status).toBe(400);
    expect((await pat('DELETE', '/account', { password: 'correct horse' })).status).toBe(200);
    expect((await pat('GET', '/goals')).status).toBe(401);
    expect((await sam('GET', '/recent')).body).toHaveLength(1);
    const again = await signedIn('pat');
    expect((await again('GET', '/recent')).body).toEqual([]);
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

  it('browses by type', async () => {
    const call = await signedIn();
    expect((await call('GET', '/browse/meat')).body.map((g: any) => g.name)).toEqual(['Chicken, broilers or fryers, breast, meat only']);
    expect((await call('GET', '/browse/candy')).status).toBe(404);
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
    const entry = { mealId: await newMeal(call), ref: 'brand:99', amount: 1, unit: 'p0' };
    const { body } = await call('POST', '/entries', entry);
    expect(body.nutrients.kcal).toBeCloseTo(190, 8);
    expect(body.nutrients.protein).toBeCloseTo(7, 8);
    expect(body.food).toMatchObject({ name: 'Creamy peanut butter', state: 'as_sold' });
    const tbsp = await call('POST', '/entries', { ...entry, unit: 'tbsp' });
    expect(tbsp.body.nutrients.kcal).toBeCloseTo(95, 6);
    expect(fdcCalls).toHaveLength(1);
  });
});

describe('packaged food search', () => {
  const NUTRIENTS = [1008, 1003, 1005, 1004].map((nutrientId) => ({ nutrientId, unitName: nutrientId === 1008 ? 'KCAL' : 'G', value: 5 }));
  const hit = (fdcId: number, description: string, foodNutrients = NUTRIENTS) => ({ fdcId, description, brandName: 'QUEST', foodNutrients });
  let asked: any[];
  const search = async (reply: (body: any) => unknown[], q: string) => {
    asked = [];
    app = createApp({
      db: await openDb(':memory:'),
      library,
      allowSignups: true,
      fetcher: (async (_: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        asked.push(body);
        return Response.json({ foods: reply(body) });
      }) as unknown as typeof fetch,
    });
    const call = await signedIn();
    return (await call('GET', `/search/brands?q=${encodeURIComponent(q)}`)).body.map((g: any) => [g.name, g.incomplete]);
  };

  it('puts foods with missing numbers last and marks them', async () => {
    const found = await search(() => [hit(1, 'SODIUM ONLY', []), hit(2, 'NO FAT', NUTRIENTS.slice(0, 3)), hit(3, 'COMPLETE')], 'quest');
    expect(found).toEqual([['Complete', false], ['Sodium only', true], ['No fat', true]]);
    expect(asked).toHaveLength(1);
  });

  it('remembers a search, so asking again uses no USDA request', async () => {
    await search(() => [hit(1, 'COOKIE BAR')], 'quest bar');
    const other = await signedIn('sam');
    expect((await other('GET', '/search/brands?q=Quest%20%20Bar')).body).toHaveLength(1);
    expect(asked).toHaveLength(1);
  });

  it('falls back to the closest matches when no food has every word', async () => {
    const found = await search((b) => (b.requireAllWords ? [] : [hit(1, 'CHIPS'), hit(2, 'COOKIE BAR')]), 'quest protein bar');
    expect(found.map(([name]: any) => name)).toEqual(['Cookie bar', 'Chips']);
    expect(asked.map((b) => b.requireAllWords)).toEqual([true, false]);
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
  const egg = { ref: 'usda:6', amount: 100, unit: 'g' };
  const dayOf = async (call: Call, day = '2026-12-23') => (await call('GET', `/meals?day=${day}`)).body;

  it('starts blank and numbers meals and snacks separately, in the order added', async () => {
    const call = await signedIn();
    expect(await dayOf(call)).toEqual([]);
    for (const kind of ['meal', 'snack', 'meal']) await newMeal(call, '2026-12-23', kind);
    const names = async () => (await dayOf(call)).map((m: any) => `${m.kind} ${m.number}`);
    expect(await names()).toEqual(['meal 1', 'snack 1', 'meal 2']);
    await call('DELETE', `/meals/${(await dayOf(call))[0].id}`);
    expect(await names()).toEqual(['snack 1', 'meal 1']);
    expect(await dayOf(call, '2026-12-24')).toEqual([]);
  });

  it('adds, edits, moves, totals and deletes', async () => {
    const call = await signedIn();
    const [meal, snack, yesterday] = [await newMeal(call), await newMeal(call, undefined, 'snack'), await newMeal(call, '2026-12-22')];
    const { body: a } = await call('POST', '/entries', { ...egg, mealId: meal });
    await call('POST', '/entries', { ...egg, mealId: snack });
    await call('POST', '/entries', { ...egg, mealId: yesterday });
    const { body: edited } = await call('PUT', `/entries/${a.id}`, { amount: 200, unit: 'g', mealId: snack });
    expect(edited).toMatchObject({ mealId: snack, nutrients: { kcal: 286 } });
    expect((await dayOf(call)).map((m: any) => m.entries.length)).toEqual([0, 2]);
    const totals = (await call('GET', '/totals?from=2026-12-01&to=2026-12-31')).body;
    expect(totals['2026-12-23'].kcal).toBeCloseTo(429);
    expect(totals['2026-12-22'].kcal).toBeCloseTo(143);
    await call('DELETE', `/entries/${a.id}`);
    expect((await dayOf(call))[1].entries).toHaveLength(1);
    expect((await call('GET', '/recent')).body).toHaveLength(1);
    await call('DELETE', `/meals/${snack}`);
    expect((await call('GET', '/totals?from=2026-12-23&to=2026-12-23')).body).toEqual({});
  });

  it('rejects bad input with a readable message', async () => {
    const call = await signedIn();
    const mealId = await newMeal(call);
    expect(await call('POST', '/entries', { ...egg, mealId, amount: 0 })).toMatchObject({ status: 400 });
    expect(await call('POST', '/entries', { ...egg, mealId, unit: 'mile' })).toMatchObject({ status: 400 });
    expect(await call('POST', '/entries', { ...egg, mealId, ref: 'usda:404' })).toMatchObject({ status: 404 });
    expect(await call('POST', '/entries', { ...egg, mealId: 999 })).toMatchObject({ status: 404 });
    expect(await call('POST', '/meals', { day: '2026-02-30', kind: 'meal' })).toMatchObject({ status: 400 });
  });

  it("keeps each person's data apart", async () => {
    const pat = await signedIn('pat');
    const sam = await signedIn('sam');
    const mealId = await newMeal(pat);
    const { body } = await pat('POST', '/entries', { ...egg, mealId });
    expect(await dayOf(sam)).toEqual([]);
    expect((await sam('POST', '/entries', { ...egg, mealId })).status).toBe(404);
    expect((await sam('PUT', `/entries/${body.id}`, { amount: 1, unit: 'g' })).status).toBe(404);
    await sam('DELETE', `/entries/${body.id}`);
    await sam('DELETE', `/meals/${mealId}`);
    expect((await dayOf(pat))[0].entries).toHaveLength(1);
  });
});

describe('upgrading a log from the first version', () => {
  it('keeps every food in the right meal', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'macrolog-')), 'old.db');
    const old = createClient({ url: `file:${file}` });
    await old.executeMultiple(`
      create table users (id integer primary key, username text not null unique collate nocase, password text not null);
      insert into users values (1, 'pat', 'x'), (2, 'sam', 'x');
      create table entries (id integer primary key, user_id integer not null references users(id), day text not null,
        meal integer not null, food text not null, amount real not null, unit text not null, nutrients text not null);
      insert into entries (user_id, day, meal, food, amount, unit, nutrients) values
        (1, '2026-12-23', 0, 'yogurt', 1, 'g', '{}'), (1, '2026-12-23', 3, 'rice', 1, 'g', '{}'),
        (1, '2026-12-23', 1, 'oats', 1, 'g', '{}'), (1, '2026-12-23', 3, 'beans', 1, 'g', '{}'),
        (1, '2026-12-24', 2, 'egg', 1, 'g', '{}'), (2, '2026-12-23', 1, 'toast', 1, 'g', '{}');`);
    old.close();
    await (await openDb(`file:${file}`)).close();
    const db = await openDb(`file:${file}`); // opening twice must not move things again
    const { rows } = await db.execute(
      `select m.user_id, m.day, m.kind, group_concat(e.food, ',') foods from meals m join entries e on e.meal_id = m.id
       where e.user_id = m.user_id and e.day = m.day group by m.id order by m.id`,
    );
    expect(rows.map((r) => [r.user_id, r.day, r.kind, r.foods].join(' '))).toEqual([
      '1 2026-12-23 meal oats',
      '1 2026-12-23 meal rice,beans',
      '1 2026-12-23 snack yogurt',
      '1 2026-12-24 meal egg',
      '2 2026-12-23 meal toast',
    ]);
  });
});

describe('recipes and custom foods', () => {
  it('logs a cooked portion of a recipe and leaves past entries alone', async () => {
    const call = await signedIn();
    const recipe = { name: 'Plain rice', servings: 4, finishedWeight: 600, ingredients: [{ ref: 'usda:4', amount: 200, unitId: 'g' }] };
    const { body: saved } = await call('POST', '/recipes', recipe);
    const log = { mealId: await newMeal(call), ref: `recipe:${saved.id}`, amount: 150, unit: 'g' };
    expect((await call('POST', '/entries', log)).body.nutrients.kcal).toBeCloseTo(182.5);
    await call('PUT', `/recipes/${saved.id}`, { ...recipe, finishedWeight: 300 });
    expect((await call('GET', '/meals?day=2026-12-23')).body[0].entries[0].nutrients.kcal).toBeCloseTo(182.5);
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
