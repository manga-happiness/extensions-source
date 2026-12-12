import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';

test('disposable smoke discards owned state after configuration failure before source HTTP', async () => {
  const root = resolve('.build');

  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(resolve(root, 'smoke-command-test-'));

  try {
    const config = resolve(directory, 'runtime.json');
    const output = resolve(directory, 'report');

    await writeFile(config, JSON.stringify({ version: 1, sourceId: 'test.mismatched', sessionDirectory: './persistent' }));
    await assert.rejects(
      promisify(execFile)(
        process.execPath,
        ['scripts/smoke-source.mjs', '--source', 'pt.toonlivre', '--runtime-config', config, '--output', output],
        { windowsHide: true, timeout: 15_000 },
      ),
      (error) => error.code === 2,
    );
    const report = JSON.parse(await readFile(resolve(output, 'report.json'), 'utf8'));

    assert.equal(report.result, 'blocked');
    assert.equal(report.sessionMode, 'ephemeral');
    assert.deepEqual(report.sessionCleanup, { completed: true, discardedState: true });
    assert.equal(report.stages[0].errorCode, 'IDENTITY_CONFLICT');
    await assert.rejects(access(resolve(directory, 'persistent')), { code: 'ENOENT' });
  } finally {
    const owned = relative(root, directory);

    assert.ok(owned.startsWith('smoke-command-test-') && !owned.includes(sep));
    await rm(directory, { recursive: true, force: true });
  }
});
