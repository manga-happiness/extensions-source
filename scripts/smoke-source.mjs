import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import { createEphemeralStandaloneContextFromFile, createStandaloneContextFromFile } from '@manga-happiness/source-runtime';
import { writeImage } from '@manga-happiness/extractor-testkit';
import { loadSourceEntries } from './sources.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({
  options: {
    source: { type: 'string' },
    query: { type: 'string', default: 'One Piece' },
    output: { type: 'string' },
    'runtime-config': { type: 'string' },
    'keep-session': { type: 'boolean', default: false },
  },
});
const entries = await loadSourceEntries();
const entry = entries.find((value) => value.manifest.id === values.source);
const factory = entry?.createSource;

if (!factory) throw new Error('--source must select one of: ' + entries.map((entry) => entry.manifest.id).join(', '));
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const output = resolve(root, values.output ?? `.build/standalone-smoke/${values.source}/${runId}`);

await mkdir(output, { recursive: true });
const report = {
  sourceId: values.source,
  query: values.query,
  startedAt: new Date().toISOString(),
  ...(entry.manifest.upstream ? { upstreamRevision: entry.manifest.upstream.revision } : {}),
  result: 'running',
  stages: [],
};
let context;
let stageName = 'configuration';
const abort = new AbortController();

process.once('SIGINT', () => abort.abort(new DOMException('Cancelled by user', 'AbortError')));
const save = async () => writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
const stage = async (name, operation, summarize) => {
  stageName = name;
  const start = performance.now();
  const result = await operation();

  report.stages.push({
    stage: name,
    status: 'passed',
    durationMs: Math.round(performance.now() - start),
    ...summarize(result),
  });
  await save();
  console.log(JSON.stringify({ sourceId: values.source, stage: name, status: 'passed' }));

  return result;
};

try {
  context = values['runtime-config']
    ? await (values['keep-session'] ? createStandaloneContextFromFile : createEphemeralStandaloneContextFromFile)(
        resolve(root, values['runtime-config']),
      )
    : createDefaultContext({ sourceId: values.source });
  report.sessionMode = context.ephemeral ? 'ephemeral' : values['runtime-config'] ? 'persistent' : 'memory';
  const source = factory(context);
  const options = { signal: abort.signal };
  const search = await stage(
    'search',
    () => source.getSearchManga({ page: 1, query: values.query }, options),
    (value) => ({ count: value.items.length }),
  );

  await writeFile(resolve(output, 'search.json'), JSON.stringify(search, null, 2));

  if (!search.items[0]) throw new SourceError('INVALID_RESPONSE', 'No matching manga');
  const update = await stage(
    'details-and-chapters',
    () => source.getMangaUpdate({ manga: search.items[0], fetchDetails: true, fetchChapters: true }, options),
    (value) => ({ chapterCount: value.chapters?.length ?? 0 }),
  );

  await writeFile(resolve(output, 'update.json'), JSON.stringify(update, null, 2));

  if (!update.chapters?.[0]) throw new SourceError('INVALID_RESPONSE', 'No chapters');
  const pages = await stage(
    'pages',
    () =>
      source.getPageList(update.chapters[0], {
        ...options,
        operationId: `standalone-smoke-${runId}`,
      }),
    (value) => ({ pageCount: value.length }),
  );

  await writeFile(resolve(output, 'pages.json'), JSON.stringify(pages, null, 2));

  if (!pages[0]) throw new SourceError('INVALID_RESPONSE', 'No pages');
  await stage(
    'image',
    async () => writeImage(await source.getImage(pages[0], options), resolve(output, 'first-image.bin')),
    (value) => ({ bytes: value.bytes, contentType: value.contentType }),
  );
  report.result = 'passed';
} catch (error) {
  report.result = 'blocked';
  report.stages.push({
    stage: stageName,
    status: 'blocked',
    errorCode: error instanceof SourceError ? error.code : (error?.name ?? 'ERROR'),
    ...(error?.details?.status ? { httpStatus: error.details.status } : {}),
    ...(error?.cause?.code ? { networkCode: error.cause.code } : {}),
  });

  for (const stage of ['search', 'details-and-chapters', 'pages', 'image']) {
    if (!report.stages.some((record) => record.stage === stage)) report.stages.push({ stage, status: 'not-reached' });
  }

  process.exitCode = 2;
} finally {
  try {
    if (context?.close) await context.close();
    else await context?.http?.close?.();
    context?.references?.clear();
    report.sessionCleanup = {
      completed: true,
      discardedState: context?.ephemeral === true || report.sessionMode === 'memory',
    };
  } catch (error) {
    report.result = 'blocked';
    report.sessionCleanup = {
      completed: false,
      errorCode: error?.code ?? error?.name ?? 'CLEANUP_FAILED',
    };
    process.exitCode = 2;
  }

  report.completedAt = new Date().toISOString();
  await save();
  console.log(
    JSON.stringify({
      sourceId: values.source,
      result: report.result,
      report: resolve(output, 'report.json'),
    }),
  );
}
