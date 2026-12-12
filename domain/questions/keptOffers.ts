// What my screens say up front when the workspace keeps a person's words away from the AI (#383, choice 3B: the
// screens say it before a person tries; night of 11 to 12 December 2026, second chat, block 1). Each line says why,
// and what still works. Each promise is only about the screen it is on, and the server keeps it: with the setting
// on, `journey-ai` refuses a call holding a person's words or a recording (`keptFromAi`, domain/ai/keepFromAi.ts).
//
// KEPT_OFFERS lists every place these screens offer to read a person's words or to hear them; keptOffers.test.ts
// fails when a screen gains one that is not listed here, so a new one cannot be left out of the setting.

export const KEPT_LINES = {
  /** In place of the microphone, wherever an answer box has one. */
  voice: 'This workspace does not let the AI hear spoken answers, so there is no microphone here. Typing works.',
  /** Closing the gaps, a question that needs a choice: in place of "Or say it" and "Fill in from my answer". */
  fill: 'This workspace does not let the AI read answers people type or say, so nothing is filled in for you. Choose the answer above and save it.',
  /** Closing the gaps: in place of the tab "Several at once". */
  several: 'This workspace does not let the AI read pasted notes, so several questions cannot be answered from them at once. Answer the questions one at a time here.',
  /** Ask Avala's Questions tab: in place of "Read my answer". */
  interview: 'This workspace does not let the AI read answers people type or say, so answers are not read here. Answer this question in Closing the gaps, on the Documents or Assessment stage, where you choose or type the answer and save it yourself.',
  /** Discovery, before a first reading: in place of "In your own words" and "Save and read it". */
  describe: 'This workspace does not let the AI read what people type or say in Discovery, so Ask Avala cannot read a description here. Add your documents on the Sources stage, or add the steps yourself on the Process stage.',
  /** Discovery, after a reading: in place of "Read it again" and "Save and read it again". */
  again: 'This workspace does not let the AI read what people type or say in Discovery, so the description is not read again. Add steps yourself on the Process stage.',
  /** Discovery, a card answered in words: in place of "Read my answer". */
  card: 'This workspace does not let the AI read answers people type or say, so this answer is not read. Leave the question with someone, or skip it.',
  /** Discovery: in place of "Update the draft from your answers". Answers kept with the session stay kept. */
  update: 'This workspace does not let the AI read answers people type or say, so the draft is not updated from them. The answers stay kept with this session.',
  /** "Tell us in your own words" on the Sources stage: in place of "Start with Ask Avala". */
  startWithAsk: 'This workspace does not let the AI read what people type or say, so Ask Avala cannot ask you about the process here.',
  /** "Tell us in your own words", under "Save as the first source". */
  ownWordsKept: 'Your words are kept as the first source. This workspace does not let the AI read them, so add the steps yourself on the Process stage.',
} as const;

export type KeptPlace = keyof typeof KEPT_LINES | 'noticing';

/**
 * Every place my screens send a person's words or voice to the AI, by file: the calls (`runAiTask(`, a reading's
 * `startExtraction(`, Discovery's `callAi(` and `noticeSaid(`) and the microphones (`voiceProps(`), each with what the
 * setting does there. The test counts the calls in each file and fails when they differ from this list.
 */
export const KEPT_OFFERS: Record<string, { calls: Record<string, number>; places: KeptPlace[] }> = {
  'journey/process/DiscoveryPanel.tsx': {
    // runAiTask: callAi's own and the noticing's; noticeSaid: the description's and the answers'; startExtraction:
    // every reading (first, again, add, update); callAi: a card read; voiceProps: the boxes' microphone.
    calls: { 'runAiTask(': 2, 'noticeSaid(': 2, 'startExtraction(': 1, 'callAi(': 1, 'voiceProps(': 1 },
    places: ['describe', 'again', 'card', 'update', 'noticing', 'voice'],
  },
  'journey/process/GapsAssistant.tsx': { calls: { 'runAiTask(': 1, 'voiceProps(': 2 }, places: ['fill', 'several', 'voice'] },
  'journey/process/InterviewPanel.tsx': { calls: { 'runAiTask(': 1, 'voiceProps(': 1 }, places: ['interview', 'voice'] },
  'journey/process/AnswerFromNotes.tsx': { calls: { 'runAiTask(': 1, 'voiceProps(': 1 }, places: ['several', 'voice'] },
  'journey/process/StartInOwnWords.tsx': { calls: { 'voiceProps(': 1 }, places: ['startWithAsk', 'ownWordsKept', 'voice'] },
};
