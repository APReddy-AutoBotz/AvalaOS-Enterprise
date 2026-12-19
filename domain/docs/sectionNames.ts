// What a section's title says it is about, where its number is only a place in a list (commentPlace.ts and
// editPlace.ts). No imports, so the two can share it. A requirement keeps its code whatever its words; an automation
// unit is numbered by its place, so only its whole title tells it.
export const REQUIREMENT = /^((?:BR|FR|NFR)-\d+)(?=\s|$)/;
export const UNIT = /^AU-\d+(?=\s|$)/;
/** The FRD's section after its last requirement: its number follows how many there are. */
export const SOURCE_REMOVED = 'Requirements whose source was removed';
/** The closing list of open items, which takes no edit. */
export const CLOSING_LIST = /^Open (gaps|questions|design decisions)/;
