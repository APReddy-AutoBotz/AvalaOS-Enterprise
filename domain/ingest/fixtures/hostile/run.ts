// MADE UP FOR AVALA OS: reads one hostile file (`HOSTILE`, by name) in a process of its own, so a reading that hung
// would be stopped from outside (`hostile.test.ts`), and prints what it ended as, how long it took and the memory used.
import { parseFile } from '../../parsers/index.ts';
import { HOSTILE } from './build.ts';

const c = HOSTILE[process.argv[2]];
const [name, bytes] = c.file();
const pdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<never>;
const start = performance.now();
const r = await parseFile({ name, bytes, sourceId: 'hostile' }, { pdfjs });
const ms = Math.round(performance.now() - start);
const mb = Math.round(process.memoryUsage().rss / 1024 / 1024);
process.stdout.write(JSON.stringify({ ms, mb, fileBytes: bytes.length, status: r.status, message: r.status === 'ok' ? undefined : r.message, passages: r.status === 'ok' ? r.segments.length : undefined }));
