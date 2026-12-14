import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { sourceArchive } from './archive.mjs';
import { build } from 'esbuild';
import { parseSourceManifest, parseSourcePackageDeclaration } from '@manga-happiness/extractor-sdk';
import { minimumSdk } from './architecture-rules.mjs';
import { loadSourcePackages, packageBundleEntry, platformsFromSource } from './sources.mjs';

// Every source by default; `--sources "a b"` or `--sources-file <JSON list>` packages only those workspaces.
const { values } = parseArgs({
  options: { sources: { type: 'string' }, 'sources-file': { type: 'string' }, out: { type: 'string', default: 'dist' } },
});
const out = resolve(values.out);
const selected = values['sources-file']
  ? JSON.parse(await readFile(values['sources-file'], 'utf8'))
  : values.sources?.split(/\s+/).filter(Boolean);
const inventory = [];
const manifestFields = { entrypoint: 'index.mjs', minimumSdk };

for (const sourcePackage of await loadSourcePackages(selected)) {
  const source = resolve(sourcePackage.directory);
  const manifests = sourcePackage.entries.map((entry) => parseSourceManifest({ ...entry.manifest, ...manifestFields }));
  // An original package (no source declares an upstream) carries only the MIT LICENSE; an adaptation
  // also carries its notices, port notes and the license texts they cite.
  const original = manifests.every((manifest) => !manifest.upstream);

  assert.ok(original || manifests.every((manifest) => manifest.upstream), `${sourcePackage.directory}: mixed original and adapted sources`);
  const result = await build({
    ...packageBundleEntry(sourcePackage, manifestFields),
    outfile: 'index.mjs',
    bundle: true,
    platform: 'node',
    target: 'node26',
    format: 'esm',
    write: false,
    metafile: true,
    external: ['@manga-happiness/extractor-sdk'],
    plugins: [platformsFromSource],
    legalComments: 'inline',
    banner: {
      js: original
        ? '/* Original Manga Happiness source. MIT; see LICENSE. */'
        : '/* Apache-2.0 source adaptation. See THIRD_PARTY_NOTICES.md and PORT_NOTES.md. */',
    },
  });

  for (const output of Object.values(result.metafile.outputs)) {
    for (const dependency of output.imports) {
      assert.ok(!dependency.external || dependency.path === '@manga-happiness/extractor-sdk', 'Forbidden bundled dependency');
    }
  }

  // Each package carries only its own notices and the license texts they cite, so a change that
  // belongs to another source (or to the repository) never alters this package's immutable bytes.
  const notices = original ? undefined : await readFile(resolve(source, 'THIRD_PARTY_NOTICES.md'));
  const licenses = notices ? [...new Set(notices.toString('utf8').match(/LICENSES\/[A-Za-z0-9][A-Za-z0-9._-]*\.txt/g) ?? [])].sort() : [];

  assert.ok(original || licenses.length > 0, `${sourcePackage.directory}/THIRD_PARTY_NOTICES.md must cite its LICENSES/ texts`);
  // Every package declares its sources, one or several, in sources.json.
  const declaration = parseSourcePackageDeclaration({ sources: manifests });
  const files = new Map([
    ['sources.json', Buffer.from(JSON.stringify(declaration, null, 2) + '\n')],
    ['index.mjs', result.outputFiles[0].contents],
    ['LICENSE', await readFile('LICENSE')],
  ]);

  if (notices) {
    files.set('THIRD_PARTY_NOTICES.md', notices);
    files.set('PORT_NOTES.md', await readFile(resolve(source, 'PORT_NOTES.md')));
  }

  for (const license of licenses) files.set(license, await readFile(license));

  const bytes = sourceArchive([...files].sort(([a], [b]) => a.localeCompare(b, 'en')));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const relativePath = `releases/${sourcePackage.id}/${sourcePackage.version}/source.tar.gz`;
  const path = resolve(out, relativePath);

  await mkdir(resolve(out, 'releases', sourcePackage.id, sourcePackage.version), { recursive: true });
  let exists = false;

  try {
    await access(path);
    exists = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  if (exists) {
    assert.equal(
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
      sha256,
      'An immutable package version already has different bytes; bump version',
    );
  } else await writeFile(path, bytes, { flag: 'wx' });

  inventory.push({
    id: sourcePackage.id,
    directory: sourcePackage.directory,
    manifests,
    package: { packageVersion: sourcePackage.packageVersion, bytes: bytes.length, sha256 },
    path: relativePath,
  });
}

await writeFile(resolve(out, 'package-inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
console.log(
  `Packaged ${inventory.length} immutable packages with ${inventory.reduce((count, entry) => count + entry.manifests.length, 0)} sources and their notices.`,
);
