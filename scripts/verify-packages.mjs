import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDefaultContext, parseSourcePackageDeclaration, selectPackageSource } from '@manga-happiness/extractor-sdk';
import { invokeSource } from '@manga-happiness/extractor-testkit';
import { minimumSdk } from './architecture-rules.mjs';
import { readSourceArchive } from './archive.mjs';
import { loadSourceEntries } from './sources.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = async (directory, name) => JSON.parse(await readFile(resolve(root, directory, 'fixtures', name), 'utf8'));
const mangaPlus = await import(pathToFileURL(resolve(root, 'extensions/all/mangaplus/fixtures/messages.ts')).href);
const directories = new Map((await loadSourceEntries()).map((entry) => [entry.manifest.id, entry.directory]));
/**
 * Controlled transport and expected first textual ID of a workspace's own check: `fixtures/package-check.mjs`
 * exports `packageCheck(sourceId)` returning `{ query, id, respond(url) }` built from its synthetic fixtures.
 */
const workspaceCheck = async (id) => {
  const directory = directories.get(id);

  if (!directory) return undefined;

  const path = resolve(root, directory, 'fixtures/package-check.mjs');

  if (!existsSync(path)) return undefined;

  return (await import(pathToFileURL(path).href)).packageCheck(id);
};
// Controlled transport and expected first textual ID for each published source family.
const controlled = async (id) => {
  const own = await workspaceCheck(id);

  if (own) return own;

  if (id === 'pt.toonlivre') {
    return {
      query: 'controlled',
      id: '9007199254740993',
      respond: async () => Response.json(await fixture('extensions/pt/mangalivre', 'search-first.json')),
    };
  }

  if (id === 'pt.mangaflix') {
    return {
      query: 'controlled',
      id: '9007199254740993',
      respond: async (url) =>
        Response.json(await fixture('extensions/pt/mangaflix', url.pathname === '/v1/genres' ? 'genres.json' : 'search.json')),
    };
  }

  if (id === 'pt.taosect') {
    return {
      query: 'controlled',
      id: 'search-fixture-01',
      respond: async () =>
        new Response(await readFile(resolve(root, 'extensions/pt/taosect/fixtures/search-first.html'), 'utf8'), {
          headers: { 'content-type': 'text/html; charset=UTF-8' },
        }),
    };
  }

  if (id.endsWith('.mangaplus')) {
    const respond = async (url) => mangaPlus.respond(url);

    // Fixture titles are English, except one Brazilian Portuguese title; other languages filter them all out.
    if (id === 'en.mangaplus') return { query: 'hunter', id: '100001', respond };
    if (id === 'pt.mangaplus') return { query: 'herói', id: '100003', respond };

    return { query: 'hunter', id: null, respond };
  }

  throw new Error('No controlled package check for ' + id);
};
const inventory = JSON.parse(await readFile(resolve(root, 'dist/package-inventory.json'), 'utf8'));

let executed = 0;

for (const offer of inventory) {
  const path = resolve(root, 'dist', offer.path);
  const bytes = await readFile(path);

  assert.equal(bytes.length, offer.package.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), offer.package.sha256);
  // Extract beside this repository's node_modules so standalone SDK resolution is real.
  const directory = await mkdtemp(resolve(root, '.package-test-'));

  try {
    const archive = readSourceArchive(bytes);

    for (const [name, data] of archive) {
      const target = resolve(directory, name);

      assert.ok(relative(directory, target) && !relative(directory, target).startsWith('..'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, data);
    }

    assert.equal(offer.package.packageVersion, 1, 'Every package uses packageVersion 1');
    const declared = JSON.parse(await readFile(resolve(directory, 'sources.json'), 'utf8'));
    const manifests = parseSourcePackageDeclaration(declared).sources;

    assert.deepEqual(manifests, offer.manifests);
    const listing = [...archive.keys()];

    assert.equal(listing.includes('manifest.json'), false, 'A package declares its sources only in sources.json');
    assert.match(await readFile(resolve(directory, 'LICENSE'), 'utf8'), /MIT License/);

    if (manifests.every((manifest) => !manifest.upstream)) {
      assert.deepEqual(
        listing.filter((name) => !['LICENSE', 'index.mjs', 'sources.json'].includes(name)),
        [],
        'An original package carries only its declaration, bundle and MIT LICENSE',
      );
    } else {
      assert.match(await readFile(resolve(directory, 'LICENSES/Keiyoushi-Apache-2.0.txt'), 'utf8'), /Apache License/);
      assert.match(await readFile(resolve(directory, 'THIRD_PARTY_NOTICES.md'), 'utf8'), /Keiyoushi.*Tachiyomi/s);
      assert.deepEqual(
        listing.filter((name) => name.startsWith('LICENSES/')),
        ['LICENSES/Keiyoushi-Apache-2.0.txt'],
        'A package carries only the license texts its own notices cite',
      );
      const portNotes = await readFile(resolve(directory, 'PORT_NOTES.md'), 'utf8');

      for (const manifest of manifests) {
        assert.ok(portNotes.includes(manifest.upstream.revision), 'PORT_NOTES cites the pinned revision');
      }
    }

    // Every source of the package runs from the same extracted bytes, selected by its ID.
    for (const manifest of manifests) {
      assert.equal(manifest.minimumSdk, minimumSdk);
      const entrypoint = await import(pathToFileURL(resolve(directory, manifest.entrypoint)).href);
      const packaged = selectPackageSource(entrypoint, manifest);
      const check = await controlled(manifest.id);
      const context = createDefaultContext({
        // The SDK request gate waits until the clock reaches the next start, so sleeping advances time.
        clock: (() => {
          let now = 0;

          return {
            now: () => now,
            async sleep(ms) {
              now += ms;
            },
          };
        })(),
        http: { request: async (input) => check.respond(new URL(input.url)) },
      });
      const source = packaged.createSource(context);

      assert.deepEqual(source.manifest, manifest);
      const result = await invokeSource(source, 'getSearchManga', { page: 1, query: check.query });

      if (check.id === null) assert.deepEqual(result.items, [], 'Controlled titles in other languages are filtered');
      else {
        assert.equal(result.items[0].id, check.id);
        assert.equal(typeof result.items[0].id, 'string');
      }

      executed++;
    }
  } finally {
    const owned = relative(root, directory);

    assert.ok(owned.startsWith('.package-test-') && !owned.includes(sep));
    await rm(directory, { recursive: true, force: true });
  }
}

console.log(
  `Standalone/host imports, controlled execution of ${executed} sources in ${inventory.length} packages, hashes and notices verified.`,
);
