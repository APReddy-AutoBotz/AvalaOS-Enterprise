// Under a failed reading: what it had read before it stopped (`domain/extract/readSoFar.ts`), the sources named from
// the process's own list. Nothing when the run kept no such record (a run from before it, or one that never started).
import React from 'react';
import { readSoFarLine, type ReadSoFar } from '../../domain/extract/readSoFar.ts';

export function ReadSoFarNote({ readSoFar, sources }: { readSoFar: ReadSoFar | null | undefined; sources: readonly { id: string; title: string }[] }) {
  if (!readSoFar || !readSoFar.sources.length) return null;
  const line = readSoFarLine(readSoFar, id => sources.find(s => s.id === id)?.title ?? null);
  return <p className="mt-1 text-sm leading-6 text-slate-700" data-testid="read-so-far">{line}</p>;
}
