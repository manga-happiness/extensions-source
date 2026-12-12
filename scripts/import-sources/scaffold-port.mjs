import { createHash } from 'node:crypto';
import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { platformPackage, sdkPackage as SDK_PACKAGE, sdkVersion } from '../architecture-rules.mjs';
import { discoverWorkspaces } from '../sources.mjs';
import { parseArguments } from './backup-report.mjs';
import { isMihonSourceId } from './mihon-id.mjs';
import {
  assertCheckout,
  buildUpstreamIndex,
  pinnedRevision,
  platformRecord,
  readUpstreamRecord,
  recordEntry,
  writeUpstreamRecord,
} from './upstream-index.mjs';

/**
 * Generates the workspace of a port from a pinned upstream path (`src/<lang>/<dir>`) or a platform
 * (`lib-multisrc/<name>` at `platforms/<family>/<name>/v<major>`): manifest with provenance and computed IDs, notices,
 * port notes, fixtures, initial tests and its `upstream.json`. Workspaces are discovered by convention, so nothing
 * outside the new folder changes. Generated code carries `PORT_PENDING`, which the provenance check refuses.
 */

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

const slug = (value) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const pascal = (value) =>
  value.replace(/(^|[^A-Za-z0-9]+)([A-Za-z0-9])/g, (_, __, letter) => letter.toUpperCase()).replace(/[^A-Za-z0-9]/g, '');
const md5 = (value) => createHash('md5').update(value, 'utf8').digest('hex');

/** Stable local ID of an upstream source: `<lang prefix>.<name slug>`; `pt-BR` keeps the historical `pt` prefix. */
export function localId(source, multi) {
  const prefix = multi ? source.lang.toLowerCase() : source.lang.split('-')[0].toLowerCase();

  return `${prefix}.${slug(source.name)}`;
}

const derivation = (source) =>
  source.explicitId
    ? `the explicit upstream \`id = ${source.explicitId}\``
    : `the first 8 MD5 bytes of \`${source.name.toLowerCase()}/${source.lang}/${source.versionId}\`, sign bit cleared (MD5 ${md5(`${source.name.toLowerCase()}/${source.lang}/${source.versionId}`)})`;

function header(paths, revision, changes) {
  return [
    '// SPDX-License-Identifier: Apache-2.0',
    `// Adapted from Keiyoushi extensions-source, ${paths.join(' and ')}, ${revision}; Keiyoushi/Tachiyomi contributors.`,
    `// Changes: ${changes}`,
  ].join('\n');
}

function notices(title, paths, revision) {
  return `# Third-party notices: ${title}

This package contains only the notices and license texts that apply to it. The
MIT license in \`LICENSE\` covers original Manga Happiness code; it does not
replace the terms of the adapted upstream code below.

## Keiyoushi extensions-source

- Upstream: https://github.com/keiyoushi/extensions-source
- Reference: \`${revision}\`
- Paths: ${paths.map((path) => `\`${path}/\``).join(', ')}.
- Attribution: Keiyoushi extensions-source and its contributors, including the
  Tachiyomi extensions contributors whose work the project continues.
- Terms: Apache License 2.0; the exact upstream license is retained in
  \`LICENSES/Keiyoushi-Apache-2.0.txt\`.
- Adaptations: TypeScript port of discovery, metadata and page acquisition,
  replacing Android APIs with SDK capabilities.
  Each adapted file identifies the upstream path/revision and its
  modifications; \`PORT_NOTES.md\` describes the port.

The pinned reference has no root \`NOTICE\` file. Upstream copyright and license
notices are retained verbatim where present. These Apache-2.0 adaptations are not
represented as exclusively MIT.
`;
}

const tsconfig = `{
  "extends": "../../../tsconfig.node.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
`;

function packageJson(name, sdkVersion, dependencies, scripts, license = 'Apache-2.0', version = '1.0.0') {
  return (
    JSON.stringify(
      {
        name,
        version,
        private: true,
        type: 'module',
        license,
        engines: { node: '26.13.0', npm: '12.2.2' },
        exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
        files: ['dist', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'LICENSES'],
        scripts: {
          ...scripts,
          build: 'tsc -p tsconfig.json',
          test: 'vitest run --passWithNoTests',
          lint: 'eslint .',
          'lint:fix': 'eslint . --fix',
        },
        dependencies: { [SDK_PACKAGE]: sdkVersion, ...dependencies },
      },
      null,
      2,
    ) + '\n'
  );
}

async function exists(path) {
  try {
    await access(path);

    return true;
  } catch {
    return false;
  }
}

async function writeAll(directory, files) {
  for (const [path, content] of Object.entries(files)) {
    const target = resolve(directory, path);

    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

/** Majors of a platform present in `root`, ascending. */
async function platformMajors(root, family, name) {
  return discoverWorkspaces(`platforms/${family}`, 2, root)
    .filter((workspace) => workspace.startsWith(`platforms/${family}/${name}/v`))
    .map((workspace) => Number(workspace.split('/v').at(-1)))
    .filter(Number.isInteger)
    .sort((left, right) => left - right);
}

/** Newest major of the platform adapting `path` (`lib-multisrc/<name>`), as `{ name, version }` of its package. */
export async function platformFor(root, path) {
  const candidates = [];

  for (const workspace of discoverWorkspaces('platforms', 3, root)) {
    if ((await readUpstreamRecord(workspace, root))?.path !== path) continue;
    const pkg = JSON.parse(await readFile(resolve(root, workspace, 'package.json'), 'utf8'));

    candidates.push({ workspace, name: pkg.name, version: pkg.version, major: Number(pkg.version.split('.')[0]) });
  }

  return candidates.sort((left, right) => right.major - left.major)[0];
}

/** Files of a platform workspace at `platforms/<family>/<name>/v<major>`. */
export function platformFiles({ family, name, major, revision, sdkVersion }) {
  const path = `lib-multisrc/${name}`;

  return {
    'package.json': packageJson(platformPackage(family, name, major), sdkVersion, {}, {}, 'Apache-2.0', `${major}.0.0`),
    'tsconfig.json': tsconfig.replaceAll('../../../', '../../../../'),
    'upstream.json': JSON.stringify(platformRecord(revision, path), null, 2) + '\n',
    'src/index.ts': `${header([path], revision, `TypeScript port of the ${name} platform on the public SDK, shared by the sources that use it.`)}

/** Set while the platform is only scaffolded; the provenance check refuses to package it. */
export const PORT_PENDING = true;
`,
    'PORT_NOTES.md': `# ${name} platform port notes

Reference: Keiyoushi \`${path}\` at \`${revision}\`, under Apache-2.0. Sources that
use this platform bundle it into their own package and cite \`${path}/\` in their
\`THIRD_PARTY_NOTICES.md\` and \`PORT_NOTES.md\`.
`,
  };
}

/** Files of a source workspace for `extension` (one source, or a multi-language package when it has several). */
export function sourceFiles({ extension, sources, revision, sdkVersion, accepted, ids, platform }) {
  const multi = sources.length > 1;
  const directory = extension.path.slice('src/'.length);
  const paths = [extension.path, ...(extension.theme ? [extension.themePath] : [])];
  const title = `${extension.name} (${ids.map((id) => `\`${id}\``).join(', ')})`;
  const symbol = pascal(extension.name);
  const platformImport = platform ? `import * as platform from '${platform.name}';\n` : '';
  const dependencies = platform ? { [platform.name]: platform.version } : {};
  const capabilities = `capabilities: {
    popular: false,
    latestUpdates: false,
    filters: false,
    dynamicFilters: false,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: false,
    upstreamIdentity: 'offline',
  }`;
  const upstream = (source) => `upstream: {
    repository: 'https://github.com/keiyoushi/extensions-source',
    revision: '${revision}',
    path: '${extension.path}',
    sourceId: '${source.sourceId}',
    license: 'Apache-2.0',
  }`;
  const acceptedLine = accepted.length ? `\n  acceptedUpstreamSourceIds: [${accepted.map((id) => `'${id}'`).join(', ')}],` : '';
  const manifest = multi
    ? `${header([extension.path], revision, 'one SDK manifest per upstream language with textual identities and provenance.')}
import type { SourceManifest } from '${SDK_PACKAGE}';

export interface ${symbol}Language {
  id: string;
  language: string;
  sourceId: string;
}

export const ${symbol.charAt(0).toLowerCase() + symbol.slice(1)}Languages: readonly ${symbol}Language[] = [
${sources.map((source, index) => `  { id: '${ids[index]}', language: '${source.lang}', sourceId: '${source.sourceId}' },`).join('\n')}
];

export function manifestFor(language: ${symbol}Language): SourceManifest {
  return {
    id: language.id,
    name: '${sources[0].name}',
    language: language.language,
    version: '1.0.0',
    manifestVersion: 1,
    entrypoint: 'index.mjs',
    ${capabilities.replaceAll('\n  ', '\n    ')},
    upstream: {
      repository: 'https://github.com/keiyoushi/extensions-source',
      revision: '${revision}',
      path: '${extension.path}',
      sourceId: language.sourceId,
      license: 'Apache-2.0',
    },
  };
}
`
    : `${header([extension.path], revision, 'public TypeScript SDK manifest with textual identities, provenance and the offline upstream identity.')}
import type { SourceManifest } from '${SDK_PACKAGE}';

export const manifest: SourceManifest${accepted.length ? ' & { acceptedUpstreamSourceIds: string[] }' : ''} = {
  id: '${ids[0]}',
  name: '${sources[0].name}',
  language: '${sources[0].lang}',
  version: '1.0.0',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  ${capabilities},
  ${upstream(sources[0])},${acceptedLine}
};
`;
  const stub = `${header(paths, revision, 'TypeScript port on the public SDK (pending).')}
import { createDefaultContext, defineSource, SourceError } from '${SDK_PACKAGE}';
import type { SourceFactory, SourceManifest } from '${SDK_PACKAGE}';
${platformImport}
/** Set while the source is only scaffolded; the provenance check refuses to package it. */
export const PORT_PENDING = true;

const pending = async (): Promise<never> => {
  throw new SourceError('UNSUPPORTED_CAPABILITY', 'Port pending');
};

export const create${symbol}Source =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) =>
    defineSource(manifest, () => ({
      getSearchManga: pending,
      getMangaUpdate: pending,
      getPageList: pending,
      getImage: pending,
    }))(provided);
`;
  const index = multi
    ? `${header([extension.path], revision, 'one source per upstream language, keyed by textual source ID, published together in one package.')}
import type { SourceFactory, SourceManifest } from '${SDK_PACKAGE}';
import { ${symbol.charAt(0).toLowerCase() + symbol.slice(1)}Languages, manifestFor } from './manifest.js';
import { create${symbol}Source } from './source.js';

export const sources: Readonly<Record<string, { manifest: SourceManifest; createSource: SourceFactory }>> = Object.fromEntries(
  ${symbol.charAt(0).toLowerCase() + symbol.slice(1)}Languages.map((language) => {
    const manifest = manifestFor(language);

    return [language.id, { manifest, createSource: create${symbol}Source(manifest) }];
  }),
);
`
    : `import { manifest } from './manifest.js';
import { create${symbol}Source } from './source.js';

export { manifest } from './manifest.js';
export const createSource = create${symbol}Source(manifest);
`;
  const identityTest = `import { describe, expect, it } from 'vitest';
${multi ? `import { sources } from './index.js';` : `import { manifest } from './manifest.js';`}

/** Tachiyomi source ID: first 8 bytes of an MD5 digest, sign bit cleared (the source sandbox has no node:crypto). */
const tachiyomiSourceId = (md5Hex: string) => String(BigInt('0x' + md5Hex.slice(0, 16)) & 0x7fffffffffffffffn);

describe('${extension.name} upstream identity', () => {
${sources
  .map((source, index) => {
    const declared = multi ? `sources['${ids[index]}']!.manifest.upstream?.sourceId` : 'manifest.upstream?.sourceId';

    return source.explicitId
      ? `  it('declares the explicit upstream id of ${source.lang}', () => {
    expect(${declared}).toBe('${source.explicitId}');
  });`
      : `  it('declares the Tachiyomi ID of ${source.name} ${source.lang} versionId ${source.versionId}', () => {
    expect(${declared}).toBe(tachiyomiSourceId('${md5(`${source.name.toLowerCase()}/${source.lang}/${source.versionId}`)}'));
  });`;
  })
  .join('\n\n')}
${
  accepted.length
    ? `
  it('accepts the IDs of earlier upstream versions', () => {
    expect(manifest.acceptedUpstreamSourceIds).toEqual([${accepted.map((id) => `'${id}'`).join(', ')}]);
  });
`
    : ''
}
  it.todo('converts upstream work and chapter URLs offline');
});
`;
  const identityNotes = sources
    .map((source, index) => `- \`${ids[index]}\`: \`upstream.sourceId\` \`${source.sourceId}\`, ${derivation(source)}.`)
    .join('\n');

  return {
    'package.json': packageJson(`@manga-happiness/${slug(directory.split('/')[1])}`, sdkVersion, dependencies, {
      smoke: `node ../../../scripts/smoke-source.mjs --source ${ids[0]}`,
    }),
    'tsconfig.json': tsconfig,
    'src/manifest.ts': manifest,
    'src/source.ts': stub,
    'src/index.ts': index,
    'src/identity.test.ts': identityTest,
    'fixtures/README.md': `# ${extension.name} controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
\`${revision}\`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.
`,
    'README.md': `# ${extension.name} standalone extractor

Identity: ${ids.map((id) => `\`${id}\``).join(', ')}. See \`PORT_NOTES.md\` for the pinned Apache-2.0 reference.

\`\`\`sh
npm run build
npm run test --workspace @manga-happiness/${slug(directory.split('/')[1])}
npm run smoke --workspace @manga-happiness/${slug(directory.split('/')[1])} -- --query "<title>"
\`\`\`
`,
    'PORT_NOTES.md': `# ${extension.name} port notes

Reference: Keiyoushi ${paths.map((path) => `\`${path}\``).join(' and ')} at
\`${revision}\`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

${identityNotes}${accepted.length ? `\n- Accepted earlier IDs: ${accepted.map((id) => `\`${id}\``).join(', ')}.` : ''}
`,
    'THIRD_PARTY_NOTICES.md': notices(title, paths, revision),
  };
}

/** Copies the newest major of a platform into the next one, so sources can move to it one at a time. */
async function nextMajor(root, family, name) {
  const majors = await platformMajors(root, family, name);

  if (!majors.length) throw new Error(`platforms/${family}/${name} has no major yet; scaffold it with --platform`);
  const current = majors.at(-1);
  const next = current + 1;
  const from = resolve(root, `platforms/${family}/${name}/v${current}`);
  const workspace = `platforms/${family}/${name}/v${next}`;

  await cp(from, resolve(root, workspace), {
    recursive: true,
    filter: (source) => !/[\\/](node_modules|dist)([\\/]|$)/.test(source.slice(from.length)),
  });
  const packagePath = resolve(root, workspace, 'package.json');
  const pkg = JSON.parse(await readFile(packagePath, 'utf8'));

  pkg.name = platformPackage(family, name, next);
  pkg.version = `${next}.0.0`;
  await writeFile(packagePath, JSON.stringify(pkg, null, 2) + '\n');

  return { workspace };
}

export async function scaffold({
  checkout,
  revision,
  path,
  platform,
  nextMajor: next,
  id,
  accept = [],
  root = repositoryRoot,
  sdkVersion,
  index,
}) {
  if (Boolean(path) === Boolean(platform)) throw new Error('Pass exactly one of --path or --platform');

  for (const id of accept) if (!isMihonSourceId(id)) throw new Error(`Invalid accepted ID ${id}`);

  if (platform) {
    const [family, name, ...rest] = platform.split('/');

    if (rest.length || !/^[a-z0-9]+$/.test(family ?? '') || !/^[a-z0-9]+$/.test(name ?? '')) {
      throw new Error('--platform is <family>/<name>, for example wordpress/madara');
    }

    if (next) return nextMajor(root, family, name);
    index ??= buildUpstreamIndex(checkout, revision);

    if (!index.extensions.some((extension) => extension.theme === name)) {
      throw new Error(`No extension uses lib-multisrc/${name} at ${revision}`);
    }

    if ((await platformMajors(root, family, name)).length) {
      throw new Error(`platforms/${family}/${name} already exists; use --next-major for a new major`);
    }

    const workspace = `platforms/${family}/${name}/v1`;
    const files = platformFiles({ family, name, major: 1, revision, sdkVersion });

    await writeAll(resolve(root, workspace), files);

    return { workspace, files: Object.keys(files) };
  }

  index ??= buildUpstreamIndex(checkout, revision);
  const extension = index.extensions.find((candidate) => candidate.path === path);

  if (!extension) throw new Error(`${path} is not an extension at ${revision}`);
  const sources = index.sources.filter((source) => source.path === path);

  if (id && (sources.length !== 1 || !/^[a-z0-9][a-z0-9.-]{0,199}$/.test(id))) {
    throw new Error('--id names the single source of a one-source extension');
  }

  const ids = id ? [id] : sources.map((source) => localId(source, sources.length > 1));
  const known = new Set(sources.flatMap((source) => [source.sourceId, ...source.previousIds]));

  if (accept.some((id) => sources.some((source) => source.sourceId === id))) throw new Error('An accepted ID repeats the primary ID');

  for (const id of accept) {
    if (!known.has(id)) console.warn(`Accepted ID ${id} is not an earlier version of ${path}; keep its evidence in PORT_NOTES.md`);
  }

  const uses = extension.themePath ? await platformFor(root, extension.themePath) : undefined;

  if (extension.themePath && !uses) {
    throw new Error(`${path} uses ${extension.themePath}: scaffold its platform first with --platform <family>/${extension.theme}`);
  }

  const workspace = `extensions/${path.slice('src/'.length)}`;
  const directory = resolve(root, workspace);

  if (await exists(directory)) throw new Error(`${workspace} already exists`);
  const files = sourceFiles({ extension, sources, revision, sdkVersion, accepted: accept, ids, platform: uses });

  await writeAll(directory, files);
  await writeUpstreamRecord(workspace, recordEntry(index, path), root);

  return { workspace, ids, platform: uses?.workspace, files: [...Object.keys(files), 'upstream.json'] };
}

async function main() {
  const args = parseArguments(process.argv.slice(2), {
    values: ['upstream', 'revision', 'path', 'platform', 'id', 'accept'],
    flags: ['next-major'],
  });

  if (!args.upstream && !args['next-major']) {
    throw new Error(
      'Usage: scaffold-port --upstream <keiyoushi checkout> (--path src/<lang>/<dir> [--id <lang>.<name>] [--accept <id,…>] | --platform <family>/<name> [--next-major])',
    );
  }

  const revision = args.revision ?? pinnedRevision();

  if (!args['next-major']) assertCheckout(args.upstream, revision);
  const result = await scaffold({
    checkout: args.upstream,
    revision,
    path: args.path,
    platform: args.platform,
    nextMajor: args['next-major'],
    id: args.id,
    accept: args.accept?.split(',') ?? [],
    sdkVersion,
  });

  console.log(
    `Created ${result.workspace}${result.ids ? ` (${result.ids.join(', ')})` : ''}. Next: npm install --ignore-scripts, port the code, remove PORT_PENDING.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
