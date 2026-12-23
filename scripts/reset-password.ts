/** Sets a new password from the computer that holds the database: npm run reset-password -- <username> <new password> */
import { existsSync } from 'node:fs';
import { hashPassword } from '../server/auth.ts';
import { openDb } from '../server/db.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 8) {
  console.error('Usage: npm run reset-password -- <username> <new password, at least 8 characters>');
  process.exit(1);
}
const db = await openDb(process.env.DATABASE_URL || 'file:macrolog.db', process.env.DATABASE_AUTH_TOKEN);
const done = await db.execute({
  sql: 'update users set password = ? where username = ?',
  args: [await hashPassword(password), username],
});
if (done.rowsAffected) {
  await db.execute({
    sql: 'delete from sessions where user_id = (select id from users where username = ?)',
    args: [username],
  });
}
console.log(done.rowsAffected ? `Password changed for ${username}.` : `There is no user called ${username}.`);
