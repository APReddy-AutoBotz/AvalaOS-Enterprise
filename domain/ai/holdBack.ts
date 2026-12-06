// The hold-back rule (plan `claude/hold-back-rule-plan-6-dec.md`, approved by the owner on 6 December 2026, with email
// addresses sent as typed, phone numbers held back, IFSC codes and business numbers not, and pasted keys and passwords
// held back as `[secret N]`). Before any text leaves Avala OS for an AI provider, numbers that identify a payment card,
// a bank account or a person, and secrets pasted by mistake, are replaced by a placeholder; when the answer comes back,
// the person's own values are put back in place of any placeholder it repeats. Names, email addresses and business
// figures are never held back. One rule, shared by the server functions (which enforce it) and the browser (which
// shows the person what will be held back). Pure: no I/O.
//
// Each kind needs its shape and a proof (a checksum, a card prefix, or a cue word just before it), so that volumes,
// amounts, dates, PO, invoice, GL and supplier numbers, transaction codes and version numbers do not match.

export type HeldKind = 'card' | 'bank_account' | 'bank_code' | 'identity' | 'phone' | 'secret';

export interface Found { kind: HeldKind; start: number; end: number }

export const HOLD_BACK = { version: 1 } as const;

/** The words a placeholder and the line use for each kind: `[bank account number 2]`. */
export const HELD_LABEL: Record<HeldKind, { one: string; many: string }> = {
  card: { one: 'card number', many: 'card numbers' },
  bank_account: { one: 'bank account number', many: 'bank account numbers' },
  bank_code: { one: 'bank code', many: 'bank codes' },
  identity: { one: 'identity number', many: 'identity numbers' },
  phone: { one: 'phone number', many: 'phone numbers' },
  secret: { one: 'secret', many: 'secrets' },
};
const KIND_ORDER: HeldKind[] = ['card', 'bank_account', 'bank_code', 'identity', 'phone', 'secret'];
const LABEL_KIND = new Map(KIND_ORDER.map(k => [HELD_LABEL[k].one, k] as const));
const PLACEHOLDER = /\[(card number|bank account number|bank code|identity number|phone number|secret) (\d+)\]/g;

// ---- checks ----

const digitsOf = (s: string) => s.replace(/\D/g, '');

export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return digits.length > 0 && sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of v) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

export function abaValid(d: string): boolean {
  if (!/^\d{9}$/.test(d)) return false;
  const n = [...d].map(Number);
  return (3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8])) % 10 === 0;
}

const V_D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const V_P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
/** Aadhaar's check digit (Verhoeff). */
export function verhoeff(digits: string): boolean {
  let c = 0;
  [...digits].reverse().forEach((ch, i) => { c = V_D[c][V_P[i % 8][Number(ch)]]; });
  return digits.length > 0 && c === 0;
}

/** The card schemes' leading digits: Visa, Mastercard, Amex, Discover, JCB, RuPay. */
const CARD_PREFIX = /^(?:4|5[1-5]|2(?:22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)|3[47]|6011|65|35|60|652|508)/;

// ---- cue words just before a number ----

function before(text: string, start: number, words: number): string {
  const head = text.slice(Math.max(0, start - 160), start).toLowerCase();
  return head.split(/\s+/).filter(Boolean).slice(-words).join(' ');
}
const CARD_CUE = /\b(card|visa|mastercard|master card|amex|american express|rupay|credit|debit)\b/;
// A cue that says bank is enough whoever holds the account: a supplier's, vendor's or customer's bank account is held
// back too (owner, 6 December 2026). A cue that only says "account" counts unless a ledger or party word is with it,
// so "vendor account number 100234" (a supplier's number in the ERP) and "GL account 400000" stay as written.
const BANK_SAYS_BANK = /(bank account|bank details|bank a\/c|beneficiary|savings account|current account)/;
const BANK_CUE = /(account (number|no\b|#)|a\/c|\bacct\b|account no\.)/;
const LEDGER = /(\bgl\b|g\/l|general ledger|\bledger\b|cost cent(re|er)|vendor|supplier|customer)/;
const SORT_CUE = /sort code/;
const ROUTING_CUE = /\b(routing|aba)\b/;
const AADHAAR_CUE = /\b(aadhaar|aadhar|uid|uidai)\b/;
const PHONE_CUE = /\b(phone|mobile|tel|telephone|call|whatsapp|contact|cell)\b/;
const SECRET_CUE = /\b(password|passwd|pwd|passcode|api key|secret|token)\b/;
const NI_CUE = /(\bni\b|\bnino\b|national insurance)/;

// ---- the detectors, in order; a later one never takes what an earlier one found ----

type Detector = (text: string) => Found[];

function each(text: string, re: RegExp, keep: (m: RegExpExecArray) => Found | null): Found[] {
  const out: Found[] = [];
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  for (let m = g.exec(text); m; m = g.exec(text)) {
    const f = keep(m);
    if (f) out.push(f);
    if (m[0].length === 0) g.lastIndex++;
  }
  return out;
}

const secrets: Detector = text => [
  ...each(text, /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/, m => ({ kind: 'secret', start: m.index, end: m.index + m[0].length })),
  ...each(text, /(?<![A-Za-z0-9_])(?:sk-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})(?![A-Za-z0-9_])/, m => ({ kind: 'secret', start: m.index, end: m.index + m[0].length })),
  // "password: …", "the API key is …": the value only, when it looks like one (no spaces, 6 or more characters).
  ...each(text, /\b(password|passwd|pwd|passcode|api key|secret|token)\b(\s+(?:is|was)\s+|\s*[:=]\s*)["'“]?([^\s"'”]{6,})/i, m => {
    const value = m[3].replace(/[.,;)]+$/, '');
    if (!/[0-9]/.test(value) && !/[^A-Za-z]/.test(value)) return null; // a plain word ("password is required") is not one
    const start = m.index + m[0].length - m[3].length;
    return { kind: 'secret', start, end: start + value.length };
  }),
];

const ibans: Detector = text => each(text, /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?(?![A-Za-z0-9])/, m =>
  ibanValid(m[0]) ? { kind: 'bank_account', start: m.index, end: m.index + m[0].length } : null);

const cards: Detector = text => each(text, /(?<![\w.,/-])\d(?:[ -]?\d){12,18}(?![\w/-]|[.,]\d)/, m => {
  const d = digitsOf(m[0]);
  if (d.length < 13 || d.length > 19 || !luhn(d)) return null;
  if (!CARD_PREFIX.test(d) && !CARD_CUE.test(before(text, m.index, 5))) return null;
  return { kind: 'card', start: m.index, end: m.index + m[0].length };
});

const identities: Detector = text => [
  // Aadhaar grouped 4-4-4 counts alone; ungrouped it needs its word.
  ...each(text, /(?<![\w-])[2-9]\d{3}[ -]\d{4}[ -]\d{4}(?![\w-])/, m =>
    verhoeff(digitsOf(m[0])) ? { kind: 'identity', start: m.index, end: m.index + m[0].length } : null),
  ...each(text, /(?<![\w-])[2-9]\d{11}(?![\w-])/, m =>
    verhoeff(m[0]) && AADHAAR_CUE.test(before(text, m.index, 5)) ? { kind: 'identity', start: m.index, end: m.index + m[0].length } : null),
  // PAN: five letters (the fourth a holder type), four digits, one letter.
  ...each(text, /(?<![A-Za-z0-9])[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z](?![A-Za-z0-9])/, m => ({ kind: 'identity', start: m.index, end: m.index + m[0].length })),
  // US Social Security number.
  ...each(text, /(?<![\w-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/, m => ({ kind: 'identity', start: m.index, end: m.index + m[0].length })),
  // UK National Insurance number: only with its word just before it, as ungrouped Aadhaar (owner, 6 December 2026),
  // since its shape is also a ticket or change number ("SR123456A", "CR 12 34 56 B").
  ...each(text, /(?<![A-Za-z0-9])(?!BG|GB|NK|KN|TN|NT|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D](?![A-Za-z0-9])/, m =>
    NI_CUE.test(before(text, m.index, 4)) ? { kind: 'identity', start: m.index, end: m.index + m[0].length } : null),
];

const bankNumbers: Detector = text => [
  ...each(text, /(?<![\w/.+-])\d(?:[ -]?\d){5,17}(?![\w/-]|[.,]\d)/, m => {
    const words = before(text, m.index, 6);
    const bank = BANK_SAYS_BANK.test(words) || (BANK_CUE.test(words) && !LEDGER.test(words));
    return bank ? { kind: 'bank_account', start: m.index, end: m.index + m[0].length } : null;
  }),
  ...each(text, /(?<![\w-])\d{2}-\d{2}-\d{2}(?![\w-])/, m =>
    SORT_CUE.test(before(text, m.index, 4)) ? { kind: 'bank_account', start: m.index, end: m.index + m[0].length } : null),
  ...each(text, /(?<![\w-])\d{9}(?![\w-])/, m =>
    abaValid(m[0]) && ROUTING_CUE.test(before(text, m.index, 5)) ? { kind: 'bank_code', start: m.index, end: m.index + m[0].length } : null),
];

const phones: Detector = text => [
  ...each(text, /(?<![\w+])\+\d[\d ()-]{6,20}\d(?![\w])/, m => {
    const n = digitsOf(m[0]).length;
    return n >= 8 && n <= 15 ? { kind: 'phone', start: m.index, end: m.index + m[0].length } : null;
  }),
  ...each(text, /(?<![\w+-])(?:0[ -]?)?(?:[6-9]\d{4}[ -]?\d{5}|\d{4}[ -]?\d{6})(?![\w-])/, m => {
    const d = digitsOf(m[0]);
    const ok = (d.length === 10 && /^[6-9]/.test(d)) || (d.length === 11 && d.startsWith('0'));
    return ok && PHONE_CUE.test(before(text, m.index, 5)) ? { kind: 'phone', start: m.index, end: m.index + m[0].length } : null;
  }),
];

// A number after a bank-account word is a bank account even when it passes the card check ("credit a/c no. …"); a
// number written with its country code is a phone before it can be read as an account.
const DETECTORS: Detector[] = [secrets, ibans, phones, bankNumbers, cards, identities];

/** Where the rule finds something to hold back, in order, never overlapping. Never log or return the values. */
export function findHeld(text: string): Found[] {
  const taken: Found[] = [];
  for (const detect of DETECTORS) {
    for (const f of detect(text)) {
      if (!taken.some(t => f.start < t.end && t.start < f.end)) taken.push(f);
    }
  }
  return taken.sort((a, b) => a.start - b.start);
}

export type HeldCounts = Partial<Record<HeldKind, number>>;
export interface HeldTexts { texts: string[]; restore: Map<string, string>; counts: HeldCounts }

/**
 * One call's texts held back together: the same value gets the same placeholder across all of them (numbered by first
 * appearance per kind), so a text that has not changed is framed the same way each time. `restore` is for this call only
 * and is never stored or logged; `counts` is what may be (occurrences by kind).
 */
export function holdBackTexts(texts: string[], previous?: HeldTexts): HeldTexts {
  const restore = new Map(previous?.restore);
  const byValue = new Map<string, string>([...restore].map(([p, v]) => [`${kindOfPlaceholder(p)}\u0000${v}`, p]));
  const next = new Map<HeldKind, number>();
  for (const p of restore.keys()) { const k = kindOfPlaceholder(p)!; next.set(k, Math.max(next.get(k) ?? 0, Number(p.match(/(\d+)\]$/)![1]))); }
  const counts: HeldCounts = { ...previous?.counts };
  const out = texts.map(text => {
    const found = findHeld(text);
    if (!found.length) return text;
    let s = '';
    let at = 0;
    for (const f of found) {
      const value = text.slice(f.start, f.end);
      const key = `${f.kind}\u0000${value}`;
      let placeholder = byValue.get(key);
      if (!placeholder) {
        const n = (next.get(f.kind) ?? 0) + 1;
        next.set(f.kind, n);
        placeholder = `[${HELD_LABEL[f.kind].one} ${n}]`;
        byValue.set(key, placeholder);
        restore.set(placeholder, value);
      }
      counts[f.kind] = (counts[f.kind] ?? 0) + 1;
      s += text.slice(at, f.start) + placeholder;
      at = f.end;
    }
    return s + text.slice(at);
  });
  return { texts: out, restore, counts };
}

/** `holdBackTexts` over segments' text, keeping every other field. */
export function holdBackSegments<T extends { text: string }>(segments: T[], previous?: HeldTexts): { segments: T[]; held: HeldTexts } {
  const held = holdBackTexts(segments.map(s => s.text), previous);
  return { segments: segments.map((s, i) => (held.texts[i] === s.text ? s : { ...s, text: held.texts[i] })), held };
}

function kindOfPlaceholder(p: string): HeldKind | undefined {
  const m = /^\[(.+) \d+\]$/.exec(p);
  return m ? LABEL_KIND.get(m[1]) : undefined;
}

/** Puts the person's values back in every string of a reply, by exact placeholder only; others are left as they came. */
export function restoreHeld<T>(data: T, restore: Map<string, string>): T {
  if (!restore.size) return data;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(PLACEHOLDER, p => restore.get(p) ?? p);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(data) as T;
}

/** Counts of what was found in some text, for the line under a box. */
export function heldCounts(text: string): HeldCounts {
  const counts: HeldCounts = {};
  for (const f of findHeld(text)) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
  return counts;
}

/** "Held back before sending: 1 card number, 2 bank account numbers." Counts only; '' when nothing is held back. */
export function heldLine(counts: HeldCounts): string {
  const parts = KIND_ORDER.filter(k => (counts[k] ?? 0) > 0).map(k => `${counts[k]} ${counts[k] === 1 ? HELD_LABEL[k].one : HELD_LABEL[k].many}`);
  return parts.length ? `Held back before sending: ${parts.join(', ')}.` : '';
}
