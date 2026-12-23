/** Sets a new password from the computer that holds the database: npm run reset-password -- <username> <new password> */
import { existsSync } from 'node:fs';
import { setPassword } from '../server/auth.ts';
import { openDb } from '../server/db.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 8) {
  console.error('Usage: npm run reset-password -- <username> <new password, at least 8 characters>');
  process.exit(1);
}
const db = await openDb(process.env.DATABASE_URL || 'file:macrolog.db', process.env.DATABASE_AUTH_TOKEN);
const { rows } = await db.execute({ sql: 'select id from users where username = ?', args: [username] });
if (rows[0]) await setPassword(db, Number(rows[0].id), password);
console.log(rows[0] ? `Password changed for ${username}.` : `There is no user called ${username}.`);
