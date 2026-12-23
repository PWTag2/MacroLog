import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { MAIN, NUTRIENT, NUTRIENTS, format, type Nutrients } from '../shared/nutrients.ts';

export function Dialog({ title, wide, onClose, children }: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onClose={onClose}>
      <header className="dialog-head">
        <h2>{title}</h2>
        <button type="button" className="quiet" onClick={() => ref.current?.close()}>Close</button>
      </header>
      {children}
    </dialog>
  );
}

/** Runs a save, keeping track of whether it's busy and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (action: () => Promise<unknown>) => (e: FormEvent) => {
    e.preventDefault();
    void run(action);
  };
  return { busy, error, run, submit };
}

export function ErrorNote({ children }: { children?: ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function NumberInput({ value, onChange, ...rest }: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  autoFocus?: boolean;
  'aria-label'?: string;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      // Scrolling the page with the pointer over a number field shouldn't change the number.
      onWheel={(e) => e.currentTarget.blur()}
      {...rest}
    />
  );
}

/** A date box that opens the calendar wherever it's clicked. Dates can still be typed. */
export function DateInput({ value, onChange, ...rest }: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  required?: boolean;
  'aria-label'?: string;
}) {
  return (
    <input
      type="date"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => {
        // The browser's own calendar icon would otherwise handle the same click a second time.
        e.preventDefault();
        e.currentTarget.showPicker();
      }}
      {...rest}
    />
  );
}

export function Choice<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The four main numbers, on one line. */
export function Macros({ of }: { of: Nutrients }) {
  return (
    <dl className="macros">
      {MAIN.map((key) => (
        <div key={key} data-nutrient={key}>
          <dt>{NUTRIENT[key].label}</dt>
          <dd>
            {format(of[key], key)}
            {key !== 'kcal' && <i> g</i>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Everything beyond the main four, tucked behind a click. */
export function MoreNutrients({ columns, note }: {
  columns: { label: string; values: Nutrients }[];
  note?: (key: keyof Nutrients) => string | undefined;
}) {
  const rows = NUTRIENTS.filter((n) => !MAIN.includes(n.key) && columns.some((c) => c.values[n.key] !== undefined));
  return (
    <details className="more">
      <summary>All nutrients</summary>
      {rows.length === 0 ? (
        <p className="muted">There's no data beyond calories, protein, carbs and fat.</p>
      ) : (
        <table>
          <thead className={columns.length === 1 ? 'sr-only' : ''}>
            <tr>
              <th>Nutrient</th>
              {columns.map((c) => <th key={c.label} className="num">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => (
              <tr key={n.key}>
                <th scope="row">{n.label}{note?.(n.key) && <small> {note(n.key)}</small>}</th>
                {columns.map((c) => <td key={c.label} className="num">{format(c.values[n.key], n.key)} {n.unit}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const PlusIcon = () => (
  <svg className="plus" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    <path d="M7 1v12M1 7h12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const SunIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <circle cx="9" cy="9" r="3.2" />
    <path d="M9 1.5v1.6M9 14.9v1.6M1.5 9h1.6M14.9 9h1.6M3.7 3.7l1.1 1.1M13.2 13.2l1.1 1.1M3.7 14.3l1.1-1.1M13.2 4.8l1.1-1.1" />
  </svg>
);

export const MoonIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    <path d="M15.5 10.9A6.8 6.8 0 0 1 7.1 2.5a6.8 6.8 0 1 0 8.4 8.4z" />
  </svg>
);

export const ChevronIcon = () => (
  <svg className="chevron" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    <path d="M5 2.5 9.5 7 5 11.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
