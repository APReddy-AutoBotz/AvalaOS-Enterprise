// node eval/results/cli.ts <name>=<log file> [<name>=<log file> …]
// Reads each log (a downloaded GitHub job log, or a run's printed output) and prints one table of the measures'
// results against their targets (eval/results/read.ts). No AI is called and nothing is sent anywhere.
import fs from 'node:fs';
import { readLogs, renderTable } from './read.ts';

const args = process.argv.slice(2);
if (!args.length) {
  console.error('Give each log as name=path, for example: several-before=logs/several.txt interview-hr=logs/interview-hr.txt');
  process.exit(1);
}
const logs = args.map(a => {
  const at = a.indexOf('=');
  const [run, path] = at > 0 ? [a.slice(0, at), a.slice(at + 1)] : [a, a];
  return { run, text: fs.readFileSync(path, 'utf8') };
});
console.log(renderTable(readLogs(logs)));
