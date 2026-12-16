// A board of thousands (plan `claude/plan-12-to-13-dec.md`, third chat, block 3). A board reads its cards without
// their long texts, the description and the acceptance criteria, which only an item's panel shows; the panel reads
// them when it opens. Past a few hundred items the cards are read in pages, so a board past the server's 1,000 rows
// a request is read whole. Pure rules here.
import type { WorkItem } from './board.ts';

/** How many cards a page of the board's read asks for. */
export const CARD_PAGE = 500;

/** An item as a card: everything a card, its lane, its counts, the search and the filters read; no long texts. */
export const asCard = (i: WorkItem): WorkItem => ({ ...i, description: '', acceptance: [] });

/** The board's items with `full` (an item read whole, or saved) in its card's place; the order and every other card unchanged. */
export const withFull = (cards: readonly WorkItem[], full: WorkItem): WorkItem[] => cards.map(c => (c.id === full.id ? full : c));
