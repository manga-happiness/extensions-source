import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { parseSourceManifest } from '@manga-happiness/extractor-sdk';
import ts from 'typescript';
import { checkWorkspaces, sdkVersion } from '../architecture-rules.mjs';
import { discoverWorkspaces } from '../sources.mjs';
import { pendingPortFiles, stableIdErrors, upstreamIdentityErrors } from '../provenance-rules.mjs';
import { buildBackupReport, renderBackupReport } from './backup-report.mjs';
import { parseExtensionKts } from './gradle-dsl.mjs';
import { classifySources, historyHints, renderPlan } from './import-plan.mjs';
import { isMihonSourceId, mihonSourceId } from './mihon-id.mjs';
import { scaffold } from './scaffold-port.mjs';
import { BackupFormatError, decodeBackup, encodeMessage } from './tachibk.mjs';
import { buildUpstreamIndex, findInHistory, recordEntry } from './upstream-index.mjs';

const temporary = [];
const scratch = async (prefix) => {
  const directory = await mkdtemp(join(tmpdir(), prefix));

  temporary.push(directory);

  return directory;
};

after(async () => {
  for (const directory of temporary) await rm(directory, { recursive: true, force: true });
});

const put = async (root, files) => {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
};

describe('mihon-id', () => {
  it('reproduces source IDs found in real backups', () => {
    assert.equal(mihonSourceId('MangaFlix', 'pt-BR', 1), '6813136769153267900');
    assert.equal(mihonSourceId('Manga Online', 'pt-BR', 1), '3930085636692943299');
    assert.equal(mihonSourceId('Mugiwaras Oficial', 'pt-BR', 1), '2079534153507614534');
    assert.equal(mihonSourceId('MANGA Plus by SHUEISHA', 'pt-BR'), '3444662672352788181');
  });

  it('validates signed 64-bit decimal text', () => {
    assert.ok(isMihonSourceId('784276282691018699'));
    assert.ok(isMihonSourceId('-1'));
    assert.ok(!isMihonSourceId('0123'));
    assert.ok(!isMihonSourceId('9223372036854775808'));
    assert.ok(!isMihonSourceId('tao-sect'));
  });
});

const chapter = (url, read) => [
  [1, url],
  [2, 'Capítulo'],
  [4, read],
];
const work = (sourceId, url, title, { favorite = true, thumbnail = '', chapters = [], merged = [], lastRead } = {}) => [
  [1, BigInt(sourceId)],
  [2, url],
  [3, title],
  [9, thumbnail],
  ...chapters.map((entry) => [16, entry]),
  ...(favorite ? [] : [[100, false]]),
  ...(lastRead
    ? [
        [
          104,
          [
            [1, chapters[0]?.[0]?.[1] ?? url],
            [2, BigInt(lastRead)],
          ],
        ],
      ]
    : []),
  ...merged.map((entry) => [600, entry]),
  [999, 'variant field'],
];
const syntheticBackup = () =>
  encodeMessage([
    [
      1,
      work('6813136769153267900', '/br/manga/a1', 'Obra A', {
        chapters: [chapter('/br/manga/c1', true), chapter('/br/manga/c2', false)],
        lastRead: 1764633600000,
      }),
    ],
    [1, work('6813136769153267900', '/br/manga/a2', 'Obra B', { favorite: false })],
    [
      1,
      work('8168108118738519332', '/comics/x/', 'Obra C', {
        thumbnail: 'https://seitacelestial.com/cover.jpg',
        chapters: [chapter('https://seitacelestial.com/x/1/', true)],
      }),
    ],
    [
      1,
      work('6969', '#/titles/100149', 'One Piece', {
        favorite: false,
        merged: [
          [
            [6, '#/titles/100149'],
            [7, '#/titles/100149'],
            [8, 3444662672352788181n],
          ],
          [
            [6, '#/titles/100149'],
            [7, '#/titles/100149'],
            [8, 6969n],
          ],
        ],
      }),
    ],
    [
      101,
      [
        [1, 'MangaFlix'],
        [2, 6813136769153267900n],
      ],
    ],
    [
      101,
      [
        [1, ''],
        [2, 8168108118738519332n],
      ],
    ],
    [
      106,
      [
        [1, 'https://example.org/index.pb'],
        [2, 'Example'],
      ],
    ],
  ]);

describe('backup-report', () => {
  it('reads gzip and raw backups, skipping unknown fields', () => {
    const raw = syntheticBackup();

    assert.deepEqual(decodeBackup(gzipSync(raw)), decodeBackup(raw));
    assert.equal(decodeBackup(raw).works.length, 4);
  });

  it('summarizes library, history, domains and merged works per source', () => {
    const report = buildBackupReport(decodeBackup(gzipSync(syntheticBackup())));
    const flix = report.sources.find((source) => source.sourceId === '6813136769153267900');
    const unnamed = report.sources.find((source) => source.sourceId === '8168108118738519332');
    const merged = report.sources.find((source) => source.sourceId === '6969');

    assert.deepEqual([flix.libraryWorks, flix.historyWorks, flix.readChapters, flix.lastRead], [1, 1, 1, '2025-12-02T00:00:00.000Z']);
    assert.equal(unnamed.name, '');
    assert.deepEqual(unnamed.domains, ['seitacelestial.com']);
    assert.match(merged.internal, /MergedSource/);
    assert.deepEqual(merged.merged[0].references, [{ sourceId: '3444662672352788181', url: '#/titles/100149' }]);
    assert.match(renderBackupReport(report), /## Merged works/);
  });

  it('refuses files that are not backups', () => {
    assert.throws(() => decodeBackup(Buffer.from('{"version":1}')), BackupFormatError);
    assert.throws(() => decodeBackup(Buffer.from([0x1f, 0x8b, 0, 0])), BackupFormatError);
    assert.throws(() => decodeBackup(Buffer.alloc(0)), BackupFormatError);
  });
});

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd })
    .toString()
    .trim();
const kts = (body) => `plugins {\n    alias(kei.plugins.extension)\n}\n\nkeiyoushi {\n${body}\n}\n`;

describe('upstream index and history', () => {
  let upstream;
  let revision;

  before(async () => {
    upstream = await scratch('mh-upstream-');
    git(upstream, 'init', '-q');
    await put(upstream, {
      'src/pt/gone/build.gradle': "ext {\n    extName = 'Gone Scans'\n    themePkg = 'madara'\n    baseUrl = 'https://gone.example'\n}\n",
      'src/pt/gone/src/Gone.kt': 'class Gone : Madara("Gone Scans", "https://gone.example", "pt-BR")\n',
      'src/pt/taosect/build.gradle': "ext {\n    extName = 'TaoSect'\n}\n",
    });
    git(upstream, 'add', '.');
    git(upstream, 'commit', '-qm', 'old');
    await rm(join(upstream, 'src/pt/gone'), { recursive: true });
    await rm(join(upstream, 'src/pt/taosect/build.gradle'));
    await put(upstream, {
      'src/pt/taosect/build.gradle.kts': kts(
        '    name = "Tao Sect"\n    versionCode = 1\n\n    source {\n        lang = "pt-BR"\n        baseUrl = "https://taosect.com"\n    }',
      ),
      'src/pt/remangas/build.gradle.kts': kts(
        '    name = "NoxManga"\n    versionCode = 56\n\n    source {\n        lang = "pt-BR"\n        baseUrl = "https://noxmangas.org"\n        id = 7462657023971681136\n    }',
      ),
      'src/pt/mugiwarasoficial/build.gradle.kts': kts(
        '    name = "Mugiwaras Oficial"\n    theme = "aurora"\n\n    source {\n        lang = "pt-BR"\n        baseUrl = "https://mugiwarasoficial.org"\n        versionId = 2\n    }',
      ),
      'src/all/mangafire/build.gradle.kts': kts(
        '    name = "MangaFire"\n\n    listOf("en", "pt-BR").forEach {\n        source {\n            lang = it\n            baseUrl = "https://mangafire.to"\n        }\n    }',
      ),
      'src/pt/açaí/build.gradle.kts': kts(
        '    name = "Açaí Scan"\n\n    source {\n        lang = "pt-BR"\n        baseUrl {\n            mirrors("https://acai.example")\n        }\n    }',
      ),
      'src/pt/montetai/build.gradle.kts': kts(
        '    name = "Monte Tai"\n    theme = "madara"\n\n    source {\n        lang = "pt-BR"\n        baseUrl = "https://montetai.example"\n    }',
      ),
      'src/pt/montetai/src/MonteTai.kt': 'class MonteTai : Madara()\n',
      'lib-multisrc/madara/src/Madara.kt': 'abstract class Madara\n// theme\n',
    });
    git(upstream, 'add', '-A');
    git(upstream, 'commit', '-qm', 'new');
    revision = git(upstream, 'rev-parse', 'HEAD');
  });

  it('indexes explicit ids, versionIds, inherited names, language loops and non-ASCII paths', () => {
    const index = buildUpstreamIndex(upstream, revision);
    const byPath = (path) => index.sources.filter((source) => source.path === path);

    assert.equal(byPath('src/pt/remangas')[0].sourceId, '7462657023971681136');
    assert.equal(byPath('src/pt/mugiwarasoficial')[0].sourceId, mihonSourceId('Mugiwaras Oficial', 'pt-BR', 2));
    assert.deepEqual(byPath('src/pt/mugiwarasoficial')[0].previousIds, ['2079534153507614534']);
    assert.deepEqual(
      byPath('src/all/mangafire').map((source) => [source.name, source.lang]),
      [
        ['MangaFire', 'en'],
        ['MangaFire', 'pt-BR'],
      ],
    );
    assert.equal(byPath('src/pt/açaí')[0].sourceId, mihonSourceId('Açaí Scan', 'pt-BR'));
    assert.deepEqual(index.extensions.find((extension) => extension.path === 'src/pt/açaí').uninterpreted, ['baseUrl mirrors']);
    assert.equal(index.extensions.find((extension) => extension.path === 'src/pt/montetai').themePath, 'lib-multisrc/madara');
    assert.deepEqual(recordEntry(index, 'src/pt/remangas').sources[0].explicitId, '7462657023971681136');
  });

  it('finds removed sources and earlier names in history', () => {
    const gone = mihonSourceId('Gone Scans', 'pt-BR');
    const old = mihonSourceId('TaoSect', 'pt-BR');
    const found = findInHistory(upstream, revision, [gone, old, '42'], ['src/pt/taosect']);

    assert.equal(found.get(gone).kind, 'removed');
    assert.equal(found.get(gone).path, 'src/pt/gone');
    assert.equal(found.get(old).kind, 'renamed');
    assert.ok(!found.has('42'));
  });

  it('classifies every backup source', () => {
    const index = buildUpstreamIndex(upstream, revision);
    const gone = mihonSourceId('Gone Scans', 'pt-BR');
    const source = (sourceId, name = '', extra = {}) => ({
      sourceId,
      name,
      libraryWorks: 1,
      historyWorks: 0,
      domains: [],
      merged: [],
      ...extra,
    });
    const report = {
      sources: [
        source('6813136769153267900', 'MangaFlix'),
        source('7462657023971681136', 'NoxManga'),
        source('2079534153507614534', 'Mugiwaras Oficial'),
        source(gone, 'Gone Scans'),
        source('6969', '', { internal: 'MergedSource' }),
        source('42', 'Nowhere'),
      ],
    };
    const manifests = [{ id: 'pt.mangaflix', upstream: { path: 'src/pt/mangaflix', sourceId: '6813136769153267900' } }];
    const history = findInHistory(upstream, revision, [gone], []);
    const plan = classifySources(report, index, manifests, history);

    assert.deepEqual(
      plan.map((entry) => entry.class),
      ['ported', 'convert', 'old-id', 'removed', 'app-internal', 'unknown'],
    );
    assert.equal(plan[2].upstream.path, 'src/pt/mugiwarasoficial');
    assert.deepEqual(historyHints(source('1', 'Tao-Sect'), index), ['src/pt/taosect']);
    assert.match(renderPlan(plan, revision), /## convert \(1\)/);
  });

  it('scaffolds a platform and a source on it without touching shared files, and never overwrites them', async () => {
    const root = await scratch('mh-root-');
    const options = { checkout: upstream, revision, root, sdkVersion: '1.0.0', accept: [] };

    await assert.rejects(scaffold({ ...options, path: 'src/pt/montetai' }), /scaffold its platform first/);
    const platform = await scaffold({ ...options, platform: 'wordpress/madara' });
    const result = await scaffold({ ...options, path: 'src/pt/montetai' });
    const workspace = join(root, result.workspace);
    const notices = await readFile(join(workspace, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    const compiled = ts.transpileModule(await readFile(join(workspace, 'src/manifest.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;

    await writeFile(join(workspace, 'manifest.mjs'), compiled);
    const { manifest } = await import(pathToFileURL(join(workspace, 'manifest.mjs')).href);
    const record = JSON.parse(await readFile(join(workspace, 'upstream.json'), 'utf8'));

    assert.equal(platform.workspace, 'platforms/wordpress/madara/v1');
    assert.deepEqual(JSON.parse(await readFile(join(root, platform.workspace, 'upstream.json'), 'utf8')), {
      revision,
      path: 'lib-multisrc/madara',
    });
    assert.deepEqual(result.ids, ['pt.montetai']);
    assert.equal(parseSourceManifest(manifest).upstream.sourceId, mihonSourceId('Monte Tai', 'pt-BR'));
    assert.deepEqual(
      [record.path, record.multisrc, record.sources[0].sourceId],
      ['src/pt/montetai', 'lib-multisrc/madara', manifest.upstream.sourceId],
    );
    assert.ok(notices.includes('`src/pt/montetai/`') && notices.includes('`lib-multisrc/madara/`') && notices.includes(revision));
    assert.match(await readFile(join(workspace, 'src/source.ts'), 'utf8'), /PORT_PENDING/);
    assert.deepEqual(JSON.parse(await readFile(join(workspace, 'package.json'), 'utf8')).dependencies, {
      '@manga-happiness/extractor-sdk': '1.0.0',
      '@manga-happiness-sources/platform-wordpress-madara-v1': '1.0.0',
    });
    await assert.rejects(scaffold({ ...options, path: 'src/pt/montetai' }), /already exists/);
    await assert.rejects(scaffold({ ...options, platform: 'wordpress/madara' }), /--next-major/);
  });

  it('copies the newest platform major into the next one, and new sources pin the newest', async () => {
    const root = await scratch('mh-major-');
    const options = { checkout: upstream, revision, root, sdkVersion: '1.0.0', accept: [] };

    await scaffold({ ...options, platform: 'wordpress/madara' });
    await put(root, {
      'platforms/wordpress/madara/v1/dist/index.js': 'built',
      'platforms/wordpress/madara/v1/src/extra.ts': 'export {};\n',
    });
    const next = await scaffold({ ...options, platform: 'wordpress/madara', nextMajor: true });
    const pkg = JSON.parse(await readFile(join(root, next.workspace, 'package.json'), 'utf8'));
    const source = await scaffold({ ...options, path: 'src/pt/montetai' });

    assert.equal(next.workspace, 'platforms/wordpress/madara/v2');
    assert.deepEqual([pkg.name, pkg.version], ['@manga-happiness-sources/platform-wordpress-madara-v2', '2.0.0']);
    assert.match(await readFile(join(root, next.workspace, 'src/extra.ts'), 'utf8'), /export/);
    await assert.rejects(readFile(join(root, next.workspace, 'dist/index.js')), /ENOENT/);
    assert.equal(source.platform, 'platforms/wordpress/madara/v2');
  });
});

describe('provenance rules', () => {
  const revision = 'ef952a64df831c33c29c276d9c283b4cd7633ce1';
  const record = {
    revision,
    path: 'src/pt/montetai',
    extensionName: 'Monte Tai',
    multisrc: 'lib-multisrc/madara',
    sources: [
      {
        name: 'Monte Tai',
        lang: 'pt-BR',
        versionId: 2,
        sourceId: mihonSourceId('Monte Tai', 'pt-BR', 2),
        previousIds: [mihonSourceId('Monte Tai', 'pt-BR', 1)],
      },
    ],
  };
  const madara = [{ name: '@manga-happiness-sources/platform-wordpress-madara-v1', path: 'lib-multisrc/madara' }];
  const manifest = (sourceId, accepted) => ({
    id: 'pt.montetai',
    upstream: { revision, path: 'src/pt/montetai', sourceId },
    ...(accepted ? { acceptedUpstreamSourceIds: accepted } : {}),
  });
  const texts = { notices: '`src/pt/montetai/`, `lib-multisrc/madara/`', portNotes: '`src/pt/montetai` and `lib-multisrc/madara`' };

  it('accepts the recorded ID and earlier versions', () => {
    assert.deepEqual(
      upstreamIdentityErrors(
        manifest(mihonSourceId('Monte Tai', 'pt-BR', 2), [mihonSourceId('Monte Tai', 'pt-BR', 1)]),
        record,
        texts,
        madara,
      ),
      [],
    );
  });

  it('refuses a source that does not use the platform its upstream needs', () => {
    assert.match(
      upstreamIdentityErrors(manifest(mihonSourceId('Monte Tai', 'pt-BR', 2)), record, texts, []).join('\n'),
      /depends on no platform/,
    );
    assert.match(
      upstreamIdentityErrors(manifest(mihonSourceId('Monte Tai', 'pt-BR', 2)), undefined, texts, madara).join('\n'),
      /no upstream\.json/,
    );
  });

  it('keeps published IDs unless retired with a reason, and IDs unique', () => {
    assert.deepEqual(stableIdErrors(['pt.a', 'pt.b'], ['pt.a', 'pt.b', 'pt.c'], {}), []);
    assert.match(stableIdErrors(['pt.a', 'pt.b'], ['pt.a'], {}).join('\n'), /pt\.b: a published source ID disappeared/);
    assert.deepEqual(stableIdErrors(['pt.a', 'pt.b'], ['pt.a'], { 'pt.b': 'site shut down' }), []);
    assert.match(stableIdErrors([], ['pt.b'], { 'pt.b': 'site shut down' }).join('\n'), /retired source ID is in use again/);
    assert.match(stableIdErrors([], ['pt.a', 'pt.a'], {}).join('\n'), /duplicate/);
    assert.match(stableIdErrors(['pt.b'], [], { 'pt.b': ' ' }).join('\n'), /needs a reason/);
  });

  it('refuses an altered ID, an unexplained accepted ID and notices without the platform path', () => {
    assert.match(upstreamIdentityErrors(manifest('123'), record, texts, madara).join('\n'), /is not a source of/);
    assert.match(
      upstreamIdentityErrors(manifest(mihonSourceId('Monte Tai', 'pt-BR', 2), ['42']), record, texts, madara).join('\n'),
      /PORT_NOTES\.md must explain/,
    );
    assert.match(
      upstreamIdentityErrors(
        manifest(mihonSourceId('Monte Tai', 'pt-BR', 2)),
        record,
        { ...texts, notices: '`src/pt/montetai/`' },
        madara,
      ).join('\n'),
      /must cite lib-multisrc\/madara\//,
    );
  });

  it('requires README evidence for IDs accepted by an original source', () => {
    const original = { id: 'pt.taosect', acceptedUpstreamSourceIds: ['784276282691018699'] };

    assert.equal(upstreamIdentityErrors(original, record, { readme: '' }).length, 1);
    assert.deepEqual(upstreamIdentityErrors(original, record, { readme: 'accepts 784276282691018699' }), []);
  });

  it('finds scaffold markers left in a workspace', async () => {
    const root = await scratch('mh-pending-');

    await put(root, { 'src/index.ts': 'export const PORT_PENDING = true;\n', 'src/done.ts': 'export {};\n' });
    assert.equal((await pendingPortFiles(root)).length, 1);
  });
});

describe('architecture rules', () => {
  const sdk = '@manga-happiness/extractor-sdk';
  const madara = '@manga-happiness-sources/platform-wordpress-madara-v1';
  const workspace = (name, dependencies, code, pkg = {}) => ({
    [`${name}/package.json`]: JSON.stringify({
      name: name.startsWith('platforms/') ? `@manga-happiness-sources/platform-${name.split('/').slice(1).join('-')}` : `@x/${name}`,
      version: name.startsWith('platforms/') ? `${name.split('/v').at(-1)}.0.0` : '0.1.0',
      dependencies,
      ...pkg,
    }),
    [`${name}/src/index.ts`]: code,
  });

  it('accepts sources pinned to different majors of one platform', async () => {
    const root = await scratch('mh-arch-');

    await put(root, {
      ...workspace('platforms/wordpress/madara/v1', { [sdk]: sdkVersion }, `import '${sdk}';\n`),
      ...workspace('platforms/wordpress/madara/v2', { [sdk]: sdkVersion }, `import '${sdk}';\n`),
      ...workspace('extensions/pt/a', { [sdk]: sdkVersion, [madara]: '1.0.0' }, `import '${madara}';\n`),
      ...workspace(
        'extensions/pt/b',
        { [sdk]: sdkVersion, '@manga-happiness-sources/platform-wordpress-madara-v2': '2.0.0' },
        "import '@manga-happiness-sources/platform-wordpress-madara-v2';\n",
      ),
    });
    await checkWorkspaces({
      root,
      sourceWorkspaces: ['extensions/pt/a', 'extensions/pt/b'],
      platformWorkspaces: ['platforms/wordpress/madara/v1', 'platforms/wordpress/madara/v2'],
    });
  });

  it('refuses a platform whose package or version does not match its folder, and loose pins', async () => {
    const root = await scratch('mh-arch-');

    await put(root, {
      ...workspace('platforms/wordpress/madara/v2', { [sdk]: sdkVersion }, 'export {};\n', { version: '1.4.0' }),
      ...workspace('platforms/standalone/iken/v1', { [sdk]: sdkVersion }, 'export {};\n'),
      ...workspace(
        'extensions/pt/a',
        { [sdk]: sdkVersion, '@manga-happiness-sources/platform-standalone-iken-v1': '^1.0.0' },
        'export {};\n',
      ),
    });
    await assert.rejects(
      checkWorkspaces({ root, sourceWorkspaces: [], platformWorkspaces: ['platforms/wordpress/madara/v2'] }),
      /keeps the folder's major/,
    );
    await assert.rejects(checkWorkspaces({ root, sourceWorkspaces: [], platformWorkspaces: ['themes/madara'] }), /platforms\/<family>/);
    await assert.rejects(
      checkWorkspaces({ root, sourceWorkspaces: ['extensions/pt/a'], platformWorkspaces: ['platforms/standalone/iken/v1'] }),
      /pin .* exactly/,
    );
  });

  it('refuses a source that imports another source', async () => {
    const root = await scratch('mh-arch-');

    await put(root, {
      ...workspace('extensions/pt/a', { [sdk]: sdkVersion }, "import '../../b/src/index.js';\n"),
      ...workspace('extensions/pt/b', { [sdk]: sdkVersion }, 'export {};\n'),
    });
    await assert.rejects(
      checkWorkspaces({ root, sourceWorkspaces: ['extensions/pt/a', 'extensions/pt/b'], platformWorkspaces: [] }),
      /escapes its workspace/,
    );
  });

  it('refuses a platform that depends on another platform', async () => {
    const root = await scratch('mh-arch-');

    await put(root, {
      ...workspace(
        'platforms/wordpress/madara/v1',
        { [sdk]: sdkVersion, '@manga-happiness-sources/platform-standalone-iken-v1': '1.0.0' },
        "import '@manga-happiness-sources/platform-standalone-iken-v1';\n",
      ),
      ...workspace('platforms/standalone/iken/v1', { [sdk]: sdkVersion }, 'export {};\n'),
    });
    await assert.rejects(
      checkWorkspaces({
        root,
        sourceWorkspaces: [],
        platformWorkspaces: ['platforms/standalone/iken/v1', 'platforms/wordpress/madara/v1'],
      }),
      /forbidden dependency/,
    );
  });

  it('discovers workspaces by convention', async () => {
    const root = await scratch('mh-discover-');

    await put(root, {
      'extensions/pt/b/package.json': '{}',
      'extensions/pt/a/package.json': '{}',
      'extensions/pt/notes.md': '',
      'extensions/pt/c/fixtures/x.json': '{}',
      'platforms/wordpress/madara/v1/package.json': '{}',
    });
    assert.deepEqual(discoverWorkspaces('extensions', 2, root), ['extensions/pt/a', 'extensions/pt/b']);
    assert.deepEqual(discoverWorkspaces('platforms', 3, root), ['platforms/wordpress/madara/v1']);
  });

  it('parses the declarative DSL of a single source', () => {
    assert.deepEqual(parseExtensionKts(kts('    name = "X"\n\n    source {\n        lang = "en"\n    }')).sources, [
      { name: 'X', lang: 'en', baseUrl: undefined, id: undefined, versionId: 1 },
    ]);
  });
});
