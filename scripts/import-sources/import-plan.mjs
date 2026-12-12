import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { loadSourceEntries } from '../sources.mjs';
import { buildBackupReport, parseArguments } from './backup-report.mjs';
import { decodeBackup } from './tachibk.mjs';
import { assertCheckout, buildUpstreamIndex, findInHistory, pinnedRevision } from './upstream-index.mjs';
import { listFiles, readFiles } from './upstream-git.mjs';

/** Every Mihon ID a local source answers to: `upstream.sourceId` (primary) and `acceptedUpstreamSourceIds`. */
export function localSourceIds(manifests) {
  const ids = new Map();

  for (const manifest of manifests) {
    if (manifest.upstream?.sourceId) ids.set(manifest.upstream.sourceId, { id: manifest.id, role: 'primary' });

    for (const [index, accepted] of (manifest.acceptedUpstreamSourceIds ?? []).entries()) {
      ids.set(accepted, { id: manifest.id, role: !manifest.upstream?.sourceId && index === 0 ? 'primary' : 'accepted' });
    }
  }

  return ids;
}

const normalize = (value) => (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const hostOf = (value) => {
  try {
    return new URL(value).host.replace(/^www\./, '');
  } catch {
    return undefined;
  }
};

/** Upstream paths worth scanning for earlier names of a backup source: same normalized name or same domain. */
export function historyHints(source, index) {
  const domains = new Set(source.domains.map((domain) => domain.replace(/^www\./, '')));
  const name = normalize(source.name);

  return [
    ...new Set(
      index.sources
        .filter((candidate) => (name && normalize(candidate.name) === name) || domains.has(hostOf(candidate.baseUrl ?? '')))
        .map((candidate) => candidate.path),
    ),
  ];
}

/**
 * Classifies every source of a backup report against the upstream index, its history and the local manifests:
 * `ported`, `convert`, `old-id`, `removed`, `app-internal` or `unknown`.
 */
export function classifySources(report, index, manifests, history = new Map()) {
  const local = localSourceIds(manifests);
  const current = new Map(index.sources.map((source) => [source.sourceId, source]));
  const previous = new Map(index.sources.flatMap((source) => source.previousIds.map((id) => [id, source])));
  const renamed = new Map([...history].filter(([, entry]) => entry.kind === 'renamed'));
  const extension = (path) => index.extensions.find((candidate) => candidate.path === path);

  return report.sources.map((source) => {
    const base = {
      sourceId: source.sourceId,
      name: source.internal ?? source.name,
      libraryWorks: source.libraryWorks,
      historyWorks: source.historyWorks,
      domains: source.domains,
    };
    const upstream = (entry) => ({
      path: entry.path,
      name: entry.name,
      lang: entry.lang,
      versionId: entry.versionId,
      baseUrl: entry.baseUrl,
      theme: extension(entry.path)?.theme,
    });

    if (source.internal) return { ...base, class: 'app-internal', action: 'Not a source: resolve its works by manual search.' };

    if (local.has(source.sourceId)) {
      const match = local.get(source.sourceId);

      return { ...base, class: 'ported', local: match.id, action: `Matches ${match.id} (${match.role}).` };
    }

    if (current.has(source.sourceId)) {
      return { ...base, class: 'convert', upstream: upstream(current.get(source.sourceId)), action: 'Port with import:scaffold.' };
    }

    const older =
      previous.get(source.sourceId) ??
      (renamed.has(source.sourceId) ? current.get(sourceIdOfPath(index, renamed.get(source.sourceId))) : undefined);

    if (older) {
      const owner = [...local.values()].find(
        (match) => manifests.find((manifest) => manifest.id === match.id)?.upstream?.path === older.path,
      );

      return {
        ...base,
        class: 'old-id',
        upstream: upstream(older),
        local: owner?.id,
        action: `Earlier ID of ${older.path}: add it to acceptedUpstreamSourceIds of ${owner?.id ?? 'its port'}.`,
      };
    }

    if (history.get(source.sourceId)?.kind === 'removed') {
      const removed = history.get(source.sourceId);

      return {
        ...base,
        class: 'removed',
        upstream: { path: removed.path, name: removed.name, removedIn: removed.removedIn, removedAt: removed.removedAt },
        action: 'Removed upstream: not portable at the pinned revision; resolve its works by manual search.',
      };
    }

    return { ...base, class: 'unknown', action: 'Not found upstream: resolve its works by manual search.' };
  });
}

function sourceIdOfPath(index, entry) {
  return index.sources.find(
    (source) => source.path === entry.path && (!entry.lang || source.lang === entry.lang || source.lang.startsWith(entry.lang)),
  )?.sourceId;
}

/** Kotlin line counts of the upstream paths (and themes) the plan asks to convert. */
export function measure(checkout, revision, plan) {
  const paths = [
    ...new Set(
      plan
        .filter((entry) => entry.class === 'convert')
        .flatMap((entry) => [entry.upstream.path, entry.upstream.theme && `lib-multisrc/${entry.upstream.theme}`]),
    ),
  ].filter(Boolean);
  const lines = new Map();

  for (const path of paths) {
    const files = readFiles(
      checkout,
      revision,
      listFiles(checkout, revision, [path]).filter((file) => file.endsWith('.kt')),
    );

    lines.set(
      path,
      [...files.values()].reduce((total, text) => total + text.split('\n').length, 0),
    );
  }

  for (const entry of plan) {
    if (entry.class !== 'convert') continue;
    entry.upstream.kotlinLines = lines.get(entry.upstream.path);

    if (entry.upstream.theme) entry.upstream.themeLines = lines.get(`lib-multisrc/${entry.upstream.theme}`);
  }

  return plan;
}

const cell = (value) => String(value ?? '').replaceAll('|', '\\|');
const order = ['convert', 'old-id', 'ported', 'removed', 'app-internal', 'unknown'];

export function renderPlan(plan, revision) {
  const lines = [`# Import plan`, '', `Upstream revision: \`${revision}\`.`, ''];

  for (const kind of order) {
    const entries = plan.filter((entry) => entry.class === kind);

    if (!entries.length) continue;
    lines.push(
      `## ${kind} (${entries.length})`,
      '',
      '| Source ID | Name | Library | History | Upstream | Multisrc | Size | Action |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
    );

    for (const entry of entries) {
      const size = entry.upstream?.kotlinLines
        ? `${entry.upstream.kotlinLines}${entry.upstream.themeLines ? ` + ${entry.upstream.themeLines}` : ''} lines`
        : '';

      lines.push(
        `| ${entry.sourceId} | ${cell(entry.name) || '(empty)'} | ${entry.libraryWorks} | ${entry.historyWorks} | ${cell(entry.upstream?.path)} ${cell(entry.upstream?.lang)} | ${cell(entry.upstream?.theme)} | ${size} | ${cell(entry.action)} |`,
      );
    }

    lines.push('');
  }

  return lines.join('\n');
}

async function main() {
  const args = parseArguments(process.argv.slice(2), { values: ['backup', 'upstream', 'revision', 'json', 'markdown'] });

  if (!args.backup || !args.upstream) {
    throw new Error(
      'Usage: import-plan --backup <backup.tachibk> --upstream <keiyoushi checkout> [--json <file>] [--markdown <file>] (run npm run build first)',
    );
  }

  const revision = args.revision ?? pinnedRevision();

  assertCheckout(args.upstream, revision);
  const report = buildBackupReport(decodeBackup(await readFile(args.backup)));
  const index = buildUpstreamIndex(args.upstream, revision);
  const manifests = (await loadSourceEntries()).map((entry) => entry.manifest);
  const first = classifySources(report, index, manifests);
  const unresolved = first.filter((entry) => entry.class === 'unknown');
  const hints = [
    ...new Set(
      unresolved.flatMap((entry) =>
        historyHints(
          report.sources.find((source) => source.sourceId === entry.sourceId),
          index,
        ),
      ),
    ),
  ];
  const history = unresolved.length
    ? findInHistory(
        args.upstream,
        revision,
        unresolved.map((entry) => entry.sourceId),
        hints,
      )
    : new Map();
  const plan = measure(args.upstream, revision, classifySources(report, index, manifests, history));

  if (args.json) await writeFile(args.json, JSON.stringify({ revision, sources: plan }, null, 2) + '\n');
  if (args.markdown) await writeFile(args.markdown, renderPlan(plan, revision));
  if (!args.json && !args.markdown) process.stdout.write(renderPlan(plan, revision));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
