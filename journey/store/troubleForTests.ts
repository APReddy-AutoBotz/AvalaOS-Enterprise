// Browser tests only (overnight plan, round 2, item 4): a test stands for the server failing in one of four ways by
// setting `window.__avalaTrouble = { kind, methods }`, at any time, and the store's named methods then throw what
// the Supabase store throws in that case, in the same technical words, so the screen's plain words are what is
// tested. Only the test build wraps the in-browser store with it (journey/store/index.ts, `__AVALA_STAND_INS__`);
// the released build leaves it out, as it does the stand-in.
import type { TroubleKind } from '../../domain/site/trouble.ts';
import { StoreError, type JourneyStore } from './types.ts';

/** What the Supabase store throws for each, as supabase-js and PostgREST give it (see domain/site/trouble.test.ts). */
const THROWN: Record<TroubleKind, () => StoreError> = {
  unreachable: () => new StoreError(500, 'TypeError: Failed to fetch'),
  session: () => new StoreError(500, 'JWT expired'),
  access: () => new StoreError(403, 'new row violates row-level security policy for table "workspace"'),
  changed: () => new StoreError(500, 'JSON object requested, multiple (or no) rows returned'),
};

interface Trouble { kind: TroubleKind; methods: string[] }
const current = (): Trouble | null => {
  const t = (globalThis as unknown as { __avalaTrouble?: Trouble }).__avalaTrouble;
  return t && t.kind in THROWN && Array.isArray(t.methods) ? t : null;
};

export function withTroubleForTests<S extends JourneyStore>(store: S): S {
  return new Proxy(store, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver);
      if (typeof value !== 'function' || typeof name !== 'string') return value;
      return (...args: unknown[]) => {
        const t = current();
        if (t && t.methods.includes(name)) return Promise.reject(THROWN[t.kind]());
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}
