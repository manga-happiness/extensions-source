import { execFileSync } from 'node:child_process';

/**
 * Read-only access to a local upstream checkout through git objects of a fixed revision, so the working tree
 * (possibly at another commit) is never read and no network is used.
 */

const MAX_BUFFER = 1024 * 1024 * 1024;
const git = (checkout, args, input) =>
  execFileSync('git', ['-C', checkout, ...args], { input, maxBuffer: MAX_BUFFER, stdio: ['pipe', 'pipe', 'pipe'] });

export function hasCommit(checkout, revision) {
  try {
    git(checkout, ['cat-file', '-e', `${revision}^{commit}`]);

    return true;
  } catch {
    return false;
  }
}

/** File paths under `paths` at `revision`; `-z` keeps non-ASCII paths unquoted. */
export function listFiles(checkout, revision, paths) {
  return git(checkout, ['ls-tree', '-r', '-z', '--name-only', revision, '--', ...paths])
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

/** Reads many `revision:path` blobs in one `git cat-file --batch` process. Missing objects are omitted. */
export function readFiles(checkout, revision, paths) {
  const files = new Map();

  if (paths.length === 0) return files;
  const output = git(checkout, ['cat-file', '--batch'], paths.map((path) => `${revision}:${path}`).join('\n') + '\n');
  let offset = 0;

  for (const path of paths) {
    const newline = output.indexOf(0x0a, offset);
    const header = output.subarray(offset, newline).toString('utf8').split(' ');

    if (header[1] === 'missing') {
      offset = newline + 1;
      continue;
    }

    const size = Number(header[2]);

    files.set(path, output.subarray(newline + 1, newline + 1 + size).toString('utf8'));
    offset = newline + 1 + size + 1;
  }

  return files;
}

/**
 * `[commit, path]` of every extension build file deleted in the history of `revision` and of every local ref (sources
 * can live on branches the pinned revision does not descend from), newest first.
 */
export function deletedBuildFiles(checkout, revision) {
  const output = git(checkout, [
    'log',
    revision,
    '--all',
    '--diff-filter=D',
    '--no-renames',
    '--name-only',
    '-z',
    '--format=%x01%H',
    '--',
    'src/*/*/build.gradle',
    'src/*/*/build.gradle.kts',
  ]).toString('utf8');
  const deleted = [];

  for (const record of output.split('\x01').filter(Boolean)) {
    const [head, ...rest] = record.split('\0');
    const [commit, ...inline] = head.split('\n');

    for (const path of [...inline, ...rest].map((value) => value.trim()).filter(Boolean)) deleted.push([commit.trim(), path]);
  }

  return deleted;
}

/** Commits of `revision`'s history and of every local ref that touched `paths`, newest first. */
export function commitsTouching(checkout, revision, paths) {
  return git(checkout, ['log', revision, '--all', '--format=%H', '--', ...paths])
    .toString('utf8')
    .split('\n')
    .filter(Boolean);
}

export function commitDate(checkout, commit) {
  return git(checkout, ['log', '-1', '--format=%cI', commit]).toString('utf8').trim();
}
