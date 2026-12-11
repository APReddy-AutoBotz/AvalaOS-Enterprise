// The switch in Settings → AI that keeps what people type, say or note away from the AI (the owner's yes to #383,
// choice 4A, 11 December 2026; plan claude/keep-from-ai-plan-10-dec.md). A workspace admin turns it on or off; the
// database records who and when (migration keep_from_ai_who). The server functions do the keeping
// (domain/ai/keepFromAi.ts); this file holds only the words and the line that says who switched it.
//
// Every sentence here is proposed to the owner (the pull request lists them) and may change on his word.

/** The setting as Settings → AI shows it. `byId` and `at` say who last switched it and when; both null if nobody has. */
export interface KeepSetting { on: boolean; byId: string | null; at: string | null }

export const KEEP_SWITCH = {
  title: 'Keep what people type, say or note away from the AI',
  /** What it does, under the title. */
  what: 'When this is on, Avala OS sends the AI nothing a person types or says in Discovery, no notes pasted to answer questions, no answer typed in Ask Avala\'s Questions tab and no notes from a call. Spoken answers are not written down.',
  /** What still works: the one line the owner asked for. */
  stillWorks: 'Still works: the documents you upload are read, and people type and choose their answers themselves.',
  turnOn: 'Switch on',
  turnOff: 'Switch off',
  /** Said after a switch, in the notice under the buttons. */
  nowOn: 'Switched on. From now on, nothing people type, say or note in this workspace is sent to the AI.',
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
 * The privacy page's sentence (choice 7 of the plan), prepared now and added only by the release's own commit that
 * carries the switch, with `UPDATED.privacy` set to that day. Not shown anywhere before then.
 */
export const KEEP_PRIVACY_SENTENCE = 'A workspace can keep what people type, say or note in Discovery, answers and calls away from the AI; the documents it uploads are still read.';
