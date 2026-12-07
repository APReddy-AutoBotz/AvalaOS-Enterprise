// The line under each box whose words the workspace's AI provider reads (readiness plan
// `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, item 2.1, owner, 6 December 2026): Discovery's own words
// and answers, "Or say it" and "Answer several" in Closing the gaps, and "In your own words" at the start. Names are not
// masked (owner's decision on the privacy rule, 6 December 2026), so the line says they are sent. Since the hold-back
// rule (plan `claude/hold-back-rule-plan-6-dec.md`, part 3; wording for the owner's approval in its pull request) it also
// says what the server holds back, and `heldLine` says, as the person types, what it will hold back of their words.

export const SENT_LINE = "What you type is read by the workspace's AI provider. Names and email addresses are sent as typed; card, bank account, identity and phone numbers, keys and passwords are held back where recognised. Leave out personal data the process does not need.";
