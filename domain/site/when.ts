// A moment in the product's own form, with the time zone it is in (review chat, 11 December 2026: Settings → AI
// showed the browser's form, "Dec 11, 2026, 1:54 PM", and a time with no zone). The date as the product writes it
// ("11 December 2026"), the 24-hour clock, and the zone as its distance from UTC, so a time read in India and one
// read in London can be told apart: "11 December 2026 at 13:54 (UTC+5:30)".

/** The zone's distance from UTC at that moment: "UTC", "UTC+5:30", "UTC-5". */
export function zoneWords(d: Date, timeZone?: string): string {
  const part = new Intl.DateTimeFormat('en-GB', { timeZoneName: 'shortOffset', ...(timeZone ? { timeZone } : {}) })
    .formatToParts(d).find(p => p.type === 'timeZoneName')?.value ?? '';
  const offset = part.replace(/^(GMT|UTC)/, '');
  return offset === '' || offset === '+0' || offset === '-0' ? 'UTC' : `UTC${offset}`;
}

/** "11 December 2026 at 13:54 (UTC+5:30)", in the viewer's time zone unless one is given (tests). Empty for no date. */
export function whenWithZone(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const tz = timeZone ? { timeZone } : {};
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', ...tz });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...tz });
  return `${date} at ${time} (${zoneWords(d, timeZone)})`;
}
