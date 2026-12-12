import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseSourceManifest } from '@manga-happiness/extractor-sdk';
import { readUpstreamRecord } from './import-sources/upstream-index.mjs';
import { pendingPortFiles, stableIdErrors, upstreamIdentityErrors } from './provenance-rules.mjs';
import { loadSourceEntries, pinnedUpstreams, platformWorkspaces, readRetiredSources, upstreamPath } from './sources.mjs';

/**
 * Offline provenance of every workspace. Nothing here lists sources by hand: each workspace carries its manifest,
 * notices and `upstream.json`, and stable IDs are checked against the published catalog index by `scripts/catalog.mjs`.
 */
const entries = await loadSourceEntries();
const readOptional = (path) => readFile(path, 'utf8').catch(() => undefined);
const pinned = (repository, revision) => (pinnedUpstreams[repository] ?? []).includes(revision);
const platforms = new Map();

for (const workspace of platformWorkspaces) {
  const pkg = JSON.parse(await readFile(workspace + '/package.json', 'utf8'));
  const record = await readUpstreamRecord(workspace);

  assert.ok(record, `${workspace}: a platform records the upstream it adapts in upstream.json`);
  assert.match(record.path, /^lib-multisrc\/[a-z0-9]+$/, `${workspace}: platforms adapt a lib-multisrc path`);
  assert.ok(pinned('https://github.com/keiyoushi/extensions-source', record.revision), `${workspace}: upstream revision is not pinned`);
  assert.ok(
    (await readFile(workspace + '/PORT_NOTES.md', 'utf8')).includes(record.path),
    `${workspace}/PORT_NOTES.md must cite ${record.path}`,
  );
  assert.deepEqual(await pendingPortFiles(workspace), [], `${workspace}: the platform port is still pending (PORT_PENDING)`);
  platforms.set(pkg.name, { name: pkg.name, path: record.path });
}

assert.deepEqual(
  stableIdErrors(
    [],
    entries.map((entry) => entry.manifest.id),
    await readRetiredSources(),
  ),
  [],
  'Source IDs are unique and retired IDs stay retired',
);

for (const { directory, manifest, createSource } of entries) {
  parseSourceManifest(manifest);
  assert.equal(createSource().manifest.id, manifest.id);
  const pkg = JSON.parse(await readFile(directory + '/package.json', 'utf8'));
  const texts = {
    readme: await readOptional(directory + '/README.md'),
    notices: await readOptional(directory + '/THIRD_PARTY_NOTICES.md'),
    portNotes: await readOptional(directory + '/PORT_NOTES.md'),
  };
  const uses = Object.keys(pkg.dependencies ?? {})
    .map((name) => platforms.get(name))
    .filter(Boolean);

  assert.deepEqual(
    upstreamIdentityErrors(manifest, await readUpstreamRecord(directory), texts, uses),
    [],
    `${manifest.id}: Tachiyomi/Mihon identity`,
  );
  assert.deepEqual(await pendingPortFiles(directory), [], `${directory}: the port is still pending (PORT_PENDING)`);

  // A source without `upstream` is original MIT code; an adaptation carries its provenance.
  if (!manifest.upstream) continue;
  const { revision } = manifest.upstream;

  assert.ok(pinned(manifest.upstream.repository, revision), `${manifest.id}: upstream revision is not pinned`);
  assert.equal(manifest.upstream.path, upstreamPath(directory));
  assert.equal(manifest.upstream.license, 'Apache-2.0');

  assert.match(await readFile(directory + '/src/source.ts', 'utf8'), /Apache-2.0/);
  assert.ok(texts.portNotes?.includes(revision), `${directory}/PORT_NOTES.md must cite ${revision}`);
  assert.ok(
    texts.notices?.includes(revision) &&
      texts.notices.includes(upstreamPath(directory) + '/') &&
      texts.notices.includes('LICENSES/Keiyoushi-Apache-2.0.txt'),
    `${directory}/THIRD_PARTY_NOTICES.md must cite its pinned upstream path and Apache-2.0 text`,
  );
}

assert.match(await readFile('LICENSES/Keiyoushi-Apache-2.0.txt', 'utf8'), /Apache License/);
assert.match(await readFile('THIRD_PARTY_NOTICES.md', 'utf8'), /290267dd4c99f5b46812240fb0e4bc6b3ee8c562/);
console.log('Unique source IDs, standalone factories, platforms and pinned Apache provenance verified.');
