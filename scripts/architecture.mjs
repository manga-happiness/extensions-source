import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isSourceVersion } from '@manga-happiness/extractor-sdk';
import project from '../package.json' with { type: 'json' };
import { checkWorkspaces, sdkPackage, sdkVersion } from './architecture-rules.mjs';
import { platformWorkspaces, sourceWorkspaces, workspaceGlobs } from './sources.mjs';

const contracts = [sdkPackage, '@manga-happiness/extractor-testkit', '@manga-happiness/source-runtime'];
const lockfile = JSON.parse(await readFile('package-lock.json', 'utf8'));

assert.deepEqual(Object.keys(project.dependencies).sort(), contracts, 'Only the published contracts belong in root dependencies');
assert.ok(isSourceVersion(sdkVersion) && sdkVersion === sdkVersion.trim(), 'Pin the SDK to an exact published version');

for (const name of contracts) {
  assert.equal(project.dependencies[name], sdkVersion, `${name} must use the same exact version as the SDK`);
  const locked = lockfile.packages[`node_modules/${name}`];

  assert.equal(locked?.version, sdkVersion, `${name} must resolve to the pinned version`);
  assert.ok(
    locked.resolved?.startsWith(`https://registry.npmjs.org/${name}/-/`) && locked.integrity,
    `${name} must resolve to a public npm tarball with integrity in the lockfile`,
  );
}

// Workspaces are found by convention; the root lists only the globs, never individual sources.
assert.deepEqual(project.workspaces, workspaceGlobs, 'package.json workspaces are the convention globs');
await checkWorkspaces({ root: resolve('.'), sourceWorkspaces, platformWorkspaces });

console.log('Source architecture: only the public SDK, declared platforms and explicitly published test helpers.');
