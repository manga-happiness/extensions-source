import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { platformWorkspaces, sourceWorkspaces } from './sources.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

/** Most sources one batch checks; a run creates at most `MAX_BATCHES` batches. */
export const CHUNK = 100;
/** The free plan runs 20 jobs at a time; one stays free for the job that waits for every batch. */
export const MAX_BATCHES = 19;

const central = [
  /^package-lock\.json$/,
  /^package\.json$/,
  /^vendor\//,
  /^tsconfig[^/]*\.json$/,
  /^vitest\.config\.[^/]+$/,
  /^\.npmrc$/,
  /^LICENSE$/,
  /^LICENSES\//,
  /^retired-sources\.json$/,
  /^scripts\/(?!import-sources\/)/,
];
const noSource = [/\.md$/, /^\.github\//, /^docs\//, /^examples\//, /^\.agents\//, /^\.claude\//];

/**
 * Classifies changed paths (repository-relative, `/`-separated):
 * - a file of `extensions/<language>/<name>/` affects that source;
 * - a file of `platforms/<family>/<name>/v<major>/` affects the platform and every source that declares it;
 * - the lockfile, `vendor/`, the shared TypeScript and test configuration, `.npmrc`, the licenses and `scripts/`
 *   (except `scripts/import-sources/`) affect every source;
 * - `scripts/import-sources/` affects only the import tests;
 * - Markdown outside the sources, `.github/`, `docs/`, `examples/` and the agent folders affect no source.
 * Any other path counts as central, so an unknown dependency never leaves a source unchecked.
 */
export function classify(paths, { sources = sourceWorkspaces, platforms = platformWorkspaces, users = platformUsers() } = {}) {
  const result = { all: false, reasons: [], sources: new Set(), platforms: new Set(), importTests: false };
  const owner = (list, path) => list.find((workspace) => path.startsWith(workspace + '/'));

  for (const path of paths) {
    const source = owner(sources, path);
    const platform = owner(platforms, path);

    if (source) result.sources.add(source);
    else if (platform) {
      result.platforms.add(platform);

      for (const user of users.get(platform) ?? []) result.sources.add(user);
    } else if (/^extensions\/[^/]+\/[^/]+\//.test(path) || /^platforms\/[^/]+\/[^/]+\/v\d+\//.test(path)) {
      // A workspace that no longer exists (removed or renamed): its IDs are checked against the catalog.
      continue;
    } else if (path.startsWith('scripts/import-sources/')) result.importTests = true;
    else if (noSource.some((pattern) => pattern.test(path))) continue;
    else {
      result.all = true;
      result.reasons.push(central.some((pattern) => pattern.test(path)) ? `central file ${path}` : `unclassified file ${path}`);
    }
  }

  return result;
}

/** Platform workspace → the source workspaces whose `package.json` declares its package. */
export function platformUsers(sources = sourceWorkspaces, platforms = platformWorkspaces, from = root) {
  const read = (workspace) => JSON.parse(readFileSync(resolve(from, workspace, 'package.json'), 'utf8'));
  const names = new Map(platforms.map((platform) => [read(platform).name, platform]));
  const users = new Map(platforms.map((platform) => [platform, []]));

  for (const source of sources) {
    for (const dependency of Object.keys(read(source).dependencies ?? {})) {
      if (names.has(dependency)) users.get(names.get(dependency)).push(source);
    }
  }

  return users;
}

/** Splits `sources` into at most `max` batches of at most `chunk` sources, as even as possible. */
export function batches(sources, chunk = CHUNK, max = MAX_BATCHES) {
  if (sources.length === 0) return [];
  const count = Math.min(max, Math.ceil(sources.length / chunk));
  const size = Math.ceil(sources.length / count);
  const result = [];

  for (let start = 0; start < sources.length; start += size) result.push(sources.slice(start, start + size));

  return result;
}

/**
 * The affected set of a run. `base` is the commit to compare with (the `sourceCommit` of the catalog's
 * `publication.json` on master, the merge-base with master in a pull request); without a base, or with one
 * that is not an ancestor of HEAD, every source is affected. `git` runs a Git command and returns its output.
 */
export function affectedSet({
  base,
  all = false,
  git,
  chunk = CHUNK,
  max = MAX_BATCHES,
  sources = sourceWorkspaces,
  platforms = platformWorkspaces,
  users,
}) {
  users ??= platformUsers(sources, platforms);
  let classified;
  let reason;

  if (all) reason = 'full verification requested';
  else if (!base) reason = 'no base commit';
  else if (!isAncestor(git, base)) reason = `base ${base} is not an ancestor of HEAD`;
  else {
    const changed = git(['diff', '--name-only', '--no-renames', `${base}...HEAD`])
      .split('\n')
      .filter(Boolean);

    classified = classify(changed, { sources, platforms, users });

    if (classified.all) reason = classified.reasons[0];
  }

  const every = !classified || classified.all;
  const affected = every ? [...sources] : [...classified.sources].sort();
  const needed = new Set(every ? platforms : classified.platforms);

  for (const [platform, sourceUsers] of users) if (sourceUsers.some((source) => affected.includes(source))) needed.add(platform);

  return {
    base: base ?? null,
    all: every,
    reason: every ? reason : 'changed files',
    sources: affected,
    platforms: [...needed].sort(),
    importTests: every || classified.importTests,
    batches: batches(affected, chunk, max),
  };
}

function isAncestor(git, base) {
  try {
    git(['cat-file', '-e', `${base}^{commit}`]);
    git(['merge-base', '--is-ancestor', base, 'HEAD']);

    return true;
  } catch {
    return false;
  }
}

const gitIn = (cwd) => (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      base: { type: 'string' },
      publication: { type: 'string' },
      'merge-base': { type: 'string' },
      all: { type: 'boolean', default: false },
      'github-output': { type: 'boolean', default: false },
    },
  });
  const git = gitIn(root);
  let base = values.base;

  if (!base && values.publication) {
    try {
      base = JSON.parse(readFileSync(values.publication, 'utf8')).sourceCommit;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  if (!base && values['merge-base']) {
    try {
      base = git(['merge-base', values['merge-base'], 'HEAD']).trim();
    } catch {
      base = undefined;
    }
  }

  const set = affectedSet({ base, all: values.all, git });

  if (values['github-output']) {
    const output = process.env.GITHUB_OUTPUT;

    if (!output) throw new Error('GITHUB_OUTPUT is not set');
    appendFileSync(
      output,
      [
        `all=${set.all}`,
        `count=${set.sources.length}`,
        `import-tests=${set.importTests}`,
        `matrix=${JSON.stringify({ include: set.batches.map((sources, index) => ({ batch: index + 1, sources: sources.join(' ') })) })}`,
        `plan=${JSON.stringify(set)}`,
        '',
      ].join('\n'),
    );
  }

  console.log(`${set.sources.length} affected sources in ${set.batches.length} batches (${set.reason}).`);

  if (!values['github-output']) console.log(JSON.stringify(set, null, 2));
}
