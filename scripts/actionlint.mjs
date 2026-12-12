import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, inflateRawSync } from 'node:zlib';

/**
 * Lints the GitHub workflows with a pinned actionlint release, downloaded once from its official releases into
 * `.build/tools/` and checked against the SHA-256 recorded here. Extra arguments go to actionlint.
 */
const VERSION = '1.7.12';
const RELEASES = {
  'linux-x64': ['linux_amd64.tar.gz', '8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8'],
  'linux-arm64': ['linux_arm64.tar.gz', '325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6'],
  'darwin-x64': ['darwin_amd64.tar.gz', '5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644'],
  'darwin-arm64': ['darwin_arm64.tar.gz', 'aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f'],
  'win32-x64': ['windows_amd64.zip', '6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9'],
};
const root = fileURLToPath(new URL('../', import.meta.url));
const executable = process.platform === 'win32' ? 'actionlint.exe' : 'actionlint';
const directory = resolve(root, '.build/tools', `actionlint-${VERSION}`);
const binary = resolve(directory, executable);

/** The bytes of `name` in a tar.gz archive (regular files only). */
function fromTarGz(archive, name) {
  const tar = gunzipSync(archive);

  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);

    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => header.toString('latin1', start, start + length).replace(/\0.*$/s, '');
    const size = Number.parseInt(field(124, 12).trim() || '0', 8);

    if (field(0, 100).replace(/^\.\//, '') === name && ['0', ''].includes(field(156, 1))) {
      return tar.subarray(offset + 512, offset + 512 + size);
    }

    offset += 512 + Math.ceil(size / 512) * 512;
  }

  throw new Error(`${name} is missing from the actionlint archive`);
}

/** The bytes of `name` in a zip archive, found through its central directory. */
function fromZip(archive, name) {
  let end = archive.length - 22;

  while (end >= 0 && archive.readUInt32LE(end) !== 0x06054b50) end--;

  assert.ok(end >= 0, 'Not a zip archive');
  let entry = archive.readUInt32LE(end + 16);

  for (let index = archive.readUInt16LE(end + 10); index > 0; index--) {
    assert.equal(archive.readUInt32LE(entry), 0x02014b50, 'Corrupt zip central directory');
    const method = archive.readUInt16LE(entry + 10);
    const compressed = archive.readUInt32LE(entry + 20);
    const nameLength = archive.readUInt16LE(entry + 28);
    const extraLength = archive.readUInt16LE(entry + 30);
    const commentLength = archive.readUInt16LE(entry + 32);
    const local = archive.readUInt32LE(entry + 42);

    if (archive.toString('utf8', entry + 46, entry + 46 + nameLength) === name) {
      const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
      const data = archive.subarray(start, start + compressed);

      assert.ok(method === 0 || method === 8, 'Unsupported zip compression');

      return method === 0 ? data : inflateRawSync(data);
    }

    entry += 46 + nameLength + extraLength + commentLength;
  }

  throw new Error(`${name} is missing from the actionlint archive`);
}

if (!existsSync(binary)) {
  const release = RELEASES[`${process.platform}-${process.arch}`];

  assert.ok(release, `No pinned actionlint release for ${process.platform}-${process.arch}`);
  const [suffix, sha256] = release;
  const url = `https://github.com/rhysd/actionlint/releases/download/v${VERSION}/actionlint_${VERSION}_${suffix}`;
  const response = await fetch(url);

  assert.ok(response.ok, `Downloading actionlint failed with HTTP ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());

  assert.equal(createHash('sha256').update(archive).digest('hex'), sha256, 'The actionlint archive does not match its pinned SHA-256');
  const bytes = suffix.endsWith('.zip') ? fromZip(archive, executable) : fromTarGz(archive, executable);

  await mkdir(directory, { recursive: true });
  const partial = `${binary}.${process.pid}.partial`;

  await writeFile(partial, bytes);
  await chmod(partial, 0o755);
  await rename(partial, binary);
}

const result = spawnSync(binary, process.argv.slice(2), { cwd: root, stdio: 'inherit' });

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
