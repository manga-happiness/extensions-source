import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import project from '../package.json' with { type: 'json' };

export const sdkPackage = '@manga-happiness/extractor-sdk';
/** Exact SDK version every source and platform pins. */
export const sdkVersion = project.dependencies[sdkPackage];
export const minimumSdk = sdkVersion.split(/[+-]/, 1)[0];
const testHelpers = ['vitest', '@manga-happiness/source-runtime', '@manga-happiness/extractor-testkit'];

async function checkImports(directory, helpers, workspace = directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['node_modules', 'dist'].includes(entry.name)) continue;
    const path = resolve(directory, entry.name);

    if (entry.isDirectory()) await checkImports(path, helpers, workspace);
    else if (entry.name.endsWith('.ts')) {
      const source = ts.createSourceFile(path, await readFile(path, 'utf8'), ts.ScriptTarget.Latest, true);
      const isTest = /\.test\.ts$/.test(path);
      const visit = (node) => {
        let specifier;

        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
        if (
          ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === 'require')
        ) {
          specifier = node.arguments[0];
        }

        if (specifier && ts.isStringLiteralLike(specifier)) {
          const value = specifier.text;

          if (value.startsWith('.')) {
            const rel = relative(workspace, resolve(dirname(path), value));

            assert.ok(!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep), 'Source import escapes its workspace: ' + value);
          }

          assert.ok(
            value.startsWith('.') || helpers.has(value) || (isTest && testHelpers.includes(value)),
            'Forbidden source import in ' + path + ': ' + value,
          );
        }

        ts.forEachChild(node, visit);
      };

      visit(source);
    }
  }
}

/** Package name of the platform workspace `platforms/<family>/<name>/v<major>`. */
export const platformPackage = (family, name, major) => `@manga-happiness-sources/platform-${family}-${name}-v${major}`;

/**
 * Sources import only the SDK and the platforms their package.json declares; platforms import only the SDK. A
 * platform lives at `platforms/<family>/<name>/v<major>`, its package name repeats that path and its version keeps
 * the folder's major, so several majors coexist. Every dependency pins an exact version, and nothing imports another
 * source.
 */
export async function checkWorkspaces({ root, sourceWorkspaces, platformWorkspaces, sdk = sdkVersion }) {
  const platforms = new Map();

  for (const workspace of platformWorkspaces) {
    const match = /^platforms\/([a-z0-9]+)\/([a-z0-9]+)\/v([1-9][0-9]*)$/.exec(workspace);

    assert.ok(match, `${workspace}: platforms live at platforms/<family>/<name>/v<major>`);
    const [, family, name, major] = match;
    const pkg = JSON.parse(await readFile(resolve(root, workspace, 'package.json'), 'utf8'));

    assert.equal(pkg.name, platformPackage(family, name, major), `${workspace}: platform package name`);
    assert.equal(pkg.version?.split('.')[0], major, `${workspace}: the package version keeps the folder's major`);
    platforms.set(pkg.name, pkg.version);
  }

  const checkWorkspace = async (workspace, allowPlatforms) => {
    const directory = resolve(root, workspace);
    const pkg = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
    const helpers = new Set([sdkPackage]);

    for (const [dependency, version] of Object.entries(pkg.dependencies ?? {})) {
      if (dependency === sdkPackage) assert.equal(version, sdk, 'Pin the published SDK exactly');
      else {
        assert.ok(allowPlatforms && platforms.has(dependency), `${workspace}: forbidden dependency ${dependency}`);
        assert.equal(version, platforms.get(dependency), `${workspace}: pin ${dependency} exactly`);
        helpers.add(dependency);
      }
    }

    await checkImports(directory, helpers);
  };

  for (const workspace of sourceWorkspaces) await checkWorkspace(workspace, true);

  for (const workspace of platformWorkspaces) await checkWorkspace(workspace, false);
}
