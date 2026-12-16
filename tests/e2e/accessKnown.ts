// The faults every-screen-access.spec.ts knows of and does not fail on: each serious or critical fault the automatic
// checker finds today that is not fixed yet, with the screen, the widths, who owns its fix and what it is. The
// draft accessibility statement (claude/accessibility-statement-13-dec.md in the project) lists the same.
// Take an entry out once its fault is fixed: the spec fails while an entry is no longer found.

export type Finding = {
  screen: string;
  width: number;
  rule: string;
  impact: 'minor' | 'moderate' | 'serious' | 'critical';
  help: string;
  count: number;
  targets: string[];
};

export type Known = {
  screen: string;
  rule: string;
  widths: number[];
  /** Who fixes it: the pull request or the part of the product that owns the screen. */
  owner: string;
  what: string;
};

export const knownKey = (screen: string, rule: string) => `${screen}|${rule}`;

export const KNOWN: Known[] = [];
