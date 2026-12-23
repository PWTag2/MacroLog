import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from './db.ts';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
export const SESSION_DAYS = 90;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt = '', hash = ''] = stored.split(':');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(db: Db, userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.batch(
    [
      { sql: 'delete from sessions where expires_at < ?', args: [Date.now()] },
      {
        sql: 'insert into sessions values (?, ?, ?)',
        args: [hashToken(token), userId, Date.now() + SESSION_DAYS * 86_400_000],
      },
    ],
    'write',
  );
  return token;
}

export async function endSession(db: Db, token: string) {
  await db.execute({ sql: 'delete from sessions where token_hash = ?', args: [hashToken(token)] });
}

export async function sessionUser(db: Db, token: string | undefined) {
  if (!token) return undefined;
  const { rows } = await db.execute({
    sql: 'select u.id, u.username from sessions s join users u on u.id = s.user_id where s.token_hash = ? and s.expires_at > ?',
    args: [hashToken(token), Date.now()],
  });
  return rows[0] && { id: Number(rows[0].id), username: String(rows[0].username) };
}

const DUMMY = await hashPassword('no such user');

export async function checkLogin(db: Db, username: string, password: string): Promise<number | undefined> {
  const { rows } = await db.execute({ sql: 'select id, password from users where username = ?', args: [username] });
  // Hash even when the user doesn't exist, so response time doesn't reveal which names are taken.
  const ok = await verifyPassword(password, rows[0] ? String(rows[0].password) : DUMMY);
  return ok && rows[0] ? Number(rows[0].id) : undefined;
}

/** Slows down password guessing: ten wrong passwords for a name locks it for 15 minutes. */
export class LoginLimiter {
  private failures = new Map<string, { count: number; until: number }>();

  blocked(username: string): boolean {
    const f = this.failures.get(username.toLowerCase());
    return !!f && f.count >= 10 && f.until > Date.now();
  }

  fail(username: string) {
    const now = Date.now();
    for (const [k, v] of this.failures) if (v.until < now) this.failures.delete(k);
    const count = (this.failures.get(username.toLowerCase())?.count ?? 0) + 1;
    this.failures.set(username.toLowerCase(), { count, until: now + 15 * 60_000 });
  }

  clear(username: string) {
    this.failures.delete(username.toLowerCase());
  }
}
