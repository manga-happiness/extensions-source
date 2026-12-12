import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pinnedUpstreams } from '../sources.mjs';
import { parseArguments } from './backup-report.mjs';
import { legacyCandidates, parseExtensionKts } from './gradle-dsl.mjs';
import { mihonSourceId } from './mihon-id.mjs';
import { commitDate, commitsTouching, deletedBuildFiles, hasCommit, listFiles, readFiles } from './upstream-git.mjs';

export const KEIYOUSHI = 'https://github.com/keiyoushi/extensions-source';
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

/** File of each ported workspace that records the upstream declarations its provenance check verifies offline. */
export const UPSTREAM_RECORD = 'upstream.json';

/** Default revision for new ports: the first pinned revision of Keiyoushi. */
export function pinnedRevision() {
  const revision = pinnedUpstreams[KEIYOUSHI]?.[0];

  if (!revision) throw new Error(`${KEIYOUSHI} is not pinned in scripts/sources.mjs`);

  return revision;
}

export function assertCheckout(checkout, revision) {
  if (!hasCommit(checkout, revision)) {
    throw new Error(`${checkout} does not contain ${revision}; run "git -C ${checkout} fetch origin ${revision}" first`);
  }
}

/** Mihon IDs of a parsed source: the current one and those of earlier versionIds under the same name. */
export function sourceIds(source) {
  if (source.id) return { sourceId: source.id, previousIds: [] };
  const previousIds = [];

  for (let version = 1; version < source.versionId; version++) previousIds.push(mihonSourceId(source.name, source.lang, version));

  return { sourceId: mihonSourceId(source.name, source.lang, source.versionId), previousIds };
}

/** Indexes every extension source at `revision`: one entry per (extension, lang) with its Mihon IDs. */
export function buildUpstreamIndex(checkout, revision) {
  const buildFiles = listFiles(checkout, revision, ['src']).filter((path) => /^src\/[^/]+\/[^/]+\/build\.gradle\.kts$/.test(path));
  const lineCounts = new Map();

  for (const path of listFiles(checkout, revision, ['src', 'lib-multisrc']).filter((file) => file.endsWith('.kt'))) {
    const directory = path
      .split('/')
      .slice(0, path.startsWith('lib-multisrc/') ? 2 : 3)
      .join('/');

    lineCounts.set(directory, (lineCounts.get(directory) ?? 0) + 1);
  }

  const contents = readFiles(checkout, revision, buildFiles);
  const sources = [];
  const extensions = [];

  for (const [path, text] of contents) {
    const directory = path.slice(0, -'/build.gradle.kts'.length);
    const extension = parseExtensionKts(text);

    extensions.push({
      path: directory,
      name: extension.name,
      theme: extension.theme,
      themePath: extension.theme ? `lib-multisrc/${extension.theme}` : undefined,
      kotlinFiles: lineCounts.get(directory) ?? 0,
      uninterpreted: extension.uninterpreted,
    });

    for (const source of extension.sources) {
      sources.push({
        path: directory,
        extensionName: extension.name,
        name: source.name,
        lang: source.lang,
        versionId: source.versionId,
        explicitId: source.id,
        baseUrl: source.baseUrl,
        theme: extension.theme,
        ...sourceIds(source),
      });
    }
  }

  return { revision, extensions, sources };
}

const combinations = (candidates) => {
  const ids = new Map(candidates.ids.map((id) => [id, { id, explicit: true }]));

  for (const name of candidates.names) {
    for (const lang of candidates.langs) {
      for (const version of candidates.versions) {
        const id = mihonSourceId(name, lang, version);

        if (!ids.has(id)) ids.set(id, { id, name, lang, versionId: version });
      }
    }
  }

  return ids;
};

/**
 * Looks up `wanted` IDs in the history of `revision`: extensions deleted before it (read at the parent of the deleting
 * commit) and earlier names of the live `paths`. Returns matches keyed by ID; history never makes a source portable.
 */
export function findInHistory(checkout, revision, wanted, paths = []) {
  const found = new Map();
  const want = new Set(wanted);

  if (want.size === 0) return found;
  // A directory still holding a build file at `revision` is live: its deleted `build.gradle` was a format migration.
  const seen = new Set(
    listFiles(checkout, revision, ['src'])
      .filter((path) => /^src\/[^/]+\/[^/]+\/build\.gradle(\.kts)?$/.test(path))
      .map((path) => path.split('/').slice(0, 3).join('/')),
  );

  for (const [commit, buildFile] of deletedBuildFiles(checkout, revision)) {
    const directory = buildFile.split('/').slice(0, 3).join('/');

    if (seen.has(directory)) continue;
    seen.add(directory);
    const parent = `${commit}^`;
    const files = readFiles(
      checkout,
      parent,
      listFiles(checkout, parent, [directory]).filter((path) => /\.(kt|gradle|kts)$/.test(path)),
    );

    for (const [id, identity] of combinations(legacyCandidates(directory, files))) {
      if (want.has(id) && !found.has(id)) {
        found.set(id, { kind: 'removed', path: directory, removedIn: commit, removedAt: commitDate(checkout, commit), ...identity });
      }
    }
  }

  for (const directory of paths) {
    const buildPaths = [`${directory}/build.gradle`, `${directory}/build.gradle.kts`];

    for (const commit of commitsTouching(checkout, revision, buildPaths)) {
      const files = readFiles(checkout, commit, buildPaths);

      for (const [id, identity] of combinations(legacyCandidates(directory, files))) {
        if (want.has(id) && !found.has(id)) found.set(id, { kind: 'renamed', path: directory, seenIn: commit, ...identity });
      }
    }
  }

  return found;
}

/** Upstream record of one extension path, stored as `upstream.json` in its workspace. */
export function recordEntry(index, path) {
  const extension = index.extensions.find((candidate) => candidate.path === path);

  if (!extension) throw new Error(`${path} is not an extension at ${index.revision}`);

  return {
    revision: index.revision,
    path,
    extensionName: extension.name,
    ...(extension.themePath ? { multisrc: extension.themePath } : {}),
    sources: index.sources
      .filter((source) => source.path === path)
      .map(({ name, lang, versionId, explicitId, baseUrl, sourceId, previousIds }) => ({
        name,
        lang,
        versionId,
        ...(explicitId ? { explicitId } : {}),
        ...(baseUrl ? { baseUrl } : {}),
        sourceId,
        ...(previousIds.length ? { previousIds } : {}),
      })),
  };
}

/** Upstream record of a platform, stored as `upstream.json` in its workspace. */
export const platformRecord = (revision, path) => ({ revision, path });

/** Workspace of an extension path: `src/<lang>/<dir>` is ported at `extensions/<lang>/<dir>`. */
export const workspaceOf = (path) => 'extensions/' + path.slice('src/'.length);

export async function readUpstreamRecord(workspace, root = repositoryRoot) {
  try {
    return JSON.parse(await readFile(resolve(root, workspace, UPSTREAM_RECORD), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;

    throw error;
  }
}

export async function writeUpstreamRecord(workspace, record, root = repositoryRoot) {
  await writeFile(resolve(root, workspace, UPSTREAM_RECORD), JSON.stringify(record, null, 2) + '\n');
}

async function main() {
  const args = parseArguments(process.argv.slice(2), { values: ['upstream', 'revision', 'json', 'find', 'record', 'paths'] });

  if (!args.upstream) {
    throw new Error(
      'Usage: upstream-index --upstream <keiyoushi checkout> [--revision <commit>] [--json <file>] [--find <id,…> [--paths <dir,…>]] [--record <dir,…>]',
    );
  }

  const revision = args.revision ?? pinnedRevision();

  assertCheckout(args.upstream, revision);
  const index = buildUpstreamIndex(args.upstream, revision);

  if (args.json) await writeFile(args.json, JSON.stringify(index, null, 2) + '\n');

  if (args.record) {
    for (const path of args.record.split(',')) {
      await writeUpstreamRecord(workspaceOf(path), recordEntry(index, path));
      console.log(`Recorded ${path} in ${workspaceOf(path)}/${UPSTREAM_RECORD}`);
    }
  }

  if (args.find) {
    const ids = args.find.split(',');
    const live = new Map(
      index.sources.flatMap((source) => [
        [source.sourceId, source],
        ...source.previousIds.map((id) => [id, { ...source, previous: true }]),
      ]),
    );
    const missing = ids.filter((id) => !live.has(id));
    const history = findInHistory(args.upstream, revision, missing, args.paths?.split(',') ?? []);

    for (const id of ids) {
      const source = live.get(id);

      if (source) {
        console.log(
          `${id}\t${source.previous ? 'previous version of ' : ''}${source.path}\t${source.name}\t${source.lang}\t${source.baseUrl ?? ''}`,
        );
      } else if (history.has(id)) {
        console.log(`${id}\t${history.get(id).kind}\t${history.get(id).path}\t${history.get(id).name ?? 'explicit id'}`);
      } else console.log(`${id}\tnot found`);
    }
  }

  if (!args.json && !args.record && !args.find) {
    console.log(`${index.extensions.length} extensions, ${index.sources.length} sources at ${revision}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
