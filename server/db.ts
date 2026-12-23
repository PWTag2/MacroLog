import { createClient, type Client } from '@libsql/client';

export type Db = Client;

const SCHEMA = `
create table if not exists users (
  id integer primary key,
  username text not null unique collate nocase,
  password text not null
);
create table if not exists sessions (
  token_hash text primary key,
  user_id integer not null references users(id),
  expires_at integer not null
);
create table if not exists meals (
  id integer primary key, -- also the order they were added in
  user_id integer not null references users(id),
  day text not null,
  kind text not null      -- 'meal' or 'snack'
);
create index if not exists meals_by_day on meals (user_id, day);
create table if not exists entries (
  id integer primary key,
  user_id integer not null references users(id),
  day text not null,
  meal_id integer not null references meals(id),
  food text not null,    -- the food as it was when logged, so later edits don't rewrite history
  amount real not null,
  unit text not null,
  nutrients text not null
);
create index if not exists entries_by_day on entries (user_id, day);
create table if not exists custom_foods (
  id integer primary key,
  user_id integer not null references users(id),
  data text not null
);
create table if not exists recipes (
  id integer primary key,
  user_id integer not null references users(id),
  data text not null
);
create table if not exists goals (
  id integer primary key,
  user_id integer not null references users(id),
  data text not null
);
create index if not exists custom_foods_by_user on custom_foods (user_id);
create index if not exists recipes_by_user on recipes (user_id);
create index if not exists goals_by_user on goals (user_id);
create table if not exists brand_cache (
  ref text primary key,
  data text not null
);
`;

export async function openDb(url: string, authToken?: string): Promise<Db> {
  const db = createClient({ url, authToken: authToken || undefined });
  await db.executeMultiple(SCHEMA);
  await moveToMeals(db);
  return db;
}

/**
 * The first version kept a meal number on each entry, with 0 for the day's one group of snacks.
 * This turns each of those into a row in `meals`, keeping every logged food where it was.
 */
async function moveToMeals(db: Db) {
  const { rows } = await db.execute("select 1 from pragma_table_info('entries') where name = 'meal'");
  if (!rows.length) return;
  await db.batch(
    [
      'alter table entries add column meal_id integer references meals(id)',
      `insert into meals (user_id, day, kind)
         select user_id, day, case meal when 0 then 'snack' else 'meal' end from entries
         group by user_id, day, meal
         order by user_id, day, meal = 0, meal`,
      // Meals were just inserted in order, so the nth one of its kind that day is the nth lowest meal number.
      `update entries set meal_id = (
         select m.id from (
           select *, row_number() over (partition by user_id, day, kind order by id) as nth from meals
         ) m
         where m.user_id = entries.user_id and m.day = entries.day
           and m.kind = case entries.meal when 0 then 'snack' else 'meal' end
           and m.nth = 1 + (
             select count(distinct e.meal) from entries e
             where e.user_id = entries.user_id and e.day = entries.day and e.meal > 0 and e.meal < entries.meal
           )
       )`,
      'alter table entries drop column meal',
    ],
    'write',
  );
}
