import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { sourceArchive } from './archive.mjs';
import {
  BOT,
  CATALOG_BASE_URL,
  cleanCatalog,
  compactCatalog,
  expiredPackages,
  fetchCatalog,
  planPublication,
  publish,
  readCatalog,
} from './catalog.mjs';

const manifest = (id, version) => ({
  manifestVersion: 1,
  id,
  name: id,
  language: 'pt-BR',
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
});

/** A throwaway catalog: a bare remote and its clone, with the README and LICENSE of the first commit. */
async function fixture(run) {
  const scratch = resolve('.build');

  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(resolve(scratch, 'catalog-test-'));
  // The host's global Git configuration (signing, identity) never reaches these repositories.
  const globalConfig = resolve(root, 'gitconfig');

  await writeFile(globalConfig, '');
  const saved = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM };

  process.env.GIT_CONFIG_GLOBAL = globalConfig;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  const catalog = resolve(root, 'catalog');
  const packages = resolve(root, 'packages');
  const git = (args, cwd = catalog) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  try {
    git(['init', '-q', '--bare', '-b', 'master', resolve(root, 'remote.git')], root);
    git(['clone', '-q', resolve(root, 'remote.git'), catalog], root);
    await writeFile(resolve(catalog, 'README.md'), 'catalog\n');
    await writeFile(resolve(catalog, 'LICENSE'), 'MIT\n');
    git(['add', '-A']);
    git(['-c', 'user.name=Maintainer', '-c', 'user.email=mail@example.invalid', 'commit', '-q', '-m', 'first commit']);
    git(['push', '-q', 'origin', 'HEAD:refs/heads/master']);
    /** Writes the package of `id@version` (its bundle text decides the bytes) and returns its inventory entry. */
    const pack = async (id, version, code = version) => {
      const manifests = [manifest(id, version)];
      const bytes = sourceArchive([
        ['LICENSE', Buffer.from('MIT')],
        ['index.mjs', Buffer.from(`export const sources = {}; // ${code}`)],
        ['sources.json', Buffer.from(JSON.stringify({ sources: manifests }))],
      ]);
      const path = `releases/${id}/${version}/source.tar.gz`;

      await mkdir(resolve(packages, `releases/${id}/${version}`), { recursive: true });
      await writeFile(resolve(packages, path), bytes);

      return {
        id,
        manifests,
        path,
        package: { packageVersion: 1, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') },
      };
    };

    await run({ catalog, packages, git, pack, root });
  } finally {
    process.env.GIT_CONFIG_GLOBAL = saved.global;
    process.env.GIT_CONFIG_NOSYSTEM = saved.system;

    if (saved.global === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    if (saved.system === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
    const owned = relative(scratch, root);

    assert.ok(owned.startsWith('catalog-test-') && !owned.includes(sep));
    await rm(root, { recursive: true, force: true });
  }
}

const ids = ['pt.alpha', 'pt.beta'];
const plan = async (catalog, inventory, options = {}) =>
  planPublication({ catalog: await readCatalog(catalog), inventory, currentIds: ids, retiredSources: {}, date: '2027-01-01', ...options });

test('the first publication adds every package, the index and publication.json in one bot commit', () =>
  fixture(async ({ catalog, packages, git, pack }) => {
    const inventory = [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')];
    const first = await plan(catalog, inventory);

    assert.deepEqual(first.errors, []);
    assert.equal(await publish({ directory: catalog, plan: first, packagesRoot: packages, sourceCommit: 'aaa', push: true }), true);
    const index = JSON.parse(await readFile(resolve(catalog, 'index.json'), 'utf8'));

    assert.equal(index.indexVersion, 1);
    assert.deepEqual(
      index.sources.map((offer) => [offer.manifest.id, offer.manifest.version, offer.package.packageVersion]),
      [
        ['pt.alpha', '1.0.0', 1],
        ['pt.beta', '1.0.0', 1],
      ],
    );
    assert.equal(index.sources[0].package.url, CATALOG_BASE_URL + 'releases/pt.alpha/1.0.0/source.tar.gz');
    assert.deepEqual(JSON.parse(await readFile(resolve(catalog, 'publication.json'), 'utf8')), {
      formatVersion: 1,
      sourceCommit: 'aaa',
      retired: {},
    });
    assert.equal(
      git(['log', '-1', '--format=%an <%ae>|%cn <%ce>', 'origin/master']).trim(),
      `${BOT.name} <${BOT.email}>|${BOT.name} <${BOT.email}>`,
    );
    assert.deepEqual(git(['ls-tree', '-r', '--name-only', 'HEAD']).trim().split('\n').sort(), [
      'LICENSE',
      'README.md',
      'index.json',
      'publication.json',
      'releases/pt.alpha/1.0.0/source.tar.gz',
      'releases/pt.beta/1.0.0/source.tar.gz',
    ]);
  }));

test('a new version of one source is added, the others keep their offers and the old path is retired', () =>
  fixture(async ({ catalog, packages, git, pack }) => {
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')]),
      packagesRoot: packages,
      sourceCommit: 'aaa',
    });
    const next = await plan(catalog, [await pack('pt.alpha', '1.0.1')], { date: '2027-01-05' });

    assert.deepEqual(next.added, ['releases/pt.alpha/1.0.1/source.tar.gz']);
    await publish({ directory: catalog, plan: next, packagesRoot: packages, sourceCommit: 'bbb' });
    const { index, publication } = await readCatalog(catalog);

    assert.deepEqual(
      index.sources.map((offer) => `${offer.manifest.id}@${offer.manifest.version}`),
      ['pt.alpha@1.0.1', 'pt.beta@1.0.0'],
    );
    assert.deepEqual(publication.retired, { 'releases/pt.alpha/1.0.0/source.tar.gz': '2027-01-05' });
    assert.equal(publication.sourceCommit, 'bbb');
    assert.ok(existsSync(resolve(catalog, 'releases/pt.alpha/1.0.0/source.tar.gz')), 'the old package stays at its path');
    assert.equal(git(['rev-list', '--count', 'HEAD']).trim(), '3');
  }));

test('a changed package without a new version fails and leaves the catalog as it was', () =>
  fixture(async ({ catalog, packages, git, pack }) => {
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')]),
      packagesRoot: packages,
      sourceCommit: 'aaa',
    });
    const head = git(['rev-parse', 'HEAD']).trim();
    const changed = await plan(catalog, [await pack('pt.alpha', '1.0.0', 'new code')]);

    assert.match(changed.errors.join('\n'), /pt\.alpha 1\.0\.0: the published package has other bytes/);
    assert.equal(changed.changed, false);
    await assert.rejects(publish({ directory: catalog, plan: { ...changed, changed: true }, packagesRoot: packages, sourceCommit: 'ccc' }));
    assert.equal(git(['rev-parse', 'HEAD']).trim(), head);
    assert.equal((await readCatalog(catalog)).publication.sourceCommit, 'aaa', 'a failed publication keeps the previous source commit');
  }));

test('a push without new versions makes no commit', () =>
  fixture(async ({ catalog, packages, git, pack }) => {
    const inventory = [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')];

    await publish({ directory: catalog, plan: await plan(catalog, inventory), packagesRoot: packages, sourceCommit: 'aaa' });
    const head = git(['rev-parse', 'HEAD']).trim();
    const again = await plan(catalog, inventory);

    assert.equal(again.changed, false);
    assert.equal(await publish({ directory: catalog, plan: again, packagesRoot: packages, sourceCommit: 'bbb' }), false);
    assert.equal(git(['rev-parse', 'HEAD']).trim(), head);
  }));

test('a published source ID must keep existing unless it is retired with a reason', () =>
  fixture(async ({ catalog, packages, pack }) => {
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')]),
      packagesRoot: packages,
      sourceCommit: 'aaa',
    });
    const renamed = await plan(catalog, [await pack('pt.alfa', '1.0.0')], { currentIds: ['pt.alfa', 'pt.beta'] });

    assert.match(renamed.errors.join('\n'), /pt\.alpha: a published source ID disappeared/);
    const retired = await plan(catalog, [], {
      currentIds: ['pt.beta'],
      retiredSources: { 'pt.alpha': 'The site closed' },
      date: '2027-02-01',
    });

    assert.deepEqual(retired.errors, []);
    assert.deepEqual(retired.left, ['releases/pt.alpha/1.0.0/source.tar.gz']);
    assert.deepEqual(
      retired.index.sources.map((offer) => offer.manifest.id),
      ['pt.beta'],
    );
  }));

test('a version that left the index cannot be published again at the same path', () =>
  fixture(async ({ catalog, packages, pack }) => {
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')]),
      packagesRoot: packages,
      sourceCommit: 'aaa',
    });
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.1')]),
      packagesRoot: packages,
      sourceCommit: 'bbb',
    });
    const back = await plan(catalog, [await pack('pt.alpha', '1.0.0')]);

    assert.match(back.errors.join('\n'), /left the index/);
  }));

test('retention deletes only package paths retired more than 30 days ago', () =>
  fixture(async ({ catalog, packages, git, pack }) => {
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')]),
      packagesRoot: packages,
      sourceCommit: 'aaa',
    });
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.1')], { date: '2027-01-01' }),
      packagesRoot: packages,
      sourceCommit: 'bbb',
    });
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.beta', '1.0.1')], { date: '2027-01-03' }),
      packagesRoot: packages,
      sourceCommit: 'ccc',
    });
    const { publication } = await readCatalog(catalog);

    // Anything else in the map is never deleted.
    publication.retired['index.json'] = '2026-01-01';
    assert.deepEqual(expiredPackages(publication, '2027-01-30'), [], 'retired 29 days ago: kept');
    assert.deepEqual(expiredPackages(publication, '2027-01-31'), [], 'retired 30 days ago: kept');
    assert.deepEqual(expiredPackages(publication, '2027-02-01'), ['releases/pt.alpha/1.0.0/source.tar.gz'], 'retired 31 days ago: removed');
    assert.deepEqual(await cleanCatalog({ directory: catalog, date: '2027-02-01' }), ['releases/pt.alpha/1.0.0/source.tar.gz']);
    const files = git(['ls-tree', '-r', '--name-only', 'HEAD']).trim().split('\n');

    assert.ok(!files.includes('releases/pt.alpha/1.0.0/source.tar.gz'));
    assert.ok(['README.md', 'LICENSE', 'index.json', 'releases/pt.beta/1.0.0/source.tar.gz'].every((file) => files.includes(file)));
    assert.deepEqual(Object.keys((await readCatalog(catalog)).publication.retired), ['releases/pt.beta/1.0.0/source.tar.gz']);
    assert.equal(git(['log', '-1', '--format=%an']).trim(), BOT.name);
  }));

test('compaction leaves one bot commit with the same tree, so every hash stays', () =>
  fixture(async ({ catalog, packages, git, pack }) => {
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')]),
      packagesRoot: packages,
      sourceCommit: 'aaa',
    });
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.1')]),
      packagesRoot: packages,
      sourceCommit: 'bbb',
      push: true,
    });
    const tree = git(['rev-parse', 'HEAD^{tree}']).trim();
    const files = git(['ls-tree', '-r', 'HEAD']);

    compactCatalog({ directory: catalog, push: true });
    assert.equal(git(['rev-list', '--count', 'origin/master']).trim(), '1');
    assert.equal(git(['rev-parse', 'origin/master^{tree}']).trim(), tree);
    assert.equal(git(['ls-tree', '-r', 'origin/master']), files);
    assert.equal(git(['log', '-1', '--format=%an <%ae>', 'origin/master']).trim(), `${BOT.name} <${BOT.email}>`);
  }));

test('the anonymous read checks out only the index and publication.json', () =>
  fixture(async ({ catalog, packages, git, pack, root }) => {
    await publish({
      directory: catalog,
      plan: await plan(catalog, [await pack('pt.alpha', '1.0.0'), await pack('pt.beta', '1.0.0')]),
      packagesRoot: packages,
      sourceCommit: 'aaa',
      push: true,
    });
    const read = resolve(root, 'read');

    fetchCatalog({
      directory: read,
      url: new URL('remote.git', `file:///${root.replaceAll('\\', '/')}/`).href,
      git: (args) => git(args, root),
    });
    assert.equal(git(['ls-files', '--', 'releases'], read).trim().split('\n').length, 2, 'the packages are in the tree');
    assert.ok(existsSync(resolve(read, 'index.json')) && existsSync(resolve(read, 'publication.json')));
    assert.ok(!existsSync(resolve(read, 'releases')), 'but not checked out');
    assert.equal((await readCatalog(read)).publication.sourceCommit, 'aaa');
  }));
