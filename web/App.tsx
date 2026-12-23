import { useEffect, useState } from 'react';
import { isDay, today } from '../shared/dates.ts';
import { api, useApi } from './api.ts';
import { Account } from './Account.tsx';
import { Foods } from './Foods.tsx';
import { Goals } from './Goals.tsx';
import { History } from './History.tsx';
import { Home } from './Home.tsx';
import { Log } from './Log.tsx';
import { ErrorNote, Field, MoonIcon, SunIcon, useAction } from './ui.tsx';

interface Session {
  username?: string;
  canSignUp: boolean;
  autoBrands: boolean;
}

function useHash(): string[] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return hash.replace(/^#\/?/, '').split('/');
}

/** Today's date, which moves on by itself at midnight. */
function useToday(): string {
  const [day, setDay] = useState(today());
  useEffect(() => {
    const check = () => setDay(today());
    const timer = setInterval(check, 5_000);
    // Timers pause while a laptop sleeps, so check again as soon as the tab is back.
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return day;
}

function ThemeSwitch() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="quiet icon"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        localStorage.setItem('theme', next);
        setTheme(next);
      }}
    >
      {next === 'dark' ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}

function SignIn({ canSignUp, onDone }: { canSignUp: boolean; onDone: () => void }) {
  // Someone who has signed in on this device before most likely wants to sign in again.
  const [creating, setCreating] = useState(canSignUp && !localStorage.getItem('signed-in'));
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useAction();
  return (
    <main className="sign-in">
      <h1>MacroLog</h1>
      <p className="muted">{creating ? 'Create your account to start logging.' : 'Sign in to your log.'}</p>
      <form
        className="card stack"
        onSubmit={submit(async () => {
          await api('POST', creating ? '/signup' : '/login', { username, password });
          localStorage.setItem('signed-in', 'yes');
          onDone();
        })}
      >
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
        </Field>
        <Field label="Password" hint={creating ? 'At least 8 characters. Save it somewhere safe, because it can’t be reset by email.' : undefined}>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={creating ? 'new-password' : 'current-password'}
            minLength={creating ? 8 : undefined}
            required
          />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <button className="primary" disabled={busy}>{creating ? 'Create account' : 'Sign in'}</button>
        {canSignUp && (
          <button type="button" className="quiet" onClick={() => setCreating(!creating)}>
            {creating ? 'I already have an account' : 'Create an account'}
          </button>
        )}
      </form>
      {creating && (
        <p className="muted">
          Other people here can’t see your log. Whoever runs this site can reach the data stored on it.
        </p>
      )}
      <Credit />
    </main>
  );
}

function Credit() {
  return (
    <small>
      Food data: <a href="https://fdc.nal.usda.gov/" target="_blank" rel="noreferrer">USDA FoodData Central</a>
    </small>
  );
}

const PAGES = [
  ['home', 'Home'],
  ['log', 'Log'],
  ['history', 'History'],
  ['goals', 'Goals'],
  ['foods', 'My foods'],
] as const;

export function App() {
  const session = useApi<Session>('/session');
  const now = useToday();
  const [page = '', param, action, mealId] = useHash();
  const { reload } = session;

  useEffect(() => {
    window.addEventListener('signed-out', reload);
    return () => window.removeEventListener('signed-out', reload);
  }, [reload]);

  if (session.error) return <main className="sign-in"><ErrorNote>{session.error}</ErrorNote></main>;
  if (!session.data) return null;
  const { username, canSignUp, autoBrands } = session.data;
  if (!username) return <SignIn canSignUp={canSignUp} onDone={reload} />;

  const current = page === 'account' ? page : (PAGES.find(([id]) => id === page)?.[0] ?? 'home');
  return (
    <>
      <nav className="top">
        <a className="brand" href="#/home">MacroLog</a>
        <div className="links">
          {PAGES.map(([id, label]) => (
            <a key={id} href={`#/${id}`} aria-current={id === current ? 'page' : undefined}>{label}</a>
          ))}
        </div>
        <ThemeSwitch />
        <button type="button" className="quiet" onClick={() => api('POST', '/logout', {}).then(reload)}>
          Sign out
        </button>
      </nav>
      <main>
        {current === 'home' && <Home now={now} username={username} />}
        {current === 'log' && (
          <Log
            day={isDay(param) ? param : now}
            now={now}
            addingTo={action === 'add' ? Number(mealId) : undefined}
            autoBrands={autoBrands}
          />
        )}
        {current === 'history' && <History now={now} />}
        {current === 'goals' && <Goals now={now} />}
        {current === 'foods' && <Foods autoBrands={autoBrands} />}
        {current === 'account' && <Account username={username} onDeleted={reload} />}
      </main>
      <footer>
        <Credit />
        <a href="#/account" aria-current={current === 'account' ? 'page' : undefined}>Account</a>
      </footer>
    </>
  );
}
