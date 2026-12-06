// What a screen reader hears when Discovery moves to the next card (readiness plan
// `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, item 7.2, owner, 6 December 2026): the card's place in
// the round, its group and its question, in one polite announcement. Screens only: no server function loads this file.

export function cardAnnouncement(n: number, of: number, group: string, question: string): string {
  return `Question ${n} of ${of} · ${group}: ${question}`;
}
