// The requirements assistant shown as an illustration (design review, 20 December 2026): the product's own card for an
// answer found in the sources (journey/process/FoundAnswers.tsx) and its buttons for a question that goes back to people
// (journey/process/GapsAssistant.tsx), filled in from the sample: the exception "Suspected duplicate" and the row of the
// procedure's Table 5 that names who handles it; then one of the sample's own open questions, which its documents do not
// answer, as it goes to people. Every word in it but the caption is one the product shows.
export const FOUND = {
  tile: 'Found in your sources: confirm',
  question: 'Who handles the exception "Suspected duplicate"?',
  quote: 'Suspected duplicate | Do not post; confirm with vendor | AP Clerk',
  source: '04 SOP FIN AP 004 vendor invoice processing, Table 5',
  records: 'AP Clerk',
  placeholder: 'Type the answer as you would say it, or press the microphone and speak',
  // The second card: a question the sample's documents leave open, from its own open questions, as Closing the gaps asks it.
  asked: 'What turnaround should buyers meet when AP refers a variance?',
};
