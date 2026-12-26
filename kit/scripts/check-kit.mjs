// Fails if the kit's files differ from those copied from web-dev, so that fixes
// are made there and reach every app. kit.json is written by scripts/copy-kit.mjs.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { revision, files } = JSON.parse(readFileSync(new URL('kit.json', root), 'utf8'));
let changed = 0;
for (const [file, expected] of Object.entries(files)) {
  let actual = 'missing';
  try {
    actual = createHash('sha256').update(readFileSync(new URL(file, root))).digest('hex');
  } catch {}
  if (actual !== expected) {
    changed++;
    console.error(`kit/${file} ${actual === 'missing' ? 'is missing' : 'was changed here'}`);
  }
}
console.log(`kit from web-dev ${revision.slice(0, 7)}: ${changed} files differ`);
process.exitCode = changed ? 1 : 0;
