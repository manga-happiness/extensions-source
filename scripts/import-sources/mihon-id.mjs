import { createHash } from 'node:crypto';

/**
 * Tachiyomi/Mihon source ID of an extension source: the first 8 bytes of
 * MD5(`${name.lowercase()}/${lang}/${versionId}`) read big-endian, sign bit cleared, as decimal text.
 * Sources that declare an explicit `id` use it instead of this formula.
 */
export function mihonSourceId(name, lang, versionId = 1) {
  const digest = createHash('md5').update(`${name.toLowerCase()}/${lang}/${versionId}`, 'utf8').digest();

  return String(digest.readBigUInt64BE(0) & 0x7fffffffffffffffn);
}

/** Whether `value` is the decimal text of a signed 64-bit integer without leading zeros or plus sign. */
export function isMihonSourceId(value) {
  if (typeof value !== 'string' || !/^(0|-?[1-9][0-9]{0,18})$/.test(value)) return false;
  const number = BigInt(value);

  return number >= -(2n ** 63n) && number < 2n ** 63n;
}

/** Normalizes a protobuf int64 read as unsigned 64-bit into Mihon's signed decimal text. */
export function signedId(unsigned) {
  return String(BigInt.asIntN(64, BigInt(unsigned)));
}
