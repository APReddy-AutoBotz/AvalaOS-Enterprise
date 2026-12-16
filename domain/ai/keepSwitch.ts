// The switch in Settings → AI that keeps what people type, say or note away from the AI (the owner's yes to #383,
// choice 4A, 11 December 2026; plan claude/keep-from-ai-plan-10-dec.md). A workspace admin turns it on or off; the
// database records who and when (migration keep_from_ai_who). The server functions do the keeping
// (domain/ai/keepFromAi.ts); this file holds only the words and the line that says who switched it.
//
// The four sentences `what`, `stillWorks`, `nowOn` and `KEEP_PRIVACY_SENTENCE` are the owner's, approved word for word on
// 12 December 2026 (claude/review-keep-from-ai-second-look-11-dec.md, "The words"); change them only on his word.

/** The setting as Settings → AI shows it. `byId` and `at` say who last switched it and when; both null if nobody has. */
export interface KeepSetting { on: boolean; byId: string | null; at: string | null }

export const KEEP_SWITCH = {
  title: 'Keep what people type, say or note away from the AI',
  /** What it does, under the title. */
  what: 'When this is on, the AI does not read what people type or say in Discovery, notes pasted to answer questions, answers typed in Ask Avala\'s Questions tab, or a call\'s notes. Spoken answers are not written down.',
  /** What still works, and what the setting does not cover. */
  stillWorks: 'Still works: the documents you upload are read, and people type and choose their answers themselves. What people save becomes part of the process record, which Ask Avala and "Draft with AI" still use. A question typed into Ask Avala is still sent.',
  turnOn: 'Switch on',
  turnOff: 'Switch off',
  /** Said after a switch, in the notice under the buttons. */
  nowOn: 'Switched on. From now on, the AI does not read what people type, say or note in this workspace.',
  nowOff: 'Switched off. Discovery, notes, answers and calls are read by the AI again.',
  /** A member who is not an admin sees the state, and this. */
  adminsOnly: 'Only an admin of this workspace can switch it.',
  /** Who is shown when the record names nobody we can find (an account deleted, or switched by the platform). */
  someone: 'Not recorded',
} as const;

/**
 * The line under the title: "On since 11 December 2026 at 16:40 (UTC+5:30), switched on by Asha Rao." Off with no
 * switch ever recorded says "Off." alone. `nameOf` gives a member's name by id (never an email address); `when` gives
 * a time in the product's form with its zone, passed in so this file reads no clock and no locale.
 */
export function keepStateLine(s: KeepSetting, nameOf: (id: string) => string | null | undefined, when: (iso: string) => string): string {
  const state = s.on ? 'On' : 'Off';
  if (!s.at) return `${state}.`;
  const who = (s.byId && nameOf(s.byId)?.trim()) || KEEP_SWITCH.someone;
  const name = /@/.test(who) ? KEEP_SWITCH.someone : who;
  return `${state} since ${when(s.at)}, switched ${s.on ? 'on' : 'off'} by ${name}.`;
}

/**
 * The privacy page's sentence (choice 7 of the plan), in its "AI processing" section since the twenty-second release's
 * own commit, which set `UPDATED.privacy` to that day. `domain/site/trust.ts` shows it from here, so it is written once.
 */
export const KEEP_PRIVACY_SENTENCE = 'A workspace can stop the AI reading what people type, say or note in Discovery, answers and calls. The documents it uploads are still read, and so is the process record its people have saved.';
