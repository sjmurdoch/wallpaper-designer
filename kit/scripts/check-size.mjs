// Fails if the built JavaScript is over budget, gzipped as GitHub Pages sends it.
// Usage: node kit/scripts/check-size.mjs <dist> <kilobytes>

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const [dir, limit] = [process.argv[2] ?? 'dist', Number(process.argv[3] ?? 100)];
const files = readdirSync(dir, { recursive: true }).filter((file) => /\.m?js$/.test(file));
if (!files.length) throw new Error(`no JavaScript in ${dir}: was it built?`);
let total = 0;
for (const file of files) {
  const size = gzipSync(readFileSync(join(dir, file))).length / 1000;
  total += size;
  console.log(`${size.toFixed(1).padStart(8)} kB  ${file}`);
}
console.log(`${total.toFixed(1).padStart(8)} kB  total, limit ${limit}`);
if (!(total <= limit)) process.exitCode = 1;
