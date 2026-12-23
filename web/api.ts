import { useCallback, useEffect, useRef, useState } from 'react';
import type { Entry, Meal } from '../server/app.ts';
import type { Group, Variant } from '../server/library.ts';
import type { CustomFood, Food, Recipe } from '../shared/food.ts';
import type { DayTotals, Goal } from '../shared/goals.ts';

export type { CustomFood, DayTotals, Entry, Food, Goal, Group, Meal, Recipe, Variant };
export type Saved<T> = T & { id: number };
export type Recent = { food: Food; amount: number; unit: string };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach MacroLog. Check that it's running, then try again.", 0);
  }
  const data = await res.json().catch(() => ({ error: 'MacroLog sent back something unexpected. Try again.' }));
  if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'));
  if (!res.ok || data.error) throw new ApiError(data.error, res.status);
  return data;
}

export interface Loaded<T> {
  data?: T;
  error?: string;
  loading: boolean;
  reload: () => void;
}

/** Loads a GET path and reloads when it changes. A null path loads nothing. */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const latest = useRef(0);
  const load = useCallback(() => {
    const call = ++latest.current;
    if (path === null) return;
    api<T>('GET', path).then(
      (data) => call === latest.current && setState({ path, data }),
      (err: Error) => call === latest.current && setState({ path, error: err.message }),
    );
  }, [path]);
  useEffect(load, [load]);
  const current = state.path === path;
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: path !== null && !current,
    reload: load,
  };
}

export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
