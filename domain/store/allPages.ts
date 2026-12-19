// Every row of a read, page by page (round 3 of 11 to 12 December 2026, with the review's ask of the 12th). The
// server answers at most so many rows a request without saying so (1,000 on Supabase today; domain/ai/usage.ts says
// the same of AI use). A page that comes back short does not mean the read is over, since the server may answer fewer
// than were asked; so the next page starts after the rows received, and the read ends at an empty page. Pure: the
// page function does the reading.

/** A read of rows `from` to `to`, both counted from 0, as PostgREST's range. */
export type PageRead<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>;

/**
 * Asks `size` rows at a time, each page starting after the rows received so far, until a page comes back empty.
 * An error stops the read and is handed to `fail`, which throws. The read's order must be total (end with the id),
 * or a row could be missed or read twice between pages.
 */
export async function allPages<T>(page: PageRead<T>, fail: (error: unknown) => never, size = 1000): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + size - 1);
    if (error) fail(error);
    const rows = data ?? [];
    if (!rows.length) return out;
    out.push(...rows);
  }
}
