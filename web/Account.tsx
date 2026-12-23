import { useState } from 'react';
import { api } from './api.ts';
import { ErrorNote, Field, useAction } from './ui.tsx';

function PasswordInput({ value, onChange, isNew }: { value: string; onChange: (v: string) => void; isNew?: boolean }) {
  return (
    <input
      type="password"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoComplete={isNew ? 'new-password' : 'current-password'}
      minLength={isNew ? 8 : undefined}
      required
    />
  );
}

function ChangePassword({ username }: { username: string }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, error, submit } = useAction();
  return (
    <form
      className="card stack"
      onSubmit={submit(async () => {
        setSaved(false);
        await api('PUT', '/account/password', { current, password });
        setCurrent('');
        setPassword('');
        setSaved(true);
      })}
    >
      <h2>Change password</h2>
      {/* Tells password managers which account this is for. */}
      <input className="sr-only" autoComplete="username" value={username} readOnly tabIndex={-1} aria-hidden="true" />
      <div className="row">
        <Field label="Current password"><PasswordInput value={current} onChange={setCurrent} /></Field>
        <Field label="New password" hint="At least 8 characters"><PasswordInput value={password} onChange={setPassword} isNew /></Field>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {saved && <p className="note" role="status">Password changed. Your other devices are signed out.</p>}
      <div><button className="primary" disabled={busy}>Change password</button></div>
    </form>
  );
}

function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useAction();
  return (
    <form
      className="card stack"
      onSubmit={submit(async () => {
        await api('DELETE', '/account', { password });
        localStorage.removeItem('signed-in');
        location.hash = '';
        onDeleted();
      })}
    >
      <h2>Delete account</h2>
      <p className="muted">This deletes your log, goals, recipes and foods for good. It can’t be undone.</p>
      {open ? (
        <>
          <Field label="Enter your password to confirm"><PasswordInput value={password} onChange={setPassword} /></Field>
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            <button className="danger" disabled={busy}>Delete everything</button>
            <button type="button" className="quiet" onClick={() => setOpen(false)}>Keep my account</button>
          </div>
        </>
      ) : (
        <div><button type="button" className="danger" onClick={() => setOpen(true)}>Delete my account</button></div>
      )}
    </form>
  );
}

export function Account({ username, onDeleted }: { username: string; onDeleted: () => void }) {
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Account</h1>
          <p className="muted">Signed in as {username}</p>
        </div>
      </header>
      <section className="card stack">
        <h2>Who can see your log</h2>
        <p>Only you can open it here. Whoever runs this copy of MacroLog can also reach the data stored on it.</p>
        <p>Packaged food searches are sent to USDA without your name.</p>
      </section>
      <ChangePassword username={username} />
      <DeleteAccount onDeleted={onDeleted} />
    </>
  );
}
