import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';

/**
 * Reads an archive written by `sourceArchive` in process, without a system `tar`: regular files only, by name.
 * Names are checked to be relative and free of `..` segments.
 */
export function readSourceArchive(bytes) {
  const tar = gunzipSync(bytes);
  const files = new Map();

  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);

    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => header.toString('latin1', start, start + length).replace(/\0.*$/s, '');
    const name = field(0, 100);
    const size = Number.parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1);

    assert.ok(type === '0' || type === '', `${name}: only regular files are expected in a source archive`);
    assert.ok(name && !name.startsWith('/') && !name.split('/').includes('..'), `Unsafe archive path ${name}`);
    assert.ok(!files.has(name), `Duplicate archive path ${name}`);
    files.set(name, Buffer.from(tar.subarray(offset + 512, offset + 512 + size)));
    offset += 512 + Math.ceil(size / 512) * 512;
  }

  return files;
}

/** Minimal deterministic USTAR writer: regular files only, no executable scripts. */
export function sourceArchive(files) {
  const blocks = [];

  for (const [name, data] of files) {
    assert.ok(Buffer.byteLength(name) <= 100);
    const header = Buffer.alloc(512);

    header.write(name, 0, 100);

    for (const [offset, length, value] of [
      [100, 8, 0o644],
      [108, 8, 0],
      [116, 8, 0],
      [124, 12, data.length],
      [136, 12, 0],
    ]) {
      header.write(value.toString(8).padStart(length - 1, '0') + '\0', offset, length);
    }

    header.fill(32, 148, 156);
    header.write('0', 156);
    header.write('ustar\0', 257);
    header.write('00', 263);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);

    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }

  blocks.push(Buffer.alloc(1024));

  const archive = gzipSync(Buffer.concat(blocks), { level: 9 });

  // zlib stamps the host OS into the gzip header (RFC 1952 OS byte): 0x03 on Unix, 0x0a on Windows.
  // Pin it to 0xff ("unknown") so the same files produce the same immutable bytes on every platform.
  archive[9] = 0xff;

  return archive;
}
