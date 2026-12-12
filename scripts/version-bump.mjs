import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseSourceRepositoryIndex } from '@manga-happiness/extractor-sdk';
import { classify } from './affected.mjs';
import { sourceWorkspaces } from './sources.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

/** The published catalog that `npm run version:bump` compares with by default. */
export const CATALOG_INDEX = 'https://raw.githubusercontent.com/manga-happiness/extensions/master/index.json';

/**
 * The packages to bump: those whose version is already published with other bytes. A version not published yet
 * and a package with the published bytes keep their version. `inventory` is the output of package-sources.mjs.
 */
export function packagesToBump(inventory, index) {
  const published = new Map(index.sources.map((offer) => [`${offer.manifest.id}@${offer.manifest.version}`, offer.package.sha256]));

  return inventory.filter((entry) =>
    entry.manifests.some((manifest) => {
      const sha256 = published.get(`${manifest.id}@${manifest.version}`);

      return sha256 !== undefined && sha256 !== entry.package.sha256;
    }),
  );
}

/** `x.y.z` → `x.y.(z+1)`. */
export function nextPatch(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);

  assert.ok(match, `${version} is not a plain x.y.z version`);

  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

/** Replaces the one `version: '<current>'` of a `src/manifest.ts`. */
export function bumpManifestText(text, current) {
  const pattern = new RegExp(`(\\bversion: ')${current.replaceAll('.', '\\.')}(')`, 'g');
  const matches = text.match(pattern) ?? [];

  assert.equal(matches.length, 1, `expected one version: '${current}' in the manifest`);

  return text.replace(pattern, `$1${nextPatch(current)}$2`);
}

/** Source workspaces changed against `base`, the working tree and untracked files included. */
export function changedSources(git, base) {
  const changed = [
    ...git(['diff', '--name-only', '--no-renames', base]).split('\n'),
    ...git(['ls-files', '--others', '--exclude-standard']).split('\n'),
  ].filter(Boolean);
  const result = classify(changed);

  return result.all ? [...sourceWorkspaces] : [...result.sources].sort();
}

async function readIndex(location) {
  const text = /^https?:\/\//.test(location) ? await (await fetch(location)).text() : await readFile(location, 'utf8');

  return parseSourceRepositoryIndex(JSON.parse(text));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      catalog: { type: 'string', default: process.env.SOURCE_CATALOG_INDEX ?? CATALOG_INDEX },
      base: { type: 'string', default: 'master' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const base = git(['merge-base', values.base, 'HEAD']).trim();
  const sources = changedSources(git, base);

  if (sources.length === 0) {
    console.log(`No source changed since ${values.base}.`);
  } else {
    const out = resolve(root, '.build/version-bump');

    await rm(out, { recursive: true, force: true });
    const listed = resolve(root, '.build/version-bump-sources.json');

    await writeFile(listed, JSON.stringify(sources));
    const packaged = spawnSync(process.execPath, ['scripts/package-sources.mjs', '--sources-file', listed, '--out', out], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'inherit'],
    });

    await rm(listed, { force: true });
    assert.equal(packaged.status, 0, 'packaging the changed sources failed');
    const inventory = JSON.parse(await readFile(resolve(out, 'package-inventory.json'), 'utf8'));
    const bumps = packagesToBump(inventory, await readIndex(values.catalog));

    for (const entry of bumps) {
      const manifest = resolve(root, entry.directory, 'src/manifest.ts');
      const current = entry.manifests[0].version;

      if (!values['dry-run']) await writeFile(manifest, bumpManifestText(await readFile(manifest, 'utf8'), current));
      console.log(`${entry.id}: ${current} -> ${nextPatch(current)} (${entry.directory}/src/manifest.ts)`);
    }

    await rm(out, { recursive: true, force: true });
    console.log(
      bumps.length
        ? `${values['dry-run'] ? 'Would bump' : 'Bumped'} ${bumps.length} of ${inventory.length} changed packages.`
        : `None of the ${inventory.length} changed packages differs from a published version.`,
    );
  }
}
