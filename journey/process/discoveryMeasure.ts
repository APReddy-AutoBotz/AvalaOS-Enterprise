// What this browser saw of the open Discovery session, for "Download this session's measure" (night of 11 to 12
// December 2026, block 2; the rule and the file: domain/discovery/measure.ts). Kept on this device only, one record
// per process, holding numbers and fingerprints, never words; a new session's record replaces the last one's.
import React from 'react';
import { emptyRecord, measureFileName, measureJson, readRecord, type DiscoveryMeasure, type MeasureRecord, type RecordStep } from '../../domain/discovery/measure.ts';

const keyOf = (processId: string) => `avala:discovery-measure:${processId}`;

export function loadRecord(processId: string, sessionId: string): MeasureRecord {
  try { return readRecord(JSON.parse(localStorage.getItem(keyOf(processId)) ?? 'null'), sessionId); } catch { return emptyRecord(sessionId); }
}

/** One step on the record; a browser that cannot keep it simply measures less. */
export function noteRecord(processId: string, sessionId: string, step: RecordStep): void {
  try { localStorage.setItem(keyOf(processId), JSON.stringify(step(loadRecord(processId, sessionId)))); } catch { /* nothing kept */ }
}

/** The panel's way to note a step for the session open on it; nothing while there is none. */
export const MeasureNote = React.createContext<(step: RecordStep) => void>(() => {});

export function downloadMeasure(m: DiscoveryMeasure, startedAt: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([measureJson(m)], { type: 'application/json;charset=utf-8' }));
  a.download = measureFileName({ startedAt });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
