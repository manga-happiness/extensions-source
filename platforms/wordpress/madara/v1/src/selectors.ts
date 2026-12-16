// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara, f8f1cfa97451f0920ede37d9c9e092fc859abe65; Keiyoushi/Tachiyomi contributors.
// Changes: Jsoup selector extensions the madara selectors use (`:contains`, `:has`, `:not(:has)`, `+`, single quotes)
// evaluated on top of the SDK HTML helpers, plus `ownText` and absolute URL resolution.
import { htmlText, selectAll } from '@manga-happiness/extractor-sdk';
import type { HtmlElement, HtmlNode } from '@manga-happiness/extractor-sdk';

type Combinator = ' ' | '>' | '+';

type Predicate = { kind: 'contains'; text: string } | { kind: 'has'; selector: string } | { kind: 'not-has'; selector: string };

interface Step {
  combinator: Combinator;
  compound: string;
  predicates: Predicate[];
}

const ELEMENT = 1;
const TEXT = 2;
const PSEUDOS: Array<[prefix: string, kind: Predicate['kind'], closing: number]> = [
  [':not(:has(', 'not-has', 2],
  [':contains(', 'contains', 1],
  [':has(', 'has', 1],
];

const isElement = (node: unknown): node is HtmlElement => (node as { type?: number } | undefined)?.type === ELEMENT;

/** Index of the parenthesis closing the one opened just before `start`, honouring quotes and nesting. */
function closing(text: string, start: number): number {
  let depth = 1;
  let quote = '';

  for (let index = start; index < text.length; index++) {
    const character = text[index]!;

    if (quote) {
      if (character === quote) quote = '';
    } else if (character === '"' || character === "'") quote = character;
    else if (character === '(') depth++;
    else if (character === ')' && --depth === 0) return index;
  }

  throw new SyntaxError('Unbalanced selector parentheses');
}

const unquote = (value: string) => value.trim().replace(/^(['"])(.*)\1$/s, '$2');

/** Removes the Jsoup-only pseudo-classes of a compound, returning what ultrahtml can match and the extra predicates. */
function compoundOf(raw: string, combinator: Combinator): Step {
  const predicates: Predicate[] = [];
  let compound = '';
  let index = 0;

  while (index < raw.length) {
    const pseudo = PSEUDOS.find(([prefix]) => raw.startsWith(prefix, index));

    if (!pseudo) {
      compound += raw[index]!;
      index++;
      continue;
    }

    const [prefix, kind, nested] = pseudo;
    const end = closing(raw, index + prefix.length);
    const argument = raw.slice(index + prefix.length, end);

    predicates.push(kind === 'contains' ? { kind, text: unquote(argument) } : { kind, selector: argument });
    index = end + nested;
  }

  // ultrahtml parses attribute values as JSON strings, so Jsoup's single quotes become double quotes.
  compound = compound.replace(/'([^']*)'/g, '"$1"');

  return { combinator, compound: compound || '*', predicates };
}

/** Selector groups split into steps joined by descendant, child or adjacent-sibling combinators. */
function groupsOf(selector: string): Step[][] {
  const groups: Step[][] = [];
  let steps: Step[] = [];
  let buffer = '';
  let pending: Combinator | undefined;
  let depth = 0;
  let quote = '';
  const flush = () => {
    if (!buffer) return;
    steps.push(compoundOf(buffer, pending ?? ' '));
    buffer = '';
    pending = undefined;
  };
  const end = () => {
    flush();

    if (!steps.length || pending) throw new SyntaxError(`Unsupported HTML selector: ${selector}`);
    groups.push(steps);
    steps = [];
  };

  for (const character of selector) {
    if (quote) {
      buffer += character;

      if (character === quote) quote = '';
      continue;
    }

    if (character === '"' || character === "'") quote = character;
    else if (character === '(' || character === '[') depth++;
    else if (character === ')' || character === ']') depth--;
    else if (depth === 0 && /\s/.test(character)) {
      flush();

      if (steps.length) pending ??= ' ';
      continue;
    } else if (depth === 0 && (character === '>' || character === '+')) {
      flush();
      pending = character;
      continue;
    } else if (depth === 0 && character === ',') {
      end();
      continue;
    }

    buffer += character;
  }

  if (quote || depth) throw new SyntaxError(`Unsupported HTML selector: ${selector}`);
  end();

  return groups;
}

const position = (element: HtmlElement) => (element.loc as Array<{ start: number }> | undefined)?.[0]?.start ?? 0;
const documentOrder = (elements: HtmlElement[]) => [...new Set(elements)].sort((a, b) => position(a) - position(b));

function nextElement(element: HtmlElement): HtmlElement | undefined {
  const siblings = ((element.parent as { children?: unknown[] } | undefined)?.children ?? []) as unknown[];

  return siblings.slice(siblings.indexOf(element) + 1).find(isElement);
}

function accepts(element: HtmlElement, predicates: Predicate[]): boolean {
  return predicates.every((predicate) => {
    switch (predicate.kind) {
      case 'contains':
        return htmlText(element).toLowerCase().includes(predicate.text.toLowerCase());
      case 'has':
        return query(element, predicate.selector).length > 0;
      case 'not-has':
        return query(element, predicate.selector).length === 0;
    }
  });
}

function step(node: HtmlNode, { combinator, compound }: Step): HtmlElement[] {
  if (combinator === ' ') return selectAll(node, compound);
  if (combinator === '>') return selectAll(node, `> ${compound}`);

  const sibling = isElement(node) ? nextElement(node) : undefined;
  const parent = sibling?.parent as HtmlNode | undefined;

  return sibling && parent && selectAll(parent, `> ${compound}`).includes(sibling) ? [sibling] : [];
}

/**
 * Elements below `scope` matching a Jsoup-style selector, in document order. Plain selectors go straight to the
 * SDK; `:contains(text)` (case-insensitive, descendant text), `:has(selector)`, `:not(:has(selector))` and the
 * adjacent-sibling combinator `+` are evaluated here.
 */
export function query(scope: HtmlNode, selector: string): HtmlElement[] {
  const found: HtmlElement[] = [];

  for (const steps of groupsOf(selector)) {
    let current: HtmlNode[] = [scope];

    for (const value of steps) {
      current = documentOrder(current.flatMap((node) => step(node, value)).filter((element) => accepts(element, value.predicates)));
    }

    found.push(...(current as HtmlElement[]));
  }

  return documentOrder(found);
}

export const queryFirst = (scope: HtmlNode, selector: string): HtmlElement | undefined => query(scope, selector)[0];

/** Jsoup `ownText()`: the element's direct text nodes only, decoded with collapsed whitespace. */
export function ownText(element: HtmlElement | undefined): string {
  return ((element?.children ?? []) as HtmlNode[])
    .filter((child) => child.type === TEXT)
    .map((child) => htmlText(child))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Raw text content of an element (script data, which `htmlText` skips). */
export function rawText(element: HtmlElement | undefined): string {
  return ((element?.children ?? []) as Array<{ type: number; value?: string }>)
    .filter((child) => child.type === TEXT)
    .map((child) => child.value ?? '')
    .join('');
}

/** Absolute http(s) URL without credentials, like Jsoup `abs:` attributes, or undefined. */
export function absoluteUrl(value: string | undefined, base: string): URL | undefined {
  const trimmed = value?.trim();

  if (!trimmed) return undefined;

  try {
    const url = new URL(trimmed, base);

    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}
