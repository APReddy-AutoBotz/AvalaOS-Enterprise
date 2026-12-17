// The Portfolio as a file (night plan 3 of 13 December 2026, third chat, task 3; kept open for the owner): "Download
// (CSV)" of what the Portfolio shows, a row per process: where it stands and its status, the recommendation, the hours
// as the page writes them, its owner by name, its open questions and its approved version. No email address anywhere
// in the file: an owner written with one keeps the name and loses the address. Opened in Excel or Google Sheets.

/** One process as the file holds it; every value as a person reads it. */
export interface PortfolioCsvRow {
  /** Its place in the Portfolio's ranking; null for a process the ranking leaves out. */
  rank: number | null;
  name: string;
  /** In the comparison, the approach decided by a person, documented as it is, or no steps yet. */
  stage: string;
  /** As the lists and the process page say it: "Working draft", "Approved version 1 · unapproved changes". */
  status: string;
  recommendation: string;
  stepsThatFit: string;
  /** As the Portfolio writes them: "Up to 13,760", "4,800–6,000", "Not known". */
  hours: string;
  owner: string;
  questionsNow: number | null;
  answersToConfirm: number | null;
  canWait: number | null;
  /** "Version 2", or empty before the first approval. */
  approvedVersion: string;
}

export const PORTFOLIO_CSV_HEADINGS = ['Rank', 'Process', 'Stage', 'Status', 'Recommendation', 'Steps that fit', 'Hours a year', 'Owner', 'Questions to answer now', 'Answers to confirm', 'Can wait until sign-off', 'Approved version'] as const;

export const PORTFOLIO_CSV_WORDS = {
  button: 'Download (CSV)',
  title: 'Every process as the Portfolio shows it, for Excel or Google Sheets',
  inComparison: 'In the comparison',
  decided: 'Approach decided by a person',
  asIs: 'Documented as it is',
  noSteps: 'No steps yet',
  notRecorded: 'Not recorded',
} as const;

const ADDRESS = /[^\s<>(),;:"']+@[^\s<>(),;:"']+\.[^\s<>(),;:"']+/g;

/**
 * A text without any email address: the address and its brackets go, the name stays ("Priya Sharma
 * <priya@example.com>" reads "Priya Sharma"). Nothing left: null.
 */
export function withoutAddresses(text: string | null | undefined): string | null {
  if (!text) return null;
  if (!text.includes('@')) return text;
  const t = text.replace(/<\s*[^>]*@[^>]*>/g, '').replace(/\(\s*[^)]*@[^)]*\)/g, '').replace(ADDRESS, '').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '').trim();
  return t || null;
}

/**
 * One cell as a spreadsheet reads it safely: quoted when it holds a comma, a quote or a line break, and a text that
 * starts as a formula would ("=", "+", "-", "@", a tab) is kept as text with a leading apostrophe, so opening the
 * file never runs anything. Any email address is taken out, whatever the column.
 */
export function cell(value: string | number | null): string {
  if (value === null) return '';
  let t = typeof value === 'number' ? String(value) : withoutAddresses(value) ?? '';
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** The file: a header row, a row per process, Windows line ends and a byte-order mark, as Excel opens UTF-8. */
export function portfolioCsv(rows: PortfolioCsvRow[]): string {
  const lines = [PORTFOLIO_CSV_HEADINGS.map(h => cell(h)).join(',')];
  for (const r of rows) {
    lines.push([
      r.rank, r.name, r.stage, r.status, r.recommendation, r.stepsThatFit, r.hours, withoutAddresses(r.owner) ?? PORTFOLIO_CSV_WORDS.notRecorded,
      r.questionsNow, r.answersToConfirm, r.canWait, r.approvedVersion,
    ].map(cell).join(','));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** The file's name, with the day it was made. */
export const portfolioFileName = (day: string) => `Portfolio ${day}.csv`;
