// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, core keiyoushi/utils/NextJs.kt as used by lib-multisrc/aurora,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port over SDK HTML nodes; predicates name their required keys instead of reading a
// serial descriptor, and callers validate the matched value themselves.
import { parseHtml, selectAll, selectFirst, SourceError } from '@manga-happiness/extractor-sdk';
import type { HtmlElement } from '@manga-happiness/extractor-sdk';
import { decodeBase64 } from './decrypt.js';

/** Receives each object or array of the flight tree; the first one it accepts is returned. */
export type NextJsPredicate = (value: unknown) => boolean;

type Json = unknown;

type JsonRecord = Record<string, Json>;

const NEXT_F = /self\.__next_f\.push\(\s*(\[.*])\s*\)\s*;?\s*$/s;
const TEXT_NODE = 2;
const isRecord = (value: Json): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Predicate matching an object holding every group of keys; each group lists the accepted names of one required
 * field (`@JsonNames` alternatives upstream).
 */
export function hasKeys(...groups: string[][]): NextJsPredicate {
  return (value) => isRecord(value) && groups.every((names) => names.some((name) => name in value));
}

/** Raw text of a script element, as Jsoup `data()`. */
export function scriptData(element: HtmlElement): string {
  return element.children.map((child) => (child.type === TEXT_NODE ? String(child.value) : '')).join('');
}

const parse = (text: string): Json | undefined => {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return undefined;
  }
};

function find(payload: Json, predicate: NextJsPredicate): Json | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  if (predicate(payload)) return payload;

  for (const child of Array.isArray(payload) ? payload : Object.values(payload)) {
    const result = find(child, predicate);

    if (result !== undefined) return result;
  }

  return undefined;
}

interface Caches {
  chunks: Map<string, string>;
  models: Map<string, Json>;
}

/** Resolves the React Flight markers (`$undefined`, `$D`, `$n`, `$Q`, `$W`, `$L`, `$@` and `$<id>:<path>`). */
function resolve(element: Json, caches: Caches, resolving: ReadonlySet<string> = new Set()): Json {
  if (Array.isArray(element)) return element.map((child) => resolve(child, caches, resolving));
  if (isRecord(element)) return Object.fromEntries(Object.entries(element).map(([key, value]) => [key, resolve(value, caches, resolving)]));
  if (typeof element !== 'string' || !element.startsWith('$') || element.length < 2) return element;
  if (element === '$undefined') return null;
  if (['$Infinity', '$-Infinity', '$NaN', '$-0'].includes(element)) return element.slice(1);
  const marker = element[1];

  if (marker === '$') return element.slice(1);
  if (marker === 'D' || marker === 'n') return element.slice(2);
  if (marker === 'Q') return resolveMap(element.slice(2), caches, resolving) ?? element;
  if (marker === 'W') return resolveSet(element.slice(2), caches, resolving) ?? element;
  if (marker === 'L' || marker === '@') return resolveModel(element.slice(2), caches, resolving) ?? element;

  return resolveModel(element.slice(1), caches, resolving) ?? element;
}

function walk(value: Json, segment: string): Json | undefined {
  if (isRecord(value)) return value[segment];
  if (!Array.isArray(value)) return undefined;

  if (value.length >= 4 && value[0] === '$') {
    const named = { type: 1, key: 2, props: 3 }[segment];

    if (named !== undefined) return value[named];
  }

  return /^\d+$/.test(segment) ? value[Number(segment)] : undefined;
}

function resolveModel(reference: string, caches: Caches, resolving: ReadonlySet<string>): Json | undefined {
  const [id = '', ...path] = reference.split(':');

  if (!path.length && caches.chunks.has(id)) return caches.chunks.get(id);
  if (resolving.has(id) || !caches.models.has(id)) return undefined;
  const guard = new Set(resolving).add(id);
  let value = caches.models.get(id);

  for (const segment of path) {
    if (typeof value === 'string' && value.startsWith('$')) value = resolve(value, caches, guard);
    value = walk(value, segment);

    if (value === undefined) return undefined;
  }

  return resolve(value, caches, guard);
}

function resolveMap(id: string, caches: Caches, resolving: ReadonlySet<string>): Json | undefined {
  const entries = caches.models.get(id);

  if (resolving.has(id) || !Array.isArray(entries)) return undefined;
  const resolved = resolve(entries, caches, new Set(resolving).add(id)) as Json[];

  return Object.fromEntries(
    resolved
      .filter((pair): pair is [Json, Json] => Array.isArray(pair) && pair.length === 2)
      .map(([key, value]) => [typeof key === 'string' ? key : JSON.stringify(key), value]),
  );
}

function resolveSet(id: string, caches: Caches, resolving: ReadonlySet<string>): Json | undefined {
  const values = caches.models.get(id);

  if (resolving.has(id) || !Array.isArray(values)) return undefined;

  return resolve(values, caches, new Set(resolving).add(id));
}

/** Parses the JSON value starting at `start` by bracket depth, returning it and the position after it. */
function parseJsonAt(body: string, start: number): [Json | undefined, number] {
  let depth = 0;
  let inString = false;
  let escape = false;
  let index = start;

  while (index < body.length) {
    const character = body[index++]!;

    if (escape) {
      escape = false;
      continue;
    }

    if (character === '\\' && inString) {
      escape = true;
      continue;
    }

    if (character === '"') {
      inString = !inString;
      continue;
    }

    if (inString) continue;

    if (character === '{' || character === '[') depth++;
    else if ((character === '}' || character === ']') && --depth === 0) return [parse(body.slice(start, index)), index];

    if (depth === 0 && /\s/.test(character)) return [parse(body.slice(start, index - 1)), index];
  }

  return [undefined, index];
}

function rscPayloads(body: string, caches: Caches): Json[] {
  const results: Json[] = [];
  let position = 0;

  while (position < body.length) {
    const colon = body.indexOf(':', position);

    if (colon === -1) break;
    const id = body.slice(position, colon);

    if (!/^[0-9a-fA-F]+$/.test(id)) {
      position++;
      continue;
    }

    position = colon + 1;

    if (position >= body.length) break;

    if (body[position] === 'T') {
      position++;
      const comma = body.indexOf(',', position);

      if (comma === -1) break;
      const byteLength = Number.parseInt(body.slice(position, comma), 16);

      if (!Number.isFinite(byteLength)) break;
      position = comma + 1;
      const start = position;

      for (let bytes = 0; position < body.length && bytes < byteLength; position++) {
        const code = body.charCodeAt(position);

        if (code < 0x80) bytes += 1;
        else if (code < 0x800) bytes += 2;
        else if (code >= 0xd800 && code <= 0xdbff) {
          bytes += 4;
          position++;
        } else bytes += 3;
      }

      const content = body.slice(start, position);

      caches.chunks.set(id, content);
      const parsed = parse(content);

      if (parsed !== undefined) results.push(parsed);
    } else {
      const [element, end] = parseJsonAt(body, position);

      if (element !== undefined) {
        results.push(element);
        caches.models.set(id, element);
      }

      position = end;
    }
  }

  return results;
}

function first(payloads: Json[], caches: Caches, predicate: NextJsPredicate): Json | undefined {
  for (const payload of payloads) {
    const result = find(resolve(payload, caches), predicate);

    if (result !== undefined) return result;
  }

  return undefined;
}

/** First flight value of a raw RSC (`text/x-component`) body accepted by `predicate`. */
export function extractNextJsRsc(body: string, predicate: NextJsPredicate): Json | undefined {
  const caches: Caches = { chunks: new Map(), models: new Map() };

  return first(rscPayloads(body, caches), caches, predicate);
}

/** First flight value of an App Router (`self.__next_f`) or Pages Router (`__NEXT_DATA__`) page accepted by `predicate`. */
export function extractNextJsHtml(markup: string, predicate: NextJsPredicate): Json | undefined {
  const document = parseHtml(markup);
  const caches: Caches = { chunks: new Map(), models: new Map() };
  const parts: Uint8Array[] = [];
  const encoder = new TextEncoder();

  for (const script of selectAll(document, 'script')) {
    if (script.attributes.src !== undefined) continue;
    const data = scriptData(script);

    if (!data.includes('self.__next_f.push')) continue;
    const push = parse(NEXT_F.exec(data)?.[1] ?? '');

    if (!Array.isArray(push) || typeof push[1] !== 'string') continue;

    if (push[0] === 1) parts.push(encoder.encode(push[1]));
    else if (push[0] === 3) {
      try {
        parts.push(decodeBase64(push[1]));
      } catch {
        // A malformed binary slice is skipped, as upstream.
      }
    }
  }

  const stream = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));

  parts.reduce((offset, part) => (stream.set(part, offset), offset + part.byteLength), 0);
  let payloads = rscPayloads(new TextDecoder().decode(stream), caches);

  if (!payloads.length) {
    const data = selectFirst(document, 'script#__NEXT_DATA__');
    const root = data ? parse(scriptData(data)) : undefined;
    const props = isRecord(root) && isRecord(root.props) ? root.props.pageProps : undefined;

    payloads = [props, root].filter((value) => value !== undefined && value !== null);
  }

  return first(payloads, caches, predicate);
}

/** Dispatches on the content type like upstream `Response.extractNextJs`; the body is always consumed. */
export async function extractNextJsResponse(response: Response, predicate: NextJsPredicate, url = response.url): Promise<Json | undefined> {
  const contentType = response.headers.get('content-type') ?? '';

  if (contentType.includes('text/x-component')) return extractNextJsRsc(await response.text(), predicate);
  if (contentType.includes('text/html')) return extractNextJsHtml(await response.text(), predicate);
  await response.body?.cancel();

  throw new SourceError('INVALID_RESPONSE', 'Aurora returned an unsupported content type for Next.js data', { url, contentType });
}
