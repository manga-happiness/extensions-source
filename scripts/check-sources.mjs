import { spawnSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { platformUsers } from './affected.mjs';
import { platformWorkspaces, sourceWorkspaces } from './sources.mjs';

/**
 * Checks a set of source workspaces with one process per tool: `tsc -b` over the sources and the platforms
 * they use, one `vitest` run with a project per workspace, then the packaging of those sources.
 *
 *   node scripts/check-sources.mjs                      every source
 *   node scripts/check-sources.mjs --sources "a b"      only these source workspaces (space-separated)
 *   node scripts/check-sources.mjs --steps types,tests  only some steps (types, tests, package)
 */
const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({
  options: { sources: { type: 'string' }, steps: { type: 'string', default: 'types,tests,package' } },
});
const sources = values.sources === undefined ? sourceWorkspaces : values.sources.split(/\s+/).filter(Boolean);
const unknown = sources.filter((source) => !sourceWorkspaces.includes(source));

if (unknown.length) throw new Error(`Unknown source workspaces: ${unknown.join(', ')}`);
const users = platformUsers();
const platforms = platformWorkspaces.filter((platform) => (users.get(platform) ?? []).some((user) => sources.includes(user)));
const everything = values.sources === undefined;
const workspaces = everything ? [...platformWorkspaces, ...sources] : [...platforms, ...sources];
const steps = new Set(values.steps.split(','));
const build = resolve(root, '.build');

// Every tool runs straight from node_modules through Node, without a shell, so long lists never meet a
// command-line limit.
const run = (args) => {
  const started = Date.now();
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });

  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;

    throw new Error(`${args[0].split(/[\\/]/).at(-1)} failed`);
  }

  return ((Date.now() - started) / 1000).toFixed(1);
};

await mkdir(build, { recursive: true });

if (steps.has('types')) {
  // Generated, never listed by hand: the references of this run, platforms first.
  const config = resolve(build, 'tsconfig.references.json');

  await writeFile(config, JSON.stringify({ files: [], references: workspaces.map((path) => ({ path: `../${path}` })) }, null, 2) + '\n');
  console.log(`tsc -b: ${workspaces.length} projects in ${run([resolve(root, 'node_modules/typescript/bin/tsc'), '-b', config])} s`);
}

if (steps.has('tests')) {
  const listed = resolve(build, 'vitest-projects.json');

  await writeFile(listed, JSON.stringify(workspaces));

  try {
    console.log(`vitest: ${workspaces.length} projects in ${run([resolve(root, 'node_modules/vitest/vitest.mjs'), 'run'])} s`);
  } finally {
    await rm(listed, { force: true });
  }
}

if (steps.has('package') && sources.length) {
  const listed = resolve(build, 'package-sources.json');

  await writeFile(listed, JSON.stringify(sources));
  console.log(`package: ${sources.length} sources in ${run(['scripts/package-sources.mjs', '--sources-file', listed])} s`);
}
