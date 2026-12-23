import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import {
  customToFood,
  nutrientsFor,
  recipeToFood,
  type CustomFood,
  type Food,
  type Ingredient,
  type Recipe,
} from '../shared/food.ts';
import type { Goal } from '../shared/goals.ts';
import { sum, type Nutrients } from '../shared/nutrients.ts';
import { isFoodType } from '../shared/types.ts';
import {
  checkLogin,
  deleteUser,
  endSession,
  hashPassword,
  SESSION_DAYS,
  sessionUser,
  setPassword,
  startSession,
} from './auth.ts';
import { Branded, FdcError } from './branded.ts';
import type { Db } from './db.ts';
import { matches, type Group, type Library } from './library.ts';
import { Limiter } from './limits.ts';
import * as check from './validate.ts';

export interface Entry {
  id: number;
  mealId: number;
  food: Food;
  amount: number;
  unit: string;
  nutrients: Nutrients;
}

export interface Meal {
  id: number;
  kind: 'meal' | 'snack';
  /** Meal 1, Meal 2, Snack 1... counted separately, in the order they were added that day. */
  number: number;
  entries: Entry[];
}

interface Options {
  db: Db;
  library: Library;
  fdcKey?: string;
  allowSignups?: boolean;
  fetcher?: typeof fetch;
  /** The visitor's internet address, for limiting sign-ups and password guesses. */
  clientIp?: (c: Context) => string;
}

type Env = { Variables: { user: { id: number; username: string } } };
const COOKIE = 'macrolog_session';

export function createApp({ db, library, fdcKey, allowSignups = false, fetcher, clientIp = () => 'local' }: Options) {
  const branded = new Branded(db, fdcKey || 'DEMO_KEY', fetcher);
  const signups = new Limiter(10, 60);
  const writes = new Limiter(1000, 60);
  // One visitor guessing at one name is stopped early. The wider limits catch guessing spread over
  // many names or many addresses, and are high enough that a stranger can't easily lock someone out.
  const guesses = { pair: new Limiter(10, 15), ip: new Limiter(50, 15), name: new Limiter(100, 15) };
  const app = new Hono<Env>().basePath('/api');

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    if (err instanceof FdcError) return c.json({ error: err.message }, 502);
    console.error(err);
    return c.json({ error: 'Something went wrong on the server. Try again.' }, 500);
  });

  // Browsers send Origin with every write, so this blocks other sites from acting as the signed-in user.
  app.use(async (c, next) => {
    if (c.req.method !== 'GET') {
      const origin = c.req.header('origin');
      if (origin && URL.parse(origin)?.host !== c.req.header('host')) {
        throw new HTTPException(403, { message: 'Request blocked: it came from another site.' });
      }
    }
    await next();
  });

  app.use(
    bodyLimit({
      maxSize: 100_000,
      onError: () => {
        throw new HTTPException(413, { message: 'That is too much to save at once.' });
      },
    }),
  );

  const body = async (c: Context): Promise<Record<string, unknown>> => {
    const value = await c.req.json().catch(() => undefined);
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : check.bad('The request was not valid.');
  };
  const id = (c: Context) => Number(c.req.param('id'));
  const tooMany = (message: string): never => {
    throw new HTTPException(429, { message });
  };
  const missing = (what: string): never => {
    throw new HTTPException(404, { message: `That ${what} no longer exists.` });
  };

  // --- Sign-in ---------------------------------------------------------------

  const canSignUp = async () =>
    allowSignups || (await db.execute('select 1 from users limit 1')).rows.length === 0;

  const signIn = async (c: Context, userId: number, username: string) => {
    const secure = c.req.header('x-forwarded-proto') === 'https' || c.req.url.startsWith('https:');
    setCookie(c, COOKIE, await startSession(db, userId), {
      httpOnly: true,
      sameSite: 'Lax',
      secure,
      path: '/',
      maxAge: SESSION_DAYS * 86_400,
    });
    return c.json({ username });
  };

  const newPassword = (value: unknown): string =>
    typeof value === 'string' && value.length >= 8 && value.length <= 200
      ? value
      : check.bad('Use a password with 8 to 200 characters.');

  /** Checks a password, counting every try before the answer is known so that tries sent at once all count. */
  const verify = async (c: Context, username: string, password: unknown): Promise<number | undefined> => {
    if (typeof password !== 'string' || !password) return check.bad('Enter your password.');
    const ip = clientIp(c);
    const name = username.toLowerCase();
    const tries: [Limiter, string][] = [[guesses.pair, `${ip} ${name}`], [guesses.ip, ip], [guesses.name, name]];
    if (tries.some(([limit, key]) => limit.full(key))) tooMany('Too many tries. Wait 15 minutes, then try again.');
    for (const [limit, key] of tries) limit.add(key);
    const userId = await checkLogin(db, username, password.slice(0, 200));
    if (userId) guesses.pair.clear(`${ip} ${name}`);
    return userId;
  };

  app.get('/session', async (c) => {
    const user = await sessionUser(db, getCookie(c, COOKIE));
    return c.json({ username: user?.username, canSignUp: await canSignUp(), autoBrands: !!fdcKey });
  });

  app.post('/signup', async (c) => {
    const { username, password } = await body(c);
    const name = check.text(username, 'a username', 50);
    const secret = newPassword(password);
    if (!(await canSignUp())) throw new HTTPException(403, { message: 'New accounts are turned off on this site.' });
    const ip = clientIp(c);
    if (signups.full(ip)) tooMany('Too many new accounts from here. Try again in an hour.');
    signups.add(ip);
    const added = await db.execute({
      sql: 'insert into users (username, password) values (?, ?) on conflict do nothing',
      args: [name, await hashPassword(secret)],
    });
    if (!added.rowsAffected) check.bad('That username is taken.');
    return signIn(c, Number(added.lastInsertRowid), name);
  });

  app.post('/login', async (c) => {
    const { username, password } = await body(c);
    const name = check.text(username, 'your username', 50);
    const userId = await verify(c, name, password);
    if (!userId) {
      throw new HTTPException(401, { message: 'That username and password don’t match.' });
    }
    return signIn(c, userId, name);
  });

  app.post('/logout', async (c) => {
    const token = getCookie(c, COOKIE);
    if (token) await endSession(db, token);
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({});
  });

  // Everything registered below needs a signed-in user.
  app.use(async (c, next) => {
    const user = await sessionUser(db, getCookie(c, COOKIE));
    if (!user) throw new HTTPException(401, { message: 'Sign in to continue.' });
    c.set('user', user);
    if (c.req.method !== 'GET') {
      if (writes.full(String(user.id))) tooMany('That is a lot of changes in one hour. Wait a while, then try again.');
      writes.add(String(user.id));
    }
    await next();
  });

  // --- The account itself ----------------------------------------------------

  app.put('/account/password', async (c) => {
    const { current, password } = await body(c);
    const { id: userId, username } = c.get('user');
    const secret = newPassword(password);
    if (!(await verify(c, username, current))) check.bad('Your current password is not right.');
    await setPassword(db, userId, secret);
    return signIn(c, userId, username);
  });

  app.delete('/account', async (c) => {
    const { password } = await body(c);
    const { id: userId, username } = c.get('user');
    if (!(await verify(c, username, password))) check.bad('That password is not right.');
    await deleteUser(db, userId);
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({});
  });

  // --- The user's saved items ------------------------------------------------

  type Table = 'custom_foods' | 'recipes' | 'goals';

  const all = async <T>(table: Table, userId: number) =>
    (await db.execute({ sql: `select id, data from ${table} where user_id = ? order by id desc`, args: [userId] })).rows.map(
      (r) => ({ id: Number(r.id), data: JSON.parse(String(r.data)) as T }),
    );
  const one = async <T>(table: Table, userId: number, rowId: number): Promise<T | undefined> => {
    const { rows } = await db.execute({
      sql: `select data from ${table} where user_id = ? and id = ?`,
      args: [userId, rowId],
    });
    return rows[0] && JSON.parse(String(rows[0].data));
  };

  /** Adds list, create, update and delete routes for one kind of saved item. */
  const resource = <T>(
    path: string,
    table: Table,
    what: string,
    parse: (body: Record<string, unknown>, userId: number, previous?: T) => T | Promise<T>,
  ) => {
    app.get(path, async (c) => c.json((await all<T>(table, c.get('user').id)).map((r) => ({ ...r.data, id: r.id }))));
    app.post(path, async (c) => {
      const userId = c.get('user').id;
      const data = await parse(await body(c), userId);
      const added = await db.execute({
        sql: `insert into ${table} (user_id, data) values (?, ?)`,
        args: [userId, JSON.stringify(data)],
      });
      return c.json({ ...data, id: Number(added.lastInsertRowid) }, 201);
    });
    app.put(`${path}/:id`, async (c) => {
      const userId = c.get('user').id;
      const previous = (await one<T>(table, userId, id(c))) ?? missing(what);
      const data = await parse(await body(c), userId, previous);
      await db.execute({
        sql: `update ${table} set data = ? where user_id = ? and id = ?`,
        args: [JSON.stringify(data), userId, id(c)],
      });
      return c.json({ ...data, id: id(c) });
    });
    app.delete(`${path}/:id`, async (c) => {
      await db.execute({ sql: `delete from ${table} where user_id = ? and id = ?`, args: [c.get('user').id, id(c)] });
      return c.json({});
    });
  };

  const findFood = async (userId: number, ref: unknown): Promise<Food | undefined> => {
    if (typeof ref !== 'string') return undefined;
    const [kind, rowId] = ref.split(':');
    if (kind === 'usda') return library.get(ref);
    if (kind === 'brand') return branded.get(ref, userId);
    if (kind === 'custom') {
      const custom = await one<CustomFood>('custom_foods', userId, Number(rowId));
      return custom && customToFood(Number(rowId), custom);
    }
    if (kind === 'recipe') {
      const recipe = await one<Recipe>('recipes', userId, Number(rowId));
      return recipe && recipeToFood(Number(rowId), recipe);
    }
    return undefined;
  };

  const measure = (food: Food, amount: number, unit: unknown): Nutrients => {
    try {
      return nutrientsFor(food, amount, String(unit));
    } catch (err) {
      return check.bad((err as Error).message);
    }
  };

  resource<CustomFood>('/custom-foods', 'custom_foods', 'food', check.customFood);
  resource<Omit<Goal, 'id'>>('/goals', 'goals', 'goal', check.goal);
  resource<Recipe>('/recipes', 'recipes', 'recipe', async (b, userId, previous) => {
    if (!Array.isArray(b.ingredients) || !b.ingredients.length) check.bad('Add at least one ingredient.');
    if (b.ingredients.length > 100) check.bad('A recipe can have up to 100 ingredients.');
    const ingredients: Ingredient[] = [];
    for (const i of b.ingredients as { ref?: string; amount?: number; unitId?: string }[]) {
      // An ingredient that was since deleted still has its numbers in the saved recipe.
      const food =
        (await findFood(userId, i.ref)) ??
        previous?.ingredients.find((p) => p.food.ref === i.ref)?.food ??
        missing('ingredient');
      const amount = check.positive(i.amount, `an amount for ${food.name}`);
      measure(food, amount, i.unitId);
      ingredients.push({ food, amount, unitId: String(i.unitId) });
    }
    return {
      name: check.text(b.name, 'a name'),
      ingredients,
      servings: check.positive(b.servings, 'the number of servings'),
      finishedWeight: b.finishedWeight ? check.positive(b.finishedWeight, 'the finished weight') : undefined,
    };
  });

  // --- Finding foods ---------------------------------------------------------

  /** Swaps in the user's corrected version of any food they have corrected. */
  const applyCorrections = (groups: Group[], customs: { id: number; data: CustomFood }[]): Group[] => {
    const corrected = new Map(customs.filter((c) => c.data.replaces).map((c) => [c.data.replaces!, c.id]));
    return groups.map((g) => ({
      ...g,
      incomplete: g.incomplete && !g.variants.some((v) => corrected.has(v.ref)),
      variants: g.variants.map((v) => (corrected.has(v.ref) ? { ...v, ref: `custom:${corrected.get(v.ref)}` } : v)),
    }));
  };

  app.get('/search', async (c) => {
    const query = c.req.query('q')?.slice(0, 200) ?? '';
    const userId = c.get('user').id;
    const customs = await all<CustomFood>('custom_foods', userId);
    const mine: Group[] = [
      ...(await all<Recipe>('recipes', userId))
        .filter((r) => matches(query, r.data))
        .map((r) => ({ name: r.data.name, source: 'recipe' as const, variants: [{ ref: `recipe:${r.id}`, state: 'na' as const }] })),
      ...customs
        .filter((r) => matches(query, r.data))
        .map((r) => ({
          name: r.data.name,
          brand: r.data.brand,
          source: 'custom' as const,
          variants: [{ ref: `custom:${r.id}`, state: r.data.state }],
        })),
    ];
    const found = applyCorrections(library.search(query), customs);
    // A corrected food would show up twice: once on its own and once in place of the original.
    const inGroup = new Set(found.filter((g) => g.variants.length > 1).flatMap((g) => g.variants.map((v) => v.ref)));
    const own = new Set(mine.map((g) => g.variants[0]!.ref));
    return c.json([
      ...mine.filter((g) => !inGroup.has(g.variants[0]!.ref)),
      ...found.filter((g) => g.variants.length > 1 || !own.has(g.variants[0]!.ref)),
    ]);
  });

  app.get('/browse/:type', async (c) => {
    const type = c.req.param('type');
    if (!isFoodType(type)) return missing('food type');
    return c.json(applyCorrections(library.browse(type), await all<CustomFood>('custom_foods', c.get('user').id)));
  });

  app.get('/search/brands', async (c) => {
    const query = c.req.query('q')?.trim().slice(0, 200);
    if (!query) return c.json([]);
    const customs = await all<CustomFood>('custom_foods', c.get('user').id);
    return c.json(applyCorrections(await branded.search(query, c.get('user').id), customs));
  });

  app.get('/recent', async (c) => {
    const { rows } = await db.execute({
      sql: `select food, amount, unit from entries where id in (
              select max(id) from entries where user_id = ? group by json_extract(food, '$.ref')
            ) order by id desc limit 15`,
      args: [c.get('user').id],
    });
    return c.json(rows.map((r) => ({ food: JSON.parse(String(r.food)), amount: r.amount, unit: r.unit })));
  });

  app.get('/foods/:ref', async (c) => c.json((await findFood(c.get('user').id, c.req.param('ref'))) ?? missing('food')));

  // --- The log ---------------------------------------------------------------

  const toEntry = (r: Record<string, unknown>): Entry => ({
    id: Number(r.id),
    mealId: Number(r.meal_id),
    food: JSON.parse(String(r.food)),
    amount: Number(r.amount),
    unit: String(r.unit),
    nutrients: JSON.parse(String(r.nutrients)),
  });

  const findMeal = async (userId: number, mealId: unknown) => {
    const { rows } = await db.execute({
      sql: 'select id, day from meals where user_id = ? and id = ?',
      args: [userId, Number(mealId) || 0],
    });
    return rows[0] ? { id: Number(rows[0].id), day: String(rows[0].day) } : missing('meal');
  };

  app.get('/meals', async (c) => {
    const args = [c.get('user').id, check.day(c.req.query('day'))];
    const [meals, entries] = await db.batch(
      [
        { sql: 'select id, kind from meals where user_id = ? and day = ? order by id', args },
        { sql: 'select * from entries where user_id = ? and day = ? order by id', args },
      ],
      'read',
    );
    const list = entries!.rows.map((r) => toEntry(r as never));
    const count = { meal: 0, snack: 0 };
    return c.json(
      meals!.rows.map((r): Meal => {
        const kind = r.kind as Meal['kind'];
        const id = Number(r.id);
        return { id, kind, number: ++count[kind], entries: list.filter((e) => e.mealId === id) };
      }),
    );
  });

  app.post('/meals', async (c) => {
    const { day, kind } = await body(c);
    if (kind !== 'meal' && kind !== 'snack') check.bad('Choose a meal or a snack.');
    const added = await db.execute({
      sql: 'insert into meals (user_id, day, kind) values (?, ?, ?)',
      args: [c.get('user').id, check.day(day), kind],
    });
    return c.json({ id: Number(added.lastInsertRowid) }, 201);
  });

  /** Removes a meal and everything logged in it. */
  app.delete('/meals/:id', async (c) => {
    const args = [c.get('user').id, id(c)];
    await db.batch(
      [
        { sql: 'delete from entries where user_id = ? and meal_id = ?', args },
        { sql: 'delete from meals where user_id = ? and id = ?', args },
      ],
      'write',
    );
    return c.json({});
  });

  app.post('/entries', async (c) => {
    const b = await body(c);
    const userId = c.get('user').id;
    const meal = await findMeal(userId, b.mealId);
    const food = (await findFood(userId, b.ref)) ?? missing('food');
    const amount = check.positive(b.amount, 'an amount');
    const nutrients = measure(food, amount, b.unit);
    const added = await db.execute({
      sql: 'insert into entries (user_id, day, meal_id, food, amount, unit, nutrients) values (?, ?, ?, ?, ?, ?, ?)',
      args: [userId, meal.day, meal.id, JSON.stringify(food), amount, String(b.unit), JSON.stringify(nutrients)],
    });
    return c.json({ id: Number(added.lastInsertRowid), mealId: meal.id, food, amount, unit: String(b.unit), nutrients }, 201);
  });

  app.put('/entries/:id', async (c) => {
    const b = await body(c);
    const userId = c.get('user').id;
    const { rows } = await db.execute({ sql: 'select * from entries where user_id = ? and id = ?', args: [userId, id(c)] });
    const entry = rows[0] ? toEntry(rows[0] as never) : missing('entry');
    const meal = await findMeal(userId, b.mealId ?? entry.mealId);
    const amount = check.positive(b.amount, 'an amount');
    const nutrients = measure(entry.food, amount, b.unit);
    await db.execute({
      sql: 'update entries set amount = ?, unit = ?, day = ?, meal_id = ?, nutrients = ? where user_id = ? and id = ?',
      args: [amount, String(b.unit), meal.day, meal.id, JSON.stringify(nutrients), userId, entry.id],
    });
    return c.json({ ...entry, amount, unit: String(b.unit), mealId: meal.id, nutrients });
  });

  app.delete('/entries/:id', async (c) => {
    await db.execute({ sql: 'delete from entries where user_id = ? and id = ?', args: [c.get('user').id, id(c)] });
    return c.json({});
  });

  /** Totals for each day that has something logged. */
  app.get('/totals', async (c) => {
    const { rows } = await db.execute({
      sql: 'select day, nutrients from entries where user_id = ? and day between ? and ?',
      args: [c.get('user').id, check.day(c.req.query('from')), check.day(c.req.query('to'))],
    });
    const byDay = new Map<string, Nutrients[]>();
    for (const r of rows) {
      const day = String(r.day);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day)!.push(JSON.parse(String(r.nutrients)));
    }
    return c.json(Object.fromEntries([...byDay].map(([day, list]) => [day, sum(list)])));
  });

  app.all('*', () => missing('page'));
  return app;
}
