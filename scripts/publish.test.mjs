import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { parseSourceRepositoryIndex } from '@manga-happiness/extractor-sdk';
import { readSourceArchive, sourceArchive } from './archive.mjs';
import { publishSources } from './publish.mjs';

test('archives are byte-identical across platforms (no host OS in the gzip header)', () => {
  const files = [
    ['LICENSE', Buffer.from('MIT controlled fixture')],
    ['sources.json', Buffer.from('{}')],
  ];
  const archive = sourceArchive(files);

  assert.equal(archive[9], 0xff, 'gzip OS byte must be "unknown", not the build host');
  assert.deepEqual(sourceArchive(files), archive);
});

test('reads back exactly the files an archive was written with, without a system tar', () => {
  const files = [
    ['LICENSE', Buffer.from('MIT controlled fixture')],
    ['LICENSES/Example.txt', Buffer.alloc(1300, 'x')],
    ['sources.json', Buffer.from('{"sources":[]}')],
  ];

  assert.deepEqual([...readSourceArchive(sourceArchive(files))], files);
});

test('publishes new fixture versions over local HTTP with matching manifest/hash and preserves the last valid index on failure', async () => {
  const root = resolve('.build');

  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(resolve(root, 'publication-test-'));
  const destination = resolve(directory, 'public');
  const input = resolve(directory, 'input');

  await mkdir(input);
  let base;
  const server = createServer(async (request, response) => {
    try {
      const path = resolve(destination, '.' + new URL(request.url, base).pathname);

      assert.ok(!relative(destination, path).startsWith('..'));
      response.end(await readFile(path));
    } catch {
      response.writeHead(404).end();
    }
  });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/`;
    const inventoryPath = resolve(input, 'package-inventory.json');
    const fixture = async (version) => {
      const manifest = {
        manifestVersion: 1,
        id: 'test.publication',
        name: 'Publication fixture',
        language: 'en-us',
        version,
        entrypoint: 'index.mjs',
        capabilities: {
          popular: false,
          latestUpdates: false,
          filters: false,
          dynamicFilters: false,
          preferences: false,
          browserVerification: false,
          imageUrlResolution: false,
        },
      };
      const bytes = sourceArchive([
        ['sources.json', Buffer.from(JSON.stringify({ sources: [manifest] }))],
        ['index.mjs', Buffer.from(`export const version = '${version}';`)],
        ['LICENSE', Buffer.from('MIT controlled fixture')],
      ]);
      const path = `releases/${manifest.id}/${manifest.version}/source.tar.gz`;

      await mkdir(resolve(input, `releases/${manifest.id}/${manifest.version}`), {
        recursive: true,
      });
      await writeFile(resolve(input, path), bytes);
      const inventory = [
        {
          id: manifest.id,
          manifests: [manifest],
          path,
          package: {
            packageVersion: 1,
            bytes: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          },
        },
      ];

      await writeFile(inventoryPath, JSON.stringify(inventory));

      return inventory;
    };
    const publish = () =>
      publishSources({
        name: 'Controlled source repository',
        baseUrl: base,
        destination,
        inventoryPath,
        allowLocalHttp: true,
      });

    await assert.rejects(
      publishSources({ baseUrl: base, destination, inventoryPath, allowLocalHttp: true }),
      /Repository name is required/,
    );
    await fixture('1.0.0');
    await publish();
    assert.equal(JSON.parse(await readFile(resolve(destination, 'index.json'), 'utf8')).name, 'Controlled source repository');
    const query = async () => parseSourceRepositoryIndex(await (await fetch(base + 'index.json')).json());
    const first = (await query()).sources[0];

    assert.equal(first.manifest.version, '1.0.0');
    const next = await fixture('1.1.0');

    await publish();
    const index = await query();

    assert.equal(index.sources[0].manifest.version, '1.1.0');
    assert.equal(index.sources[0].manifest.manifestVersion, 1);
    assert.equal(index.sources[0].package.url, base + 'releases/test.publication/1.1.0/source.tar.gz', 'URLs carry no query');
    const artifact = await (await fetch(index.sources[0].package.url)).arrayBuffer();

    assert.equal(createHash('sha256').update(new Uint8Array(artifact)).digest('hex'), index.sources[0].package.sha256);
    assert.equal(artifact.byteLength, index.sources[0].package.bytes);
    await assert.rejects(
      publishSources({ name: 'Controlled', baseUrl: base + '?ref=x', destination, inventoryPath, allowLocalHttp: true }),
      /credentials, query or fragment/,
    );
    await publish();
    const saved = await readFile(resolve(destination, 'index.json'), 'utf8');

    next[0].manifests[0].version = '9.0.0';
    await writeFile(inventoryPath, JSON.stringify(next));
    await assert.rejects(publish(), /manifest differs/);
    assert.equal(await readFile(resolve(destination, 'index.json'), 'utf8'), saved);
    await fixture('1.1.0');
    await writeFile(resolve(destination, 'releases/test.publication/1.1.0/source.tar.gz'), 'conflicting bytes');
    await assert.rejects(publish(), /immutable published URL/);
    assert.equal(await readFile(resolve(destination, 'index.json'), 'utf8'), saved);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    const owned = relative(root, directory);

    assert.ok(owned.startsWith('publication-test-') && !owned.includes(sep));
    await rm(directory, { recursive: true, force: true });
  }
});

test('publishes one offer per source of a shared package, all pointing at one archive', async () => {
  const root = resolve('.build');

  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(resolve(root, 'publication-test-'));

  try {
    const manifests = ['en', 'pt'].map((language) => ({
      manifestVersion: 1,
      id: `${language}.shared`,
      name: 'Shared fixture',
      language,
      version: '1.0.0',
      entrypoint: 'index.mjs',
      capabilities: {
        popular: false,
        latestUpdates: false,
        filters: false,
        dynamicFilters: false,
        preferences: false,
        browserVerification: false,
        imageUrlResolution: false,
      },
    }));
    const bytes = sourceArchive([
      ['index.mjs', Buffer.from('export const sources = {};')],
      ['sources.json', Buffer.from(JSON.stringify({ sources: manifests }))],
    ]);
    const path = 'releases/all.shared/1.0.0/source.tar.gz';
    const input = resolve(directory, 'input');

    await mkdir(resolve(input, 'releases/all.shared/1.0.0'), { recursive: true });
    await writeFile(resolve(input, path), bytes);
    const inventoryPath = resolve(input, 'package-inventory.json');
    const sha256 = createHash('sha256').update(bytes).digest('hex');

    await writeFile(
      inventoryPath,
      JSON.stringify([{ id: 'all.shared', manifests, path, package: { packageVersion: 1, bytes: bytes.length, sha256 } }]),
    );
    const index = await publishSources({
      name: 'Shared repository',
      baseUrl: 'https://example.test/contents/',
      destination: resolve(directory, 'public'),
      inventoryPath,
    });

    assert.deepEqual(
      index.sources.map((offer) => [offer.manifest.id, offer.package.packageVersion, offer.package.sha256]),
      [
        ['en.shared', 1, sha256],
        ['pt.shared', 1, sha256],
      ],
    );
    assert.equal(new Set(index.sources.map((offer) => offer.package.url)).size, 1);
    assert.equal(index.sources[0].package.url, 'https://example.test/contents/' + path);
  } finally {
    const owned = relative(root, directory);

    assert.ok(owned.startsWith('publication-test-') && !owned.includes(sep));
    await rm(directory, { recursive: true, force: true });
  }
});
