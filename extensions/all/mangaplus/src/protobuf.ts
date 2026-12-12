// SPDX-License-Identifier: MIT
// Original minimal Protocol Buffers wire-format reader for the MANGA Plus port.
import { SourceError } from '@manga-happiness/extractor-sdk';

interface Field {
  wire: number;
  varint?: bigint;
  bytes?: Uint8Array;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
const MAX_DEPTH = 64;

function invalid(message: string): never {
  throw new SourceError('INVALID_RESPONSE', `MANGA Plus returned malformed protobuf: ${message}`);
}

/** Lazily decoded message: nested length-delimited fields are parsed only when requested. */
export class ProtoMessage {
  private readonly fields = new Map<number, Field[]>();

  private constructor(private readonly depth: number) {}

  static decode(bytes: Uint8Array, depth = 0): ProtoMessage {
    if (depth > MAX_DEPTH) invalid('nesting is too deep');
    const message = new ProtoMessage(depth);
    let offset = 0;
    const varint = (): bigint => {
      let result = 0n;

      for (let shift = 0n; shift < 70n; shift += 7n) {
        if (offset >= bytes.length) invalid('truncated varint');
        const byte = bytes[offset++]!;

        result |= BigInt(byte & 0x7f) << shift;

        if ((byte & 0x80) === 0) return BigInt.asUintN(64, result);
      }

      return invalid('varint is too long');
    };
    const take = (length: number): Uint8Array => {
      if (length < 0 || offset + length > bytes.length) invalid('truncated field');
      const value = bytes.subarray(offset, offset + length);

      offset += length;

      return value;
    };

    while (offset < bytes.length) {
      const key = varint();
      const number = Number(key >> 3n);
      const wire = Number(key & 7n);

      if (number < 1 || number > 536870911) invalid('invalid field number');
      let field: Field;

      switch (wire) {
        case 0:
          field = { wire, varint: varint() };
          break;
        case 1:
          field = { wire, bytes: take(8) };
          break;
        case 2: {
          const length = varint();

          if (length > BigInt(bytes.length)) invalid('length exceeds message');
          field = { wire, bytes: take(Number(length)) };
          break;
        }

        case 5:
          field = { wire, bytes: take(4) };
          break;
        default:
          return invalid(`unsupported wire type ${wire}`);
      }

      const list = message.fields.get(number);

      if (list) list.push(field);
      else message.fields.set(number, [field]);
    }

    return message;
  }

  private last(number: number, wire: number): Field | undefined {
    const list = this.fields.get(number);
    const field = list?.[list.length - 1];

    if (field && field.wire !== wire) invalid(`field ${number} has wire type ${field.wire}`);

    return field;
  }

  has(number: number): boolean {
    return this.fields.has(number);
  }

  message(number: number): ProtoMessage | undefined {
    const field = this.last(number, 2);

    return field ? ProtoMessage.decode(field.bytes!, this.depth + 1) : undefined;
  }

  messages(number: number): ProtoMessage[] {
    return (this.fields.get(number) ?? []).map((field) => {
      if (field.wire !== 2) invalid(`field ${number} has wire type ${field.wire}`);

      return ProtoMessage.decode(field.bytes!, this.depth + 1);
    });
  }

  string(number: number): string | undefined {
    const field = this.last(number, 2);

    if (!field) return undefined;

    try {
      return utf8.decode(field.bytes);
    } catch {
      return invalid(`field ${number} is not UTF-8`);
    }
  }

  /** Signed 32-bit varint (`int32`), the encoding of Kotlin `Int` in kotlinx protobuf. */
  int32(number: number): number | undefined {
    const field = this.last(number, 0);

    return field ? Number(BigInt.asIntN(32, field.varint!)) : undefined;
  }
}
