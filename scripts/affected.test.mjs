import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { affectedSet, batches, classify, MAX_BATCHES } from './affected.mjs';

const sources = ['extensions/en/topmanhuanet', 'extensions/pt/mangaflix', 'extensions/pt/montetai', 'extensions/pt/taosect'];
const platforms = ['platforms/standalone/iken/v1', 'platforms/wordpress/madara/v1'];
const users = new Map([
  ['platforms/wordpress/madara/v1', ['extensions/en/topmanhuanet', 'extensions/pt/montetai']],
  ['platforms/standalone/iken/v1', []],
]);
const layout = { sources, platforms, users };
const only = (paths) => classify(paths, layout);

test('a file of a source affects only that source', () => {
  const result = only(['extensions/pt/mangaflix/src/source.ts', 'extensions/pt/mangaflix/PORT_NOTES.md']);

  assert.equal(result.all, false);
  assert.deepEqual([...result.sources], ['extensions/pt/mangaflix']);
  assert.deepEqual([...result.platforms], []);
});

test('a platform affects itself and every source that declares it', () => {
  const result = only(['platforms/wordpress/madara/v1/src/parser.ts']);

  assert.deepEqual([...result.platforms], ['platforms/wordpress/madara/v1']);
  assert.deepEqual([...result.sources].sort(), ['extensions/en/topmanhuanet', 'extensions/pt/montetai']);
});

for (const path of [
  'package-lock.json',
  'package.json',
  'vendor/manga-happiness-extractor-sdk-1.0.0-0000000000000000.tgz',
  'tsconfig.base.json',
  'tsconfig.json',
  'vitest.config.mjs',
  '.npmrc',
  'LICENSE',
  'LICENSES/Keiyoushi-Apache-2.0.txt',
  'retired-sources.json',
  'scripts/archive.mjs',
  'eslint.config.mjs',
]) {
  test(`${path} affects every source`, () => {
    const result = only([path]);

    assert.equal(result.all, true);
    assert.match(result.reasons[0], new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  });
}

test('the import tooling affects only the import tests', () => {
  const result = only(['scripts/import-sources/scaffold-port.mjs']);

  assert.equal(result.all, false);
  assert.equal(result.importTests, true);
  assert.deepEqual([...result.sources], []);
});

for (const path of [
  'README.md',
  'CONTRIBUTING.md',
  '.github/workflows/checks.yml',
  'docs/writing-a-source.md',
  'examples/direct-import.mjs',
  '.agents/skills/convert-keiyoushi-source/SKILL.md',
]) {
  test(`${path} affects no source`, () => {
    const result = only([path]);

    assert.equal(result.all, false);
    assert.equal(result.importTests, false);
    assert.deepEqual([...result.sources], []);
  });
}

test('a removed workspace affects nothing it no longer has', () => {
  assert.deepEqual([...only(['extensions/pt/removed/src/index.ts']).sources], []);
});

/** A fake Git that knows the changed files and which commits are ancestors of HEAD. */
const fakeGit =
  ({ changed = [], ancestors = ['base'] } = {}) =>
  (args) => {
    if (args[0] === 'cat-file') {
      if (!ancestors.includes(args[2].replace('^{commit}', ''))) throw new Error('missing');

      return '';
    }

    if (args[0] === 'merge-base') {
      if (!ancestors.includes(args[2])) throw new Error('not an ancestor');

      return '';
    }

    if (args[0] === 'diff') return changed.join('\n') + '\n';

    throw new Error('unexpected git ' + args.join(' '));
  };

test('a pull request that changes one source checks only that source, in one batch', () => {
  const set = affectedSet({ base: 'base', git: fakeGit({ changed: ['extensions/pt/mangaflix/src/source.ts'] }), ...layout });

  assert.equal(set.all, false);
  assert.deepEqual(set.sources, ['extensions/pt/mangaflix']);
  assert.deepEqual(set.batches, [['extensions/pt/mangaflix']]);
  assert.deepEqual(set.platforms, []);
});

test('the sources of a changed platform come with the platform their type check needs', () => {
  const set = affectedSet({ base: 'base', git: fakeGit({ changed: ['platforms/wordpress/madara/v1/src/index.ts'] }), ...layout });

  assert.deepEqual(set.sources, ['extensions/en/topmanhuanet', 'extensions/pt/montetai']);
  assert.deepEqual(set.platforms, ['platforms/wordpress/madara/v1']);
});

test('a source that uses a platform brings the platform along', () => {
  const set = affectedSet({ base: 'base', git: fakeGit({ changed: ['extensions/pt/montetai/src/source.ts'] }), ...layout });

  assert.deepEqual(set.platforms, ['platforms/wordpress/madara/v1']);
});

test('a central file affects every source and the import tests', () => {
  const set = affectedSet({ base: 'base', git: fakeGit({ changed: ['package-lock.json'] }), ...layout });

  assert.equal(set.all, true);
  assert.deepEqual(set.sources, sources);
  assert.deepEqual(set.platforms, platforms);
  assert.equal(set.importTests, true);
});

test('a missing base or one outside the history affects every source', () => {
  assert.equal(affectedSet({ git: fakeGit(), ...layout }).all, true);
  assert.match(affectedSet({ git: fakeGit(), ...layout }).reason, /no base/);
  const outside = affectedSet({ base: 'gone', git: fakeGit({ ancestors: ['base'] }), ...layout });

  assert.equal(outside.all, true);
  assert.match(outside.reason, /not an ancestor/);
});

test('a documentation-only change checks no source', () => {
  const set = affectedSet({ base: 'base', git: fakeGit({ changed: ['README.md', '.github/workflows/publish.yml'] }), ...layout });

  assert.deepEqual(set.sources, []);
  assert.deepEqual(set.batches, []);
});

test('batches hold at most 100 sources and never exceed 19', () => {
  const many = (count) => Array.from({ length: count }, (_, index) => `extensions/zz/s${index}`);

  assert.deepEqual(
    batches(many(250)).map((batch) => batch.length),
    [84, 84, 82],
  );
  const thousand = batches(many(1000));

  assert.equal(thousand.length, 10);
  assert.ok(thousand.every((batch) => batch.length <= 100));
  const huge = batches(many(5000));

  assert.equal(huge.length, MAX_BATCHES);
  assert.equal(huge.flat().length, 5000);
});

test('reads the base from real history and refuses a commit HEAD does not descend from', async () => {
  const scratch = resolve('.build');

  await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(resolve(scratch, 'affected-test-'));
  // A throwaway repository: a fixed identity and no signing, whatever the host configuration.
  const git = (args) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
      cwd: directory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const commit = async (path, message) => {
    await mkdir(resolve(directory, path, '..'), { recursive: true });
    await writeFile(resolve(directory, path), message);
    git(['add', '-A']);
    git(['commit', '-q', '-m', message]);

    return git(['rev-parse', 'HEAD']).trim();
  };

  try {
    git(['init', '-q', '-b', 'master']);
    const base = await commit('extensions/pt/taosect/src/index.ts', 'base');

    await commit('extensions/pt/mangaflix/src/index.ts', 'change');
    assert.deepEqual(affectedSet({ base, git, ...layout }).sources, ['extensions/pt/mangaflix']);
    git(['checkout', '-q', '--orphan', 'other']);
    const unrelated = await commit('README.md', 'unrelated');

    git(['checkout', '-q', 'master']);
    assert.equal(affectedSet({ base: unrelated, git, ...layout }).all, true);
    // A pull request from a fork: only Git history, no catalog and no secret.
    git(['checkout', '-q', '-b', 'fork-change', 'master']);
    await commit('platforms/wordpress/madara/v1/src/index.ts', 'platform');
    const mergeBase = git(['merge-base', 'master', 'HEAD']).trim();
    const pullRequest = affectedSet({ base: mergeBase, git, ...layout });

    assert.deepEqual(pullRequest.sources, ['extensions/en/topmanhuanet', 'extensions/pt/montetai']);
    assert.equal(pullRequest.all, false);
    git(['checkout', '-q', 'master']);
    assert.equal(affectedSet({ base: '0000000000000000000000000000000000000000', git, ...layout }).all, true);
  } finally {
    const owned = relative(scratch, directory);

    assert.ok(owned.startsWith('affected-test-') && !owned.includes(sep));
    await rm(directory, { recursive: true, force: true });
  }
});
