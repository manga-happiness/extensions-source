import { readFile } from 'node:fs/promises';

/**
 * Compares the package inventory built on one system with the inventories built on another:
 *   node scripts/compare-inventories.mjs <system> <inventory> <reference inventory>...
 * Every package must have the same bytes; a difference names the package and the system.
 */
const [system, own, ...references] = process.argv.slice(2);
const read = async (path) => JSON.parse(await readFile(path, 'utf8'));
const expected = new Map((await Promise.all(references.map(read))).flat().map((entry) => [entry.path, entry.package.sha256]));
const actual = await read(own);
const errors = [];

for (const entry of actual) {
  const reference = expected.get(entry.path);

  if (reference === undefined) errors.push(`${entry.id}: packaged on ${system} but not on the reference system`);
  else if (reference !== entry.package.sha256) errors.push(`${entry.id}: ${system} produced other bytes for ${entry.path}`);
}

for (const path of expected.keys()) if (!actual.some((entry) => entry.path === path)) errors.push(`${path}: missing on ${system}`);

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log(`${actual.length} packages have the same bytes on ${system} and the reference system.`);
