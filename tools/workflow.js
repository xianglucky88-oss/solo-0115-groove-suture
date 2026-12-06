import assert from 'node:assert/strict';
import { cases } from '../src/demo/checks.js';

const selected = process.argv[2];
if (selected === undefined) throw new Error('请指定工作流标识');
const names = selected === 'all' ? Object.keys(cases) : [selected];
for (const name of names) {
  if (!Object.hasOwn(cases, name)) throw new Error(`未知工作流 ${name}`);
  const output = await cases[name](assert);
  console.log(JSON.stringify({ workflow: name, ...output }));
}
