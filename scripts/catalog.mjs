import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isSourcePackagePath, parseSourcePackageDeclaration, parseSourceRepositoryIndex } from '@manga-happiness/extractor-sdk';
import { readSourceArchive } from './archive.mjs';
import { stableIdErrors } from './provenance-rules.mjs';

/** Public address of the catalog repository `manga-happiness/extensions`, read without credentials. */
export const CATALOG_BASE_URL = 'https://raw.githubusercontent.com/manga-happiness/extensions/master/';
export const CATALOG_NAME = 'Manga Happiness Sources';
/** Git address of the catalog for anonymous reads. */
export const CATALOG_GIT_URL = 'https://github.com/manga-happiness/extensions.git';
/** Days a package stays at its path after it left the index. */
export const RETENTION_DAYS = 30;
/** Author and committer of every catalog commit: the `happiness-bot` GitHub App. */
export const BOT = { name: 'happiness-bot[bot]', email: '368075786+happiness-bot[bot]@users.noreply.github.com' };

/** The only paths the catalog ever deletes: `releases/<package>/<version>/source.tar.gz`. */
export const isPackagePath = (path) =>
  /^releases\/[A-Za-z0-9][A-Za-z0-9._-]*\/[0-9A-Za-z][0-9A-Za-z.+-]*\/source\.tar\.gz$/.test(path) && isSourcePackagePath(path);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const today = () => new Date().toISOString().slice(0, 10);
const days = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000);
const urlPath = (url, base) => {
  assert.ok(url.startsWith(base), `${url} is outside the catalog ${base}`);

  return url.slice(base.length);
};

/** `index.json` and `publication.json` of a catalog folder; a catalog without them is empty. */
export async function readCatalog(directory) {
  const read = async (name) => {
    try {
      return JSON.parse(await readFile(resolve(directory, name), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return undefined;

      throw error;
    }
  };
  const index = await read('index.json');
  const publication = (await read('publication.json')) ?? { formatVersion: 1, sourceCommit: null, retired: {} };

  assert.equal(publication.formatVersion, 1, 'Unsupported publication.json format');

  return { index: index ? parseSourceRepositoryIndex(index) : { indexVersion: 1, name: CATALOG_NAME, sources: [] }, publication };
}

/**
 * Decides a publication without writing anything. `inventory` holds the packages of the affected sources (the
 * output of package-sources.mjs), `currentIds` every source ID of the repository. Sources outside the inventory
 * keep their published offers. A published version whose package now has other bytes fails the whole
 * publication, and so does a path that left the index and still waits for its removal.
 */
export function planPublication({ catalog, inventory, currentIds, retiredSources, baseUrl = CATALOG_BASE_URL, date = today() }) {
  const errors = stableIdErrors(
    catalog.index.sources.map((offer) => offer.manifest.id),
    currentIds,
    retiredSources,
  );
  const published = new Map(catalog.index.sources.map((offer) => [urlPath(offer.package.url, baseUrl), offer]));
  const affectedIds = new Set(inventory.flatMap((entry) => entry.manifests.map((manifest) => manifest.id)));
  const current = new Set(currentIds);
  const added = [];
  const offers = [];

  for (const entry of inventory) {
    assert.ok(isPackagePath(entry.path), `${entry.path} is not a package path`);
    const before = published.get(entry.path);

    if (before && before.package.sha256 !== entry.package.sha256) {
      errors.push(
        `${entry.id} ${entry.manifests[0].version}: the published package has other bytes; bump the version (npm run version:bump)`,
      );
    } else if (!before && catalog.publication.retired[entry.path]) {
      errors.push(`${entry.id} ${entry.manifests[0].version}: this version left the index; publish a new version`);
    } else if (!before) added.push(entry);

    for (const manifest of entry.manifests) {
      offers.push({ manifest, package: { ...entry.package, url: new URL(entry.path, baseUrl).href } });
    }
  }

  // Every other source keeps the offer it has, unless it no longer exists.
  for (const offer of catalog.index.sources) {
    if (!affectedIds.has(offer.manifest.id) && current.has(offer.manifest.id)) offers.push(offer);
  }

  offers.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id, 'en'));
  const kept = new Set(offers.map((offer) => urlPath(offer.package.url, baseUrl)));
  const retired = { ...catalog.publication.retired };
  const left = [...published.keys()].filter((path) => !kept.has(path)).sort();

  for (const path of left) retired[path] = date;

  return {
    errors,
    added: added.map((entry) => entry.path).sort(),
    left,
    changed: errors.length === 0 && (added.length > 0 || left.length > 0),
    index: parseSourceRepositoryIndex({ indexVersion: 1, name: catalog.index.name ?? CATALOG_NAME, sources: offers }),
    retired,
    entries: added,
  };
}

/**
 * Writes a plan into a catalog folder: the new packages first, checked against the inventory and their own
 * `sources.json`, then `index.json` and `publication.json` with `sourceCommit`.
 */
export async function writePublication({ directory, plan, packagesRoot, sourceCommit }) {
  assert.deepEqual(plan.errors, []);

  for (const entry of plan.entries) {
    const bytes = await readFile(resolve(packagesRoot, entry.path));

    assert.equal(bytes.length, entry.package.bytes, `${entry.path}: byte count differs from the inventory`);
    assert.equal(sha256(bytes), entry.package.sha256, `${entry.path}: hash differs from the inventory`);
    const declaration = readSourceArchive(bytes).get('sources.json');

    assert.ok(declaration, `${entry.path}: a package declares its sources in sources.json`);
    assert.deepEqual(parseSourcePackageDeclaration(JSON.parse(declaration.toString('utf8'))).sources, entry.manifests);
    const target = resolve(directory, entry.path);

    await mkdir(dirname(target), { recursive: true });
    await copyFile(resolve(packagesRoot, entry.path), target);
  }

  await writeFile(resolve(directory, 'index.json'), JSON.stringify(plan.index, null, 2) + '\n');
  await writeFile(
    resolve(directory, 'publication.json'),
    JSON.stringify({ formatVersion: 1, sourceCommit, retired: sortKeys(plan.retired) }, null, 2) + '\n',
  );
}

/** Paths of `retired` older than the retention period on `date`; only package paths are ever listed. */
export function expiredPackages(publication, date = today()) {
  return Object.entries(publication.retired)
    .filter(([path, since]) => isPackagePath(path) && days(since, date) > RETENTION_DAYS)
    .map(([path]) => path)
    .sort();
}

const sortKeys = (record) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b, 'en')));
const gitIn = (cwd) => (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const asBot = ['-c', `user.name=${BOT.name}`, '-c', `user.email=${BOT.email}`];

/**
 * Reads the catalog anonymously into `directory`: a shallow, blobless clone whose checkout holds only
 * `index.json` and `publication.json`, so old packages are never downloaded.
 */
export function fetchCatalog({ directory, url = CATALOG_GIT_URL, git = gitIn(process.cwd()) }) {
  git(['clone', '--quiet', '--depth', '1', '--filter=blob:none', '--sparse', '--no-checkout', url, directory]);
  git(['-C', directory, 'sparse-checkout', 'set', '--no-cone', '/index.json', '/publication.json']);
  git(['-C', directory, 'checkout', '--quiet']);
}

/** Publishes a plan: writes it, commits as the bot and pushes when asked. Returns whether a commit was made. */
export async function publish({ directory, plan, packagesRoot, sourceCommit, push = false, git = gitIn(directory) }) {
  if (!plan.changed) return false;
  await writePublication({ directory, plan, packagesRoot, sourceCommit });
  git(['add', '--sparse', '--', 'index.json', 'publication.json', ...plan.added]);
  const summary = plan.added.map((path) => path.split('/').slice(1, 3).join(' ')).join(', ') || 'index';

  git([...asBot, 'commit', '--quiet', '-m', `Publish ${summary}`, '-m', `Source commit: ${sourceCommit}`]);

  if (push) git(['push', 'origin', 'HEAD:refs/heads/master']);

  return true;
}

/** Deletes the packages past their retention and removes them from `retired`, in one bot commit. */
export async function cleanCatalog({ directory, date = today(), push = false, git = gitIn(directory) }) {
  const { publication } = await readCatalog(directory);
  const expired = expiredPackages(publication, date);

  if (expired.length === 0) return [];

  for (const path of expired) {
    git(['rm', '--quiet', '--ignore-unmatch', '--sparse', '--', path]);
    delete publication.retired[path];
  }

  await writeFile(
    resolve(directory, 'publication.json'),
    JSON.stringify({ ...publication, retired: sortKeys(publication.retired) }, null, 2) + '\n',
  );
  git(['add', '--sparse', '--', 'publication.json']);
  git([...asBot, 'commit', '--quiet', '-m', `Remove ${expired.length} packages retired more than ${RETENTION_DAYS} days ago`]);

  if (push) git(['push', 'origin', 'HEAD:refs/heads/master']);

  return expired;
}

/** Replaces the history of master with one bot commit holding the current tree; paths and bytes stay. */
export function compactCatalog({ directory, push = false, git = gitIn(directory) }) {
  const tree = git(['rev-parse', 'HEAD^{tree}']).trim();
  const commit = git([...asBot, 'commit-tree', tree, '-m', 'Compact the catalog history']).trim();

  git(['reset', '--quiet', '--soft', commit]);

  if (push) git(['push', '--force', 'origin', 'HEAD:refs/heads/master']);

  return commit;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      catalog: { type: 'string', default: '.catalog' },
      url: { type: 'string', default: CATALOG_GIT_URL },
      packages: { type: 'string', default: 'dist' },
      'source-commit': { type: 'string' },
      check: { type: 'boolean', default: false },
      push: { type: 'boolean', default: false },
    },
  });
  const [command] = positionals;
  const directory = resolve(values.catalog);

  if (command === 'fetch') {
    fetchCatalog({ directory, url: values.url });
    console.log(`Read the catalog index into ${values.catalog}.`);
  } else if (command === 'publish') {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const { loadSourceEntries, readRetiredSources } = await import('./sources.mjs');
    const catalog = await readCatalog(directory);
    const inventory = JSON.parse(await readFile(resolve(values.packages, 'package-inventory.json'), 'utf8'));
    const plan = planPublication({
      catalog,
      inventory,
      currentIds: (await loadSourceEntries()).map((entry) => entry.manifest.id),
      retiredSources: await readRetiredSources(),
    });

    assert.deepEqual(plan.errors, [], 'The catalog refuses this publication');

    if (values.check) {
      console.log(`Catalog check: ${plan.added.length} new packages, ${plan.left.length} leaving the index; nothing written.`);
    } else {
      const sourceCommit = values['source-commit'] ?? gitIn(root)(['rev-parse', 'HEAD']).trim();
      const committed = await publish({ directory, plan, packagesRoot: resolve(values.packages), sourceCommit, push: values.push });

      console.log(committed ? `Published ${plan.added.join(', ') || 'the index'}.` : 'No new version; the catalog is unchanged.');
    }
  } else if (command === 'clean') {
    const removed = await cleanCatalog({ directory, push: values.push });

    console.log(removed.length ? `Removed ${removed.join(', ')}.` : 'No retired package is past its retention.');
  } else if (command === 'compact') {
    console.log(`Compacted the catalog into ${compactCatalog({ directory, push: values.push })}.`);
  } else {
    throw new Error('Usage: node scripts/catalog.mjs fetch|publish|clean|compact [--catalog <dir>] [--check] [--push]');
  }
}
