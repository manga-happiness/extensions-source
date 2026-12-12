import assert from 'node:assert/strict';
import test from 'node:test';
import { bumpManifestText, nextPatch, packagesToBump } from './version-bump.mjs';

const offer = (id, version, sha256) => ({ manifest: { id, version }, package: { sha256 } });
const entry = (id, directory, version, sha256, ids = [id]) => ({
  id,
  directory,
  manifests: ids.map((source) => ({ id: source, version })),
  package: { sha256 },
});

test('a platform change bumps only the sources whose package bytes changed', () => {
  // Both sources use the changed platform; only montetai's bundle picked up the change.
  const index = { sources: [offer('pt.montetai', '1.0.0', 'old-montetai'), offer('en.topmanhuanet', '1.0.0', 'same-topmanhuanet')] };
  const inventory = [
    entry('pt.montetai', 'extensions/pt/montetai', '1.0.0', 'new-montetai'),
    entry('en.topmanhuanet', 'extensions/en/topmanhuanet', '1.0.0', 'same-topmanhuanet'),
  ];

  assert.deepEqual(
    packagesToBump(inventory, index).map((bump) => bump.id),
    ['pt.montetai'],
  );
});

test('a source not published yet, or already on a new version, keeps its version', () => {
  const index = { sources: [offer('pt.mangaflix', '1.0.0', 'published')] };

  assert.deepEqual(packagesToBump([entry('pt.new', 'extensions/pt/new', '1.0.0', 'any')], index), []);
  assert.deepEqual(packagesToBump([entry('pt.mangaflix', 'extensions/pt/mangaflix', '1.0.1', 'changed')], index), []);
});

test('a shared package is bumped once, whichever of its sources was published', () => {
  const index = { sources: [offer('en.mangaplus', '1.0.0', 'old'), offer('pt.mangaplus', '1.0.0', 'old')] };
  const inventory = [entry('all.mangaplus', 'extensions/all/mangaplus', '1.0.0', 'new', ['en.mangaplus', 'pt.mangaplus'])];

  assert.equal(packagesToBump(inventory, index).length, 1);
});

test('the patch goes up by one in the single version of the manifest', () => {
  assert.equal(nextPatch('1.0.0'), '1.0.1');
  assert.equal(nextPatch('1.2.9'), '1.2.10');
  assert.throws(() => nextPatch('1.0.0-beta.1'), /plain x\.y\.z/);
  const text = "export const manifest = {\n  id: 'pt.montetai',\n  version: '1.0.0',\n  manifestVersion: 1,\n};\n";

  assert.equal(bumpManifestText(text, '1.0.0'), text.replace("version: '1.0.0'", "version: '1.0.1'"));
  assert.throws(() => bumpManifestText(text, '2.0.0'), /expected one version/);
});
