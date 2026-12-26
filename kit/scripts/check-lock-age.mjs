// Fails if package-lock.json holds any package published in the last 7 days.
//
// npm's min-release-age stops `npm install` choosing one, but `npm ci` installs
// whatever is locked without checking, so CI has to.
//
// To accept one early, usually a security fix, add it to lock-exceptions.json:
//   { "vite@8.4.6": "Fixes CVE-…; changes reviewed" }

import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DAY = 24 * 60 * 60 * 1000;
const REGISTRY = 'https://registry.npmjs.org/';

/** The packages in a lockfile, as { name, version }, and any from elsewhere. */
export function lockedPackages(lock) {
  const packages = new Map();
  const foreign = [];
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.link) continue;
    const name = entry.name ?? path.split('node_modules/').pop();
    if (!entry.resolved?.startsWith(REGISTRY)) foreign.push(`${name}: ${entry.resolved ?? 'no source'}`);
    else packages.set(`${name}@${entry.version}`, { name, version: entry.version });
  }
  return { packages: [...packages.values()], foreign };
}

/** Why a package is not acceptable, or undefined if it is. */
export function problem(published, now, days) {
  if (!published) return 'publication date unknown';
  const age = (now - Date.parse(published)) / DAY;
  return age >= days ? undefined : `published ${age.toFixed(1)} days ago`;
}

async function publicationDates(names) {
  const dates = new Map();
  const queue = [...names];
  const worker = async () => {
    for (let name = queue.pop(); name; name = queue.pop()) {
      const response = await fetch(REGISTRY + name.replace('/', '%2f'), { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`${name}: registry returned ${response.status}`);
      dates.set(name, (await response.json()).time);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return dates;
}

async function main() {
  const days = 7;
  const { packages, foreign } = lockedPackages(JSON.parse(readFileSync('package-lock.json', 'utf8')));
  const exceptions = existsSync('lock-exceptions.json') ? JSON.parse(readFileSync('lock-exceptions.json', 'utf8')) : {};
  const dates = await publicationDates(new Set(packages.map((p) => p.name)));
  const failures = foreign.map((f) => `not from the npm registry: ${f}`);
  for (const { name, version } of packages) {
    const id = `${name}@${version}`;
    const why = problem(dates.get(name)?.[version], Date.now(), days);
    if (!why) continue;
    if (exceptions[id]) console.log(`allowed: ${id} ${why} (${exceptions[id]})`);
    else failures.push(`${id} ${why}`);
  }
  for (const failure of failures) console.error(failure);
  console.log(`${packages.length} locked packages checked, ${failures.length} not acceptable`);
  process.exitCode = failures.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
