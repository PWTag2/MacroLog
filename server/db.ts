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
create table if not exists entries (
  id integer primary key,
  user_id integer not null references users(id),
  day text not null,
  meal integer not null, -- 0 is snacks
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
create table if not exists brand_cache (
  ref text primary key,
  data text not null
);
`;

export async function openDb(url: string, authToken?: string): Promise<Db> {
  const db = createClient({ url, authToken: authToken || undefined });
  await db.executeMultiple(SCHEMA);
  return db;
}
