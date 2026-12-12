import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { decodeBackup } from './tachibk.mjs';

/** Mihon/Komikku IDs that belong to the application itself, never to an extension. */
export const appInternalSources = new Map([
  ['0', 'Local source'],
  ['6969', 'MergedSource (Komikku/TachiyomiSY)'],
]);

const hostOf = (value) => {
  try {
    return new URL(value).host || undefined;
  } catch {
    return undefined;
  }
};

/** Per-source summary of a decoded backup: works in library and history only, read chapters, domains, merges. */
export function buildBackupReport(backup) {
  const names = new Map(backup.sources.map((source) => [source.sourceId, source.name]));
  const bySource = new Map();
  const entry = (sourceId) => {
    if (!bySource.has(sourceId)) {
      bySource.set(sourceId, {
        sourceId,
        name: names.get(sourceId) ?? '',
        internal: appInternalSources.get(sourceId),
        libraryWorks: 0,
        historyWorks: 0,
        chapters: 0,
        readChapters: 0,
        lastRead: 0,
        domains: new Set(),
        samples: [],
        merged: [],
      });
    }

    return bySource.get(sourceId);
  };

  for (const source of backup.sources) entry(source.sourceId);

  for (const work of backup.works) {
    const summary = entry(work.sourceId);

    if (work.favorite) summary.libraryWorks++;
    else summary.historyWorks++;
    summary.chapters += work.chapters.length;
    summary.readChapters += work.chapters.filter((chapter) => chapter.read).length;

    for (const history of work.history) summary.lastRead = Math.max(summary.lastRead, history.lastRead);

    for (const url of [work.url, work.thumbnailUrl, ...work.chapters.slice(0, 3).map((chapter) => chapter.url)]) {
      const host = hostOf(url);

      if (host) summary.domains.add(host);
    }

    if (summary.samples.length < 3) summary.samples.push({ title: work.title, url: work.url, chapterUrl: work.chapters[0]?.url ?? '' });

    if (work.merged.length) {
      summary.merged.push({
        title: work.title,
        references: work.merged
          .filter((reference) => reference.mangaSourceId !== work.sourceId)
          .map((reference) => ({ sourceId: reference.mangaSourceId, url: reference.mangaUrl })),
      });
    }
  }

  const sources = [...bySource.values()]
    .map((summary) => ({
      ...summary,
      lastRead: summary.lastRead ? new Date(summary.lastRead).toISOString() : null,
      domains: [...summary.domains].sort(),
    }))
    .sort(
      (left, right) =>
        right.libraryWorks + right.historyWorks - (left.libraryWorks + left.historyWorks) || left.sourceId.localeCompare(right.sourceId),
    );

  return {
    works: backup.works.length,
    libraryWorks: backup.works.filter((work) => work.favorite).length,
    chapters: backup.works.reduce((total, work) => total + work.chapters.length, 0),
    repositories: backup.repositories,
    sources,
  };
}

const cell = (value) => String(value ?? '').replaceAll('|', '\\|');

export function renderBackupReport(report) {
  const lines = [
    '# Backup sources',
    '',
    `${report.works} works (${report.libraryWorks} in the library), ${report.chapters} chapters, ${report.sources.length} source IDs.`,
    '',
    '| Source ID | Name | Library | History | Read chapters | Last read | Domains | Sample |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const source of report.sources) {
    lines.push(
      `| ${source.sourceId} | ${cell(source.internal ?? source.name) || '(empty)'} | ${source.libraryWorks} | ${source.historyWorks} | ${source.readChapters} | ${source.lastRead?.slice(0, 10) ?? '-'} | ${cell(source.domains.join(', '))} | ${cell(source.samples[0]?.url)} |`,
    );
  }

  const merged = report.sources.flatMap((source) => source.merged.map((work) => ({ ...work, sourceId: source.sourceId })));

  if (merged.length) {
    lines.push('', '## Merged works', '');

    for (const work of merged) {
      lines.push(`- ${cell(work.title)}: ${work.references.map((reference) => `${reference.sourceId} ${cell(reference.url)}`).join('; ')}`);
    }
  }

  return lines.join('\n') + '\n';
}

export function parseArguments(argv, options) {
  const values = { _: [] };

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];

    if (!argument.startsWith('--')) values._.push(argument);
    else if (options.flags?.includes(argument.slice(2))) values[argument.slice(2)] = true;
    else if (options.values.includes(argument.slice(2)) && index + 1 < argv.length) values[argument.slice(2)] = argv[++index];
    else throw new Error(`Unknown or incomplete option ${argument}`);
  }

  return values;
}

async function main() {
  const args = parseArguments(process.argv.slice(2), { values: ['json', 'markdown'] });

  if (args._.length !== 1) throw new Error('Usage: backup-report <backup.tachibk> [--json <file>] [--markdown <file>]');
  const report = buildBackupReport(decodeBackup(await readFile(args._[0])));

  if (args.json) await writeFile(args.json, JSON.stringify(report, null, 2) + '\n');
  if (args.markdown) await writeFile(args.markdown, renderBackupReport(report));
  if (!args.json && !args.markdown) process.stdout.write(renderBackupReport(report));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
