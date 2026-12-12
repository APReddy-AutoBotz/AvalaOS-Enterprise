// Made-up emails for the email reader's tests (`parsers/eml.ts`), written as mail programs write them. Every name,
// address and company here is made up.
const enc = new TextEncoder();
const crlf = (s: string) => s.replace(/\r?\n/g, '\r\n');

export interface MadeUpPart { type: string; body: string; encoding?: 'base64' | 'quoted-printable'; disposition?: string; headers?: string }

/** One email: its headers, then a body or parts (multipart/mixed unless `multipart` says otherwise). */
export function eml(o: { from?: string; to?: string; subject?: string; date?: string; body?: string; type?: string; parts?: MadeUpPart[]; multipart?: string; headers?: string }): Uint8Array {
  const head = [
    o.from !== undefined ? `From: ${o.from}` : 'From: Meera Iyer <meera.iyer@made-up.example>',
    `To: ${o.to ?? 'AP Team <ap-team@made-up.example>'}`,
    `Subject: ${o.subject ?? 'Made-up: invoice approvals this month'}`,
    `Date: ${o.date ?? 'Fri, 12 Dec 2026 10:15:00 +0530'}`,
    'Message-ID: <made-up-1@made-up.example>',
    'MIME-Version: 1.0',
    ...(o.headers ? [o.headers] : []),
  ];
  if (!o.parts) return enc.encode(crlf(`${head.join('\n')}\nContent-Type: ${o.type ?? 'text/plain; charset=utf-8'}\n\n${o.body ?? ''}`));
  const boundary = 'made-up-boundary-1';
  const parts = o.parts.map(p => `--${boundary}\nContent-Type: ${p.type}\n${p.encoding ? `Content-Transfer-Encoding: ${p.encoding}\n` : ''}${p.disposition ? `Content-Disposition: ${p.disposition}\n` : ''}${p.headers ? `${p.headers}\n` : ''}\n${p.body}\n`).join('');
  return enc.encode(crlf(`${head.join('\n')}\nContent-Type: ${o.multipart ?? 'multipart/mixed'}; boundary="${boundary}"\n\nThis is a multi-part message.\n${parts}--${boundary}--\n`));
}

/** A reply with two earlier messages quoted under it, as Gmail and Apple Mail quote them, and a signature. */
export const THREAD = `Thanks Ravi. Then we park them until the goods receipt is posted.

Meera
--${' '}
Meera Iyer | Manager - Accounts Payable | +91 00000 00000 | meera.iyer@made-up.example

On Thu, 11 Dec 2026 at 16:02, Ravi Kumar <ravi.kumar@made-up.example> wrote:
> Stores post the goods receipt within two working days of delivery.
>
> On Wed, 10 Dec 2026 at 09:30, Meera Iyer <meera.iyer@made-up.example> wrote:
>> Ravi, how long do stores take to post a goods receipt?
>> We see invoices waiting a week.
`;

/** The same thread as Outlook writes it: the earlier message under a "From: … Sent: …" block, not quoted. */
export const OUTLOOK = `Approved. Please post it today.

From: Sunita Rao <sunita.rao@made-up.example>
Sent: Thursday, December 11, 2026 9:00 AM
To: Finance Controller <controller@made-up.example>
Subject: Made-up: non-PO invoice above the limit

Please approve the non-PO invoice from the made-up supplier; it is above INR 5,00,000.
`;

export const base64 = (s: string | Uint8Array) => Buffer.from(typeof s === 'string' ? enc.encode(s) : s).toString('base64').replace(/(.{76})/g, '$1\n');

/** Parts inside parts, `depth` deep. */
export function nestedParts(depth: number, more = ''): Uint8Array {
  let body = `Content-Type: text/plain\n\nMade-up words at the bottom.\n${more}`;
  for (let i = 0; i < depth; i++) body = `Content-Type: multipart/mixed; boundary="b${i}"\n\n--b${i}\n${body}--b${i}--\n`;
  return enc.encode(crlf(`From: Made-up <made-up@made-up.example>\nSubject: Made-up\nDate: Fri, 12 Dec 2026 10:15:00 +0530\nMIME-Version: 1.0\n${body}`));
}

/** A reply chain of `count` messages, each quoting all before it. */
export function longChain(count: number): Uint8Array {
  let text = 'Made-up message 1.';
  for (let i = 2; i <= count; i++) text = `Made-up message ${i}.\n\nOn Fri, 12 Dec 2026 at 10:00, Made-up Person ${i - 1} <p${i - 1}@made-up.example> wrote:\n${text.split('\n').map(l => `> ${l}`).join('\n')}`;
  return eml({ body: text });
}
