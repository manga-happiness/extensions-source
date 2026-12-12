import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isSourcePackagePath, parseSourcePackageDeclaration, parseSourceRepositoryIndex } from '@manga-happiness/extractor-sdk';
import { readSourceArchive } from './archive.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const contained = (base, path) => {
  const rel = relative(base, path);

  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
};

/** Publishes immutable files first and replaces the index only after all copies succeed. */
export async function publishSources({
  name,
  baseUrl,
  destination,
  inventoryPath = 'dist/package-inventory.json',
  allowLocalHttp = false,
}) {
  assert.ok(
    typeof name === 'string' && name.trim() && name.length <= 160 && !/[\r\n]/.test(name),
    'Repository name is required (maximum 160 characters)',
  );
  const base = new URL(baseUrl);

  assert.ok(
    base.protocol === 'https:' ||
      (allowLocalHttp && base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)),
    'Use HTTPS or explicit loopback development HTTP',
  );
  assert.ok(
    !base.username && !base.password && !base.search && !base.hash,
    'Publication base cannot contain credentials, query or fragment',
  );

  if (!base.pathname.endsWith('/')) base.pathname += '/';
  // Plain static URLs (such as raw.githubusercontent.com), never with a query.
  const packageUrl = (path) => new URL(path, base).href;
  const inventoryFile = resolve(inventoryPath);
  const inventory = JSON.parse(await readFile(inventoryFile, 'utf8'));

  assert.ok(Array.isArray(inventory));
  const sources = [];
  const files = [];

  for (const entry of inventory) {
    assert.ok(isSourcePackagePath(entry.path), 'Invalid immutable artifact path');
    const file = resolve(dirname(inventoryFile), entry.path);

    assert.ok(contained(dirname(inventoryFile), file));
    const bytes = await readFile(file);

    assert.equal(bytes.length, entry.package.bytes, 'Artifact byte count differs');
    assert.equal(sha256(bytes), entry.package.sha256, 'Artifact integrity differs');
    // Every package declares its sources, one or several, in sources.json.
    assert.equal(entry.package.packageVersion, 1, 'Unsupported package contract');
    const declaration = readSourceArchive(bytes).get('sources.json');

    assert.ok(declaration, 'A package declares its sources in sources.json');
    const manifests = parseSourcePackageDeclaration(JSON.parse(declaration.toString('utf8'))).sources;

    assert.deepEqual(manifests, entry.manifests, 'Archive manifest differs from inventory');
    assert.ok(
      typeof entry.id === 'string' && entry.path.startsWith(`releases/${entry.id}/${manifests[0].version}/`),
      'Artifact URL must be versioned by package identity',
    );

    // One offer per source; every offer of a shared package points at the same archive.
    for (const manifest of manifests) sources.push({ manifest, package: { ...entry.package, url: packageUrl(entry.path) } });

    files.push({ source: file, path: entry.path, hash: entry.package.sha256 });
  }

  const index = {
    ...parseSourceRepositoryIndex({ indexVersion: 1, name: name.trim(), sources }),
    name: name.trim(),
  };
  const target = resolve(destination);

  await mkdir(target, { recursive: true });

  for (const file of files) {
    const path = resolve(target, file.path);

    assert.ok(contained(target, path));
    await mkdir(dirname(path), { recursive: true });

    try {
      await copyFile(file.source, path, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      assert.equal(sha256(await readFile(path)), file.hash, 'An immutable published URL already has different bytes');
    }
  }

  const temporary = resolve(target, '.index-' + randomUUID());
  const output = await open(temporary, 'wx');

  try {
    await output.writeFile(JSON.stringify(index, null, 2) + '\n');
    await output.sync();
  } finally {
    await output.close();
  }

  try {
    await rename(temporary, resolve(target, 'index.json'));
  } finally {
    await rm(temporary, { force: true });
  }

  return index;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      'base-url': { type: 'string' },
      destination: { type: 'string' },
      inventory: { type: 'string' },
      'allow-local-http': { type: 'boolean', default: false },
    },
  });
  const index = await publishSources({
    name: values.name ?? process.env.SOURCE_REPOSITORY_NAME,
    baseUrl: values['base-url'] ?? process.env.SOURCE_REPOSITORY_BASE_URL,
    destination: values.destination ?? process.env.SOURCE_PUBLICATION_DIRECTORY ?? 'dist/publication',
    ...(values.inventory ? { inventoryPath: values.inventory } : {}),
    allowLocalHttp: values['allow-local-http'],
  });

  console.log(`Published ${index.sources.length} immutable source offers and a validated index.`);
}
