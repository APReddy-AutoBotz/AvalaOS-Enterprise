// The line under each box whose words the workspace's AI provider reads (readiness plan
// `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, item 2.1, owner, 6 December 2026): Discovery's own words
// and answers, "Or say it" and "Answer several" in Closing the gaps, and "In your own words" at the start. Names are not
// masked (owner's decision on the privacy rule, 6 December 2026), so the line says they are sent. When the shared rule
// that holds numbers back is released (tranche 4, `domain/ai/holdBack.ts`), this line says what it holds back.

export const SENT_LINE = "What you type is read by the workspace's AI provider, names included. Leave out account numbers, bank details and personal data the process does not need.";
