// Finding a step on the map (third chat, block 1 of the review of 12 December 2026; #430's finding: a big process's
// simple flow is 17,932 pixels tall, so finding a step meant scrolling). On Flows, a person types part of a step's
// name, its role or its number on the map, picks one of the steps found, and the map is brought to it. On screen only:
// nothing is written into the picture (`FlowPicture.places` says where each step lies).
import type { ProcessModel } from '../processModel/types.ts';
import type { StepPlace } from './svg.ts';

/** A map with at least this many steps offers the search; a shorter one is seen at a glance. */
export const FIND_FROM = 15;
/** At most this many steps are listed; the rest are counted. */
export const FIND_SHOWN = 8;

export interface FoundStep { id: string; no: number; name: string; role: string | null }

const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * The steps that match what was typed, in their order on the map. A step's number on the map finds that step alone,
 * however it is typed: "12", "#12", "step 12" or "Step 12:", as the line under the map writes it. Anything else is
 * words, each of which must begin a word of the step's name or of its role's name: "inv" finds "Check invoice"; "for
 * step 12" finds the steps whose name has "for step 12", "for step 120" … "for step 129" (or whose role has a word
 * beginning "12"), never one named "… step 112".
 */
export function findSteps(model: ProcessModel, places: readonly StepPlace[], typed: string): { found: FoundStep[]; total: number } {
  const want = words(typed);
  if (!want.length) return { found: [], total: 0 };
  const roleName = new Map(model.roles.map(r => [r.id, r.name]));
  const byId = new Map(model.steps.map(s => [s.id, s]));
  const all: FoundStep[] = [];
  const number = /^\s*(?:step\s*)?#?\s*(\d+)\s*:?\s*$/i.exec(typed)?.[1];
  for (const p of [...places].sort((a, b) => (a.no || Infinity) - (b.no || Infinity))) {
    const s = byId.get(p.id);
    if (!s) continue;
    const role = s.roleIds.map(r => roleName.get(r)).filter((x): x is string => Boolean(x)).join(', ') || null;
    const hit = number !== undefined
      ? p.no === Number(number)
      : want.every(w => [...words(s.name), ...words(role ?? '')].some(x => x.startsWith(w)));
    if (hit) all.push({ id: s.id, no: p.no, name: s.name, role });
  }
  return { found: all.slice(0, FIND_SHOWN), total: all.length };
}

/** The words of the search (for the owner). */
export const FIND_WORDS = {
  label: 'Find a step',
  placeholder: 'Part of its name, its role, or its number on the map',
  none: (typed: string) => `No step on this map matches "${typed.trim()}".`,
  more: (n: number) => `and ${n} more: type more of the name to narrow it.`,
  shown: (no: number, name: string) => `${no ? `Step ${no}: ` : ''}${name}. It is outlined on the map.`,
  clear: 'Clear',
};
