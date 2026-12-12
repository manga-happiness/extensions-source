import { gunzipSync } from 'node:zlib';
import { signedId } from './mihon-id.mjs';

/**
 * Minimal reader of the Mihon backup protobuf (Mihon, Komikku, TachiyomiSY, J2K). It reads only the fields
 * the conversion tooling needs and skips every other field, so variant fields never break it.
 */

const MAX_BYTES = 512 * 1024 * 1024;

export class BackupFormatError extends Error {}

function readVarint(bytes, state) {
  let result = 0n;
  let shift = 0n;

  for (;;) {
    if (state.offset >= bytes.length) throw new BackupFormatError('Truncated varint');
    const byte = bytes[state.offset++];

    result |= BigInt(byte & 0x7f) << shift;

    if (byte < 0x80) return result;
    shift += 7n;

    if (shift > 63n) throw new BackupFormatError('Varint too long');
  }
}

/** Decodes one message into `[field, wireType, value]` entries; length-delimited values stay as bytes. */
export function readFields(bytes) {
  const state = { offset: 0 };
  const fields = [];

  while (state.offset < bytes.length) {
    const key = readVarint(bytes, state);
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);
    let value;

    if (field === 0) throw new BackupFormatError('Invalid field number');

    if (wire === 0) value = readVarint(bytes, state);
    else if (wire === 1 || wire === 5) {
      const size = wire === 1 ? 8 : 4;

      if (state.offset + size > bytes.length) throw new BackupFormatError('Truncated fixed field');
      value = bytes.subarray(state.offset, state.offset + size);
      state.offset += size;
    } else if (wire === 2) {
      const size = Number(readVarint(bytes, state));

      if (state.offset + size > bytes.length) throw new BackupFormatError('Truncated length-delimited field');
      value = bytes.subarray(state.offset, state.offset + size);
      state.offset += size;
    } else throw new BackupFormatError(`Unsupported wire type ${wire}`);

    fields.push([field, wire, value]);
  }

  return fields;
}

const text = (value) => (value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : undefined);
const first = (fields, number) => fields.find(([field]) => field === number)?.[2];
const all = (fields, number) => fields.filter(([field]) => field === number).map(([, , value]) => value);
const bool = (value, fallback) => (value === undefined ? fallback : value !== 0n);
const int = (value) => (typeof value === 'bigint' ? value : 0n);

function decodeChapter(bytes) {
  const fields = readFields(bytes);

  return {
    url: text(first(fields, 1)) ?? '',
    name: text(first(fields, 2)) ?? '',
    read: bool(first(fields, 4), false),
    lastPageRead: Number(int(first(fields, 6))),
  };
}

function decodeMerged(bytes) {
  const fields = readFields(bytes);

  return {
    mergeUrl: text(first(fields, 6)) ?? '',
    mangaUrl: text(first(fields, 7)) ?? '',
    mangaSourceId: signedId(int(first(fields, 8))),
  };
}

function decodeWork(bytes) {
  const fields = readFields(bytes);
  const history = all(fields, 104).map((entry) => {
    const entryFields = readFields(entry);

    return { url: text(first(entryFields, 1)) ?? '', lastRead: Number(int(first(entryFields, 2))) };
  });

  return {
    sourceId: signedId(int(first(fields, 1))),
    url: text(first(fields, 2)) ?? '',
    title: text(first(fields, 3)) ?? '',
    thumbnailUrl: text(first(fields, 9)) ?? '',
    favorite: bool(first(fields, 100), true),
    chapters: all(fields, 16).map(decodeChapter),
    history,
    merged: all(fields, 600).map(decodeMerged),
  };
}

/** Parses a `.tachibk` (gzip or raw protobuf) into works, declared sources and extension repositories. */
export function decodeBackup(input) {
  let bytes = Buffer.from(input);

  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      bytes = gunzipSync(bytes, { maxOutputLength: MAX_BYTES });
    } catch {
      throw new BackupFormatError('Invalid gzip stream');
    }
  }

  if (bytes.length === 0) throw new BackupFormatError('Empty backup');
  const fields = readFields(bytes);
  const works = all(fields, 1).map(decodeWork);
  const sources = all(fields, 101).map((entry) => {
    const entryFields = readFields(entry);

    return { sourceId: signedId(int(first(entryFields, 2))), name: text(first(entryFields, 1)) ?? '' };
  });
  const repositories = all(fields, 106).map((entry) => {
    const entryFields = readFields(entry);

    return { url: text(first(entryFields, 1)) ?? '', name: text(first(entryFields, 2)) ?? '' };
  });

  if (works.length === 0 && sources.length === 0) throw new BackupFormatError('No works or sources in backup');

  return { works, sources, repositories };
}

/** Writer used by tests to build synthetic backups. Values: bigint/number varints, strings, Buffers or nested arrays. */
export function encodeMessage(entries) {
  const chunks = [];
  const varint = (input) => {
    let value = BigInt.asUintN(64, BigInt(input));
    const out = [];

    do {
      let byte = Number(value & 0x7fn);

      value >>= 7n;

      if (value) byte |= 0x80;
      out.push(byte);
    } while (value);

    return Buffer.from(out);
  };

  for (const [field, value] of entries) {
    if (typeof value === 'bigint' || typeof value === 'number' || typeof value === 'boolean') {
      chunks.push(varint(BigInt(field) << 3n), varint(typeof value === 'boolean' ? Number(value) : value));
    } else {
      const payload = Array.isArray(value) ? encodeMessage(value) : Buffer.from(value);

      chunks.push(varint((BigInt(field) << 3n) | 2n), varint(payload.length), payload);
    }
  }

  return Buffer.concat(chunks);
}
