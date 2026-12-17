// A part of the product loaded as a file of its own (13 December 2026, domain/site/pageWeight.ts): the first page
// opens without the others' code. `preload` fetches the file early; once it is fetched, the part draws at once, as
// it did when it was built into one file, with no spinner in between. Until then, React.lazy shows the Suspense
// fallback around it while the file comes.
import React from 'react';

type Part<P> = React.ComponentType<P> & { preload: () => Promise<void> };

export function lazyPart<M, K extends keyof M, P = M[K] extends React.ComponentType<infer Q> ? Q : never>(load: () => Promise<M>, key: K): Part<P> {
  let loaded: M | null = null;
  const fetch = () => load().then(m => { loaded = m; return m; });
  const Lazy = React.lazy(async () => ({ default: (await fetch())[key] as unknown as React.ComponentType<P> }));
  function LazyPart(props: P) {
    // Decided once for the part's life, so it is never drawn first one way and then the other (which would start it again).
    const [ready] = React.useState(() => loaded);
    const Real = ready ? ready[key] as unknown as React.ComponentType<P> : Lazy;
    return React.createElement(Real as React.ComponentType<object>, props as object);
  }
  return Object.assign(LazyPart, { preload: () => fetch().then(() => {}, () => {}) });
}
