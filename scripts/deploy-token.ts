// The deploy's own check of its token, before the first function (.github/workflows/deploy-functions.yml). The
// workflow asks Supabase with the token and hands this script only the answer: "unset", a status code, or "000"
// for no answer. Refused, it writes what the owner must do and ends with exit code 1, so no function is touched.
// Rules and words: domain/site/deployToken.ts.
//
//   node scripts/deploy-token.ts <answer>
import fs from 'node:fs';
import { deployGate, readAnswer } from '../domain/site/deployToken.ts';

// The secret's name, for the owner's steps (the token itself never reaches this script).
const gate = deployGate(readAnswer(process.argv[2]), 'SUPABASE_ACCESS_TOKEN');
console.log(gate.annotation);
const out = process.env.GITHUB_STEP_SUMMARY;
if (out) fs.appendFileSync(out, `${gate.summary}\n\n`);
else console.log(gate.summary);
process.exit(gate.goOn ? 0 : 1);
