// Reads "Call measure" files downloaded from real calls and prints one table of measures 4, 5 and 6 across them
// (eval/discovery/call/measures.ts). No AI is called and nothing is sent anywhere; it reads the files named.
//   node eval/discovery/call/read-measures.ts call-measure-2026-12-11.json call-measure-2026-12-12.json …
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { measureTable, tableText } from './measures.ts';

const paths = process.argv.slice(2);
if (!paths.length) {
  console.error('Name one or more "Call measure" files: node eval/discovery/call/read-measures.ts call-measure-….json');
  process.exit(2);
}
const files = paths.map(p => {
  try { return { name: basename(p), json: JSON.parse(readFileSync(p, 'utf8')) as unknown }; }
  catch { return { name: basename(p), json: null }; }
});
process.stdout.write(tableText(measureTable(files)));
