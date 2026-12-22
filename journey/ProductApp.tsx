// The product on its own store: the journey (JourneyApp.tsx) with the database client. A file of its own, so the demo,
// which brings its own store, does not download the client (48 kB compressed; the cold load of 22 December 2026).
import React from 'react';
import { Journey } from './JourneyApp.tsx';
import { createJourneyStore } from './store/index.ts';
import type { JourneyStore } from './store/types.ts';

// Created on first use, after JourneyApp.tsx has read a failed sign-in's reason from the address.
let appStore: JourneyStore | null | undefined;
const getStore = () => (appStore === undefined ? (appStore = createJourneyStore()) : appStore);

export default function ProductApp() {
  const store = getStore();
  if (!store) {
    return (
      <main className="mx-auto max-w-lg p-10 text-center">
        <h1 className="font-display text-xl font-semibold text-slate-900">Not connected</h1>
        <p className="mt-2 text-sm text-slate-600">This build has no server configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY and rebuild.</p>
      </main>
    );
  }
  return <Journey store={store} />;
}
