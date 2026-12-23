import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync } from 'node:fs';
import { Hono } from 'hono';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { Library } from './library.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;

const app = new Hono();
app.route(
  '/',
  createApp({
    db: await openDb(env.DATABASE_URL || 'file:macrolog.db', env.DATABASE_AUTH_TOKEN),
    library: Library.load(env.FOODS_FILE || 'data/foods.json.gz'),
    fdcKey: env.FDC_API_KEY,
    allowSignups: env.ALLOW_SIGNUPS === 'true',
  }),
);
app.use(serveStatic({ root: 'dist' }));
app.get('*', serveStatic({ path: 'dist/index.html' }));

const port = Number(env.PORT || 3000);
serve({ fetch: app.fetch, port, hostname: env.HOST || '127.0.0.1' }, () => {
  console.log(`MacroLog is running at http://localhost:${port}`);
});
