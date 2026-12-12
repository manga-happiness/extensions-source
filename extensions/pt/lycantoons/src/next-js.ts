// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, core/src/main/kotlin/keiyoushi/utils/NextJs.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the SDK HTML helpers; the caller supplies a key predicate instead of a
// serializer descriptor and validates the matched value itself.
import { htmlAttribute, parseHtml, selectAll, selectFirst } from '@manga-happiness/extractor-sdk';
import type { HtmlElement, JsonObject, JsonValue } from '@manga-happiness/extractor-sdk';

type Container = JsonObject | JsonValue[];

interface Caches {
  /** Binary `T` rows (ByteText) by hex id. */
  chunks: Map<string, string>;
  /** Outlined JSON model rows by hex id. */
  models: Map<string, JsonValue>;
}

const PUSH = /self\.__next_f\.push\(\s*(\[[\s\S]*\])\s*\)\s*;?\s*$/;
const HEX = /^[0-9a-fA-F]+$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Raw text of a script element (Jsoup `data()`): its text children, entities left untouched. */
function scriptData(element: HtmlElement): string {
  return element.children.map((child) => ((child as { value?: unknown }).value as string | undefined) ?? '').join('');
}

function parseJson(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}

/** JSON value starting at `start`, and the position just after it; mirrors the bracket-depth scan upstream. */
function parseJsonAt(body: string, start: number): [JsonValue | undefined, number] {
  if (start >= body.length) return [undefined, start];
  let depth = 0;
  let inString = false;
  let escape = false;
  let index = start;

  while (index < body.length) {
    const char = body[index++]!;

    if (escape) {
      escape = false;
      continue;
    }

    if (char === '\\' && inString) {
      escape = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (inString) continue;

    if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) return [parseJson(body.slice(start, index)), index];

    if (depth === 0 && /\s/.test(char)) return [parseJson(body.slice(start, index - 1)), index];
  }

  return [undefined, index];
}

/** Rows `<hex>:<json>` and `<hex>:T<hexLength>,<text>` of a React Flight stream. */
function rscPayloads(body: string, caches: Caches): JsonValue[] {
  const results: JsonValue[] = [];
  let position = 0;

  while (position < body.length) {
    const colon = body.indexOf(':', position);

    if (colon === -1) break;
    const id = body.slice(position, colon);

    if (!HEX.test(id)) {
      position++;
      continue;
    }

    position = colon + 1;

    if (position >= body.length) break;

    if (body[position] === 'T') {
      position++;
      const comma = body.indexOf(',', position);

      if (comma === -1) break;
      const lengthText = body.slice(position, comma);

      if (!HEX.test(lengthText)) break;
      const byteLength = Number.parseInt(lengthText, 16);
      let bytes = 0;

      position = comma + 1;
      const start = position;

      // The length counts UTF-8 bytes; a surrogate pair is one 4-byte code point.
      while (position < body.length && bytes < byteLength) {
        const code = body.charCodeAt(position);

        if (code < 0x80) bytes += 1;
        else if (code < 0x800) bytes += 2;
        else if (code >= 0xd800 && code <= 0xdbff) {
          bytes += 4;
          position++;
        } else bytes += 3;
        position++;
      }

      const content = body.slice(start, position);

      caches.chunks.set(id, content);
      const parsed = parseJson(content);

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

/** Indexes a value by one reference path segment, mapping React element tuples `["$", type, key, props]`. */
function walk(value: JsonValue, segment: string): JsonValue | undefined {
  if (isObject(value)) return Object.hasOwn(value, segment) ? value[segment] : undefined;
  if (!Array.isArray(value)) return undefined;

  if (value.length >= 4 && value[0] === '$') {
    if (segment === 'type') return value[1];
    if (segment === 'key') return value[2];
    if (segment === 'props') return value[3];
  }

  return /^\d+$/.test(segment) ? value[Number(segment)] : undefined;
}

function resolveModel(reference: string, caches: Caches, resolving: ReadonlySet<string>): JsonValue | undefined {
  const [id, ...path] = reference.split(':') as [string, ...string[]];

  if (!path.length && caches.chunks.has(id)) return caches.chunks.get(id);
  if (resolving.has(id)) return undefined;
  const guard = new Set(resolving).add(id);
  let value = caches.models.get(id);

  if (value === undefined) return undefined;

  for (const segment of path) {
    if (typeof value === 'string' && value.startsWith('$')) value = resolve(value, caches, guard);
    value = walk(value!, segment);

    if (value === undefined) return undefined;
  }

  return resolve(value, caches, guard);
}

function resolveMap(id: string, caches: Caches, resolving: ReadonlySet<string>): JsonValue | undefined {
  const entries = caches.models.get(id);

  if (resolving.has(id) || !Array.isArray(entries)) return undefined;
  const resolved = resolve(entries, caches, new Set(resolving).add(id));

  if (!Array.isArray(resolved)) return undefined;
  const result: JsonObject = {};

  for (const pair of resolved) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [key, value] = pair as [JsonValue, JsonValue];

    result[typeof key === 'string' ? key : JSON.stringify(key)] = value;
  }

  return result;
}

function resolveSet(id: string, caches: Caches, resolving: ReadonlySet<string>): JsonValue | undefined {
  const values = caches.models.get(id);

  return resolving.has(id) || !Array.isArray(values) ? undefined : resolve(values, caches, new Set(resolving).add(id));
}

/** Resolves the special `$` markers React Flight emits, as in upstream `resolveNextJsRefs`. */
function resolve(element: JsonValue, caches: Caches, resolving: ReadonlySet<string> = new Set()): JsonValue {
  if (Array.isArray(element)) return element.map((value) => resolve(value, caches, resolving));

  if (isObject(element)) {
    return Object.fromEntries(Object.entries(element).map(([key, value]) => [key, resolve(value, caches, resolving)]));
  }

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

/** App Router flight stream joined from every inline `self.__next_f.push`: `[1, text]` and `[3, base64]`. */
function appRouterStream(scripts: HtmlElement[]): string {
  const parts: Uint8Array[] = [];

  for (const script of scripts) {
    const data = scriptData(script);

    if (!data.includes('self.__next_f.push')) continue;

    try {
      const raw = PUSH.exec(data)?.[1];

      if (!raw) continue;
      const push = JSON.parse(raw) as unknown;

      if (!Array.isArray(push) || typeof push[1] !== 'string') continue;

      if (push[0] === 1) parts.push(encoder.encode(push[1]));
      else if (push[0] === 3) parts.push(Uint8Array.from(atob(push[1]), (char) => char.charCodeAt(0)));
    } catch {
      // A malformed push is skipped, as upstream does.
    }
  }

  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;

  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }

  return decoder.decode(bytes);
}

function pagesRouterPayloads(html: ReturnType<typeof parseHtml>): JsonValue[] {
  const script = selectFirst(html, 'script#__NEXT_DATA__');
  const root = script ? parseJson(scriptData(script)) : undefined;

  if (!isObject(root)) return [];
  const props = root.props;
  const pageProps = isObject(props) ? props.pageProps : undefined;

  return pageProps === undefined || pageProps === null ? [root] : [pageProps, root];
}

function find(payload: JsonValue, predicate: (value: Container) => boolean): Container | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  if (predicate(payload)) return payload;

  for (const child of Array.isArray(payload) ? payload : Object.values(payload)) {
    const result = find(child, predicate);

    if (result !== undefined) return result;
  }

  return undefined;
}

/**
 * First object or array of a Next.js response matching `predicate`: an HTML document with App Router
 * flight data (or Pages Router `__NEXT_DATA__`), or a raw `text/x-component` flight body.
 */
export function extractNextJs(body: string, contentType: string, predicate: (value: Container) => boolean): Container | undefined {
  const caches: Caches = { chunks: new Map(), models: new Map() };
  let payloads: JsonValue[];

  if (/text\/x-component/i.test(contentType)) payloads = rscPayloads(body, caches);
  else {
    const html = parseHtml(body);
    const scripts = selectAll(html, 'script').filter((script) => htmlAttribute(script, 'src') === undefined);

    payloads = rscPayloads(appRouterStream(scripts), caches);

    if (!payloads.length) payloads = pagesRouterPayloads(html);
  }

  for (const payload of payloads) {
    const result = find(resolve(payload, caches), predicate);

    if (result !== undefined) return result;
  }

  return undefined;
}

/** Predicate for an object holding every required key, like the descriptor-inferred upstream predicate. */
export const hasKeys =
  (...keys: string[]) =>
  (value: Container): value is JsonObject =>
    isObject(value) && keys.every((key) => Object.hasOwn(value, key));
