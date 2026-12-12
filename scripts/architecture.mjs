import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { checkWorkspaces, sdkVersion } from './architecture-rules.mjs';
import { platformWorkspaces, sourceWorkspaces, workspaceGlobs } from './sources.mjs';

const contracts = JSON.parse(await readFile('vendor/contracts.json', 'utf8'));
const project = JSON.parse(await readFile('package.json', 'utf8'));

for (const [dependency, specification] of Object.entries(project.dependencies ?? {})) {
  const contract = contracts.find((entry) => entry.name === dependency);

  assert.ok(
    contract &&
      ['@manga-happiness/extractor-sdk', '@manga-happiness/source-runtime', '@manga-happiness/extractor-testkit'].includes(dependency),
    'Only distributed development contracts belong in root dependencies',
  );
  assert.equal(specification, 'file:vendor/' + contract.file);
  assert.equal(
    createHash('sha256')
      .update(await readFile(resolve('vendor', contract.file)))
      .digest('hex'),
    contract.sha256,
    'Contract archive integrity differs',
  );
  assert.equal(contract.version, sdkVersion);
}

// Workspaces are found by convention; the root lists only the globs, never individual sources.
assert.deepEqual(project.workspaces, workspaceGlobs, 'package.json workspaces are the convention globs');
await checkWorkspaces({ root: resolve('.'), sourceWorkspaces, platformWorkspaces });

console.log('Source architecture: only the public SDK, declared platforms and explicitly published test helpers.');
