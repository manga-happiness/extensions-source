import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));

/**
 * Workspaces exactly `depth` directory levels below `base` that hold a `package.json`, sorted by path. Workspaces
 * are found by convention, never listed by hand, so adding a source or platform only touches its own folder.
 */
export function discoverWorkspaces(base, depth, from = root) {
  const found = [];
  const visit = (relative, level) => {
    const directory = resolve(from, relative);

    if (!existsSync(directory)) return;

    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const child = `${relative}/${entry.name}`;

      if (level === depth) {
        if (existsSync(resolve(from, child, 'package.json'))) found.push(child);
      } else visit(child, level + 1);
    }
  };

  visit(base, 1);

  return found.sort();
}

/** Root `package.json` workspace globs; platforms come first so they build before the sources that bundle them. */
export const workspaceGlobs = ['platforms/*/*/*', 'extensions/*/*'];

/** Source workspaces `extensions/<language>/<name>`. Upstream paths mirror them as `src/<language>/<name>`. */
export const sourceWorkspaces = discoverWorkspaces('extensions', 2);

/**
 * Platform workspaces `platforms/<family>/<name>/v<major>`: the software many sites run (adapted from
 * `lib-multisrc/<name>`), grouped by family (`wordpress` for WordPress themes and plugins, `standalone` for sites
 * that are their own application). Each major is its own workspace, so sources can stay on an older major while
 * others move to a newer one. Sources pin a platform exactly and the publisher bundles it; platforms are never
 * published on their own.
 */
export const platformWorkspaces = discoverWorkspaces('platforms', 3);

/** Pinned upstream revisions of every repository ports adapt. The first is the default for new ports. */
export const pinnedUpstreams = {
  'https://github.com/keiyoushi/extensions-source': [
    '8ca05b73ada878e8619bd9ed342171bffda107f4',
    '3b0a5e269ddf1284eaf99422f3100951f0aeb9fa',
    'f8f1cfa97451f0920ede37d9c9e092fc859abe65',
    '755aba3059995425eeab7353ea83990c944e5032',
    'ef952a64df831c33c29c276d9c283b4cd7633ce1',
    '8f3b1eaca08074f3f7d10cc036d6a4339461ee6f',
  ],
};

/**
 * Source IDs deliberately removed after publication, `{ "<id>": "<reason>" }` in `retired-sources.json`. Every other
 * ID ever published must keep existing: installations, library links and URLs depend on it.
 */
export async function readRetiredSources(from = root) {
  return JSON.parse(await readFile(resolve(from, 'retired-sources.json'), 'utf8'));
}

export const upstreamPath = (directory) => 'src/' + directory.slice('extensions/'.length);

/**
 * esbuild plugin that resolves each platform package to the `src/index.ts` of its workspace, so sources bundle
 * from their sources and nothing needs a compiled `dist/`.
 */
export const platformsFromSource = {
  name: 'platforms-from-source',
  setup(builder) {
    const platforms = new Map(
      platformWorkspaces.map((workspace) => [
        JSON.parse(readFileSync(resolve(root, workspace, 'package.json'), 'utf8')).name,
        resolve(root, workspace, 'src/index.ts'),
      ]),
    );

    builder.onResolve({ filter: /^@manga-happiness-sources\/platform-/ }, ({ path }) => {
      const entry = platforms.get(path);

      return entry ? { path: entry } : { errors: [{ text: `Unknown platform package ${path}` }] };
    });
  },
};

/**
 * Loads the sources of `directories` (every source workspace by default) from one esbuild bundle of their
 * `src/`, without type checking or a compiled `dist/`. A workspace exports either a single
 * `{ manifest, createSource }` or a `sources` record of variants keyed by source ID.
 */
export async function loadSourceEntries(directories = sourceWorkspaces) {
  const contents = [
    ...directories.map((directory, index) => `import * as w${index} from ${JSON.stringify(`./${directory}/src/index.ts`)};`),
    `export const workspaces = [${directories.map((directory, index) => `[${JSON.stringify(directory)}, w${index}]`).join(', ')}];`,
    '',
  ].join('\n');
  const result = await build({
    stdin: { contents, resolveDir: root, sourcefile: 'source-declarations.ts', loader: 'ts' },
    bundle: true,
    platform: 'node',
    target: 'node26',
    format: 'esm',
    write: false,
    external: ['@manga-happiness/extractor-sdk'],
    plugins: [platformsFromSource],
    logLevel: 'silent',
  });
  // Written under the repository so the SDK resolves from its node_modules; removed once imported.
  const file = resolve(root, '.build', `source-declarations-${randomUUID()}.mjs`);

  await mkdir(resolve(root, '.build'), { recursive: true });
  await writeFile(file, result.outputFiles[0].contents);
  let workspaces;

  try {
    ({ workspaces } = await import(pathToFileURL(file).href));
  } finally {
    await rm(file, { force: true });
  }

  const entries = [];

  for (const [directory, module] of workspaces) {
    if (module.sources) {
      for (const [id, variant] of Object.entries(module.sources)) {
        entries.push({ directory, variant: id, manifest: variant.manifest, createSource: variant.createSource });
      }
    } else entries.push({ directory, manifest: module.manifest, createSource: module.createSource });
  }

  return entries;
}

/**
 * Groups the sources into publishable packages, one per workspace. Every package uses the one format,
 * `packageVersion: 1`, which declares its sources in `sources.json`. A workspace with one source is named by
 * its source ID; a workspace exporting `sources` is named `<folder>.<workspace>` (for example `all.mangaplus`),
 * and its sources must share one version.
 */
export async function loadSourcePackages(directories = sourceWorkspaces) {
  const packages = new Map();

  for (const entry of await loadSourceEntries(directories)) {
    const current = packages.get(entry.directory) ?? { directory: entry.directory, entries: [] };

    current.entries.push(entry);
    packages.set(entry.directory, current);
  }

  return [...packages.values()].map(({ directory, entries }) => {
    const multi = entries.some((entry) => entry.variant);
    const versions = new Set(entries.map((entry) => entry.manifest.version));

    if (versions.size !== 1) {
      throw new Error(`${directory}: every source of one package must share a version`);
    }

    return {
      directory,
      entries,
      packageVersion: 1,
      shared: multi,
      id: multi ? directory.split('/').slice(-2).join('.') : entries[0].manifest.id,
      version: entries[0].manifest.version,
    };
  });
}

/**
 * esbuild entry options for one package. The generated bundle adds the archive's manifest fields to
 * both the exported source entries and the instances their factories create.
 */
export function packageBundleEntry(sourcePackage, manifestFields) {
  const imports = sourcePackage.shared
    ? "import { sources as entries } from './src/index.ts';"
    : "import { manifest, createSource } from './src/index.ts';\nconst entries = { [manifest.id]: { manifest, createSource } };";
  const contents = [
    imports,
    `const manifestFields = ${JSON.stringify(manifestFields)};`,
    'export const sources = Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, {',
    '  manifest: { ...entry.manifest, ...manifestFields },',
    '  createSource: (context) => {',
    '    const source = entry.createSource(context);',
    '    return { ...source, manifest: { ...source.manifest, ...manifestFields } };',
    '  },',
    '}]));',
    '',
  ].join('\n');

  return {
    stdin: { contents, resolveDir: resolve(root, sourcePackage.directory), sourcefile: `${sourcePackage.id}.ts`, loader: 'ts' },
  };
}
