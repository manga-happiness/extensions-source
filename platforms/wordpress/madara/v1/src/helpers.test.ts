import { describe, expect, it } from 'vitest';
import { htmlText, parseHtml } from '@manga-happiness/extractor-sdk';
import { chapterDateParser, monthDayDateParser, placeDatesInYears } from './dates.js';
import { md5 } from './protector.js';
import { absoluteUrl, ownText, query, queryFirst } from './selectors.js';
import { mangaStatus } from './status.js';

const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const NOW = Date.UTC(2025, 2, 10, 15, 30);

describe('madara selector extensions', () => {
  const root = parseHtml(
    '<div class="item"><div class="summary-heading"><h5>Status</h5></div><div class="value">Completed</div></div>' +
      '<div class="item"><div class="summary-heading"><h5>Type</h5></div><div class="value">Manhua</div></div>' +
      '<ul><li class="x"><span class="gallery"></span><img src="a"></li><li class="x"><img src="b"></li></ul>' +
      '<p class="t"><b>badge</b> Own &amp; text <i>skip</i></p><a href="/genre/one/">One</a>',
  );

  it('supports :contains, the adjacent combinator, :has, :not(:has) and single-quoted attributes', () => {
    expect(query(root, 'div.summary-heading:contains(status) + div').map(htmlText)).toEqual(['Completed']);
    expect(query(root, '.item:contains(Type) .value').map(htmlText)).toEqual(['Manhua']);
    expect(query(root, 'li.x:has(.gallery) img').map((element) => element.attributes.src)).toEqual(['a']);
    expect(query(root, 'li.x:not(:has(.gallery)) img').map((element) => element.attributes.src)).toEqual(['b']);
    expect(query(root, "a[href*='/genre/']")).toHaveLength(1);
    expect(query(root, '.value, li.x > img').map(htmlText)).toEqual(['Completed', 'Manhua', '', '']);
    expect(() => query(root, 'div:contains(x')).toThrow(SyntaxError);
  });

  it('reads own text and resolves http(s) URLs only', () => {
    expect(ownText(queryFirst(root, 'p.t'))).toBe('Own & text');
    expect(absoluteUrl(' /a b.jpg ', 'https://madara.test/x/')?.href).toBe('https://madara.test/a%20b.jpg');
    expect(absoluteUrl('javascript:alert(1)', 'https://madara.test/')).toBeUndefined();
    expect(absoluteUrl('https://user:pass@madara.test/', 'https://madara.test/')).toBeUndefined();
    expect(absoluteUrl('', 'https://madara.test/')).toBeUndefined();
  });
});

describe('madara chapter dates', () => {
  it('parses relative dates against the injected clock', () => {
    const parse = chapterDateParser('MMMM d, yyyy', 'en', () => NOW);

    expect(parse('Today')).toBe('2025-03-10T00:00:00.000Z');
    expect(parse('yesterday')).toBe('2025-03-09T00:00:00.000Z');
    expect(parse('3 hours ago')).toBe('2025-03-10T12:30:00.000Z');
    expect(parse('2 weeks ago')).toBe('2025-02-24T15:30:00.000Z');
    expect(parse('1 month ago')).toBe('2025-02-10T15:30:00.000Z');
    expect(parse('há 2 dias')).toBe('2025-03-08T15:30:00.000Z');
    expect(parse('5 mins ago')).toBe('2025-03-10T15:25:00.000Z');
  });

  it('parses the absolute patterns of the madara sources in UTC', () => {
    expect(chapterDateParser('MMMM d, yyyy', 'en', () => NOW)('May 7, 2024')).toBe('2024-05-07T00:00:00.000Z');
    expect(chapterDateParser("dd 'de' MMMM 'de' yyyy", 'pt', () => NOW)('05 de Março de 2024')).toBe('2024-03-05T00:00:00.000Z');
    expect(chapterDateParser('dd/MM/yyyy', 'pt', () => NOW)('31/12/2023')).toBe('2023-12-31T00:00:00.000Z');
    expect(chapterDateParser('MMM d, yyyy', 'en', () => NOW)('Sep 1, 2024')).toBe('2024-09-01T00:00:00.000Z');
  });

  it('leaves unparseable and impossible dates out', () => {
    const parse = chapterDateParser('dd/MM/yyyy', 'pt', () => NOW);

    expect(parse(undefined)).toBeUndefined();
    expect(parse('  ')).toBeUndefined();
    expect(parse('31/02/2024')).toBeUndefined();
    expect(parse('novo')).toBeUndefined();
  });
});

describe('madara dates without a year', () => {
  it('parses MM/dd in the current UTC year, or the previous one when it would be in the future', () => {
    const parse = monthDayDateParser(() => NOW);

    expect(parse('03/10')).toBe('2025-03-10T00:00:00.000Z');
    expect(parse(' 03/11 ')).toBe('2024-03-11T00:00:00.000Z');
    expect(parse('02/29')).toBe('2025-02-28T00:00:00.000Z');
    expect(parse('13/01')).toBeUndefined();
    expect(parse('02/30')).toBeUndefined();
    expect(parse('3/1')).toBeUndefined();
    expect(parse('03/01/2024')).toBeUndefined();
    expect(parse(undefined)).toBeUndefined();
  });

  it('moves older chapters whose day falls after a newer one into earlier years', () => {
    expect(
      placeDatesInYears([
        { id: 'a', uploadedAt: '2025-01-03T08:00:00.000Z' },
        { id: 'b' },
        { id: 'c', uploadedAt: '2025-12-31T00:00:00.000Z' },
        { id: 'd', uploadedAt: '2024-02-29T00:00:00.000Z' },
        { id: 'e', uploadedAt: '2024-11-01T00:00:00.000Z' },
      ]),
    ).toEqual([
      { id: 'a', uploadedAt: '2025-01-03T00:00:00.000Z' },
      { id: 'b' },
      { id: 'c', uploadedAt: '2024-12-31T00:00:00.000Z' },
      { id: 'd', uploadedAt: '2024-02-29T00:00:00.000Z' },
      { id: 'e', uploadedAt: '2023-11-01T00:00:00.000Z' },
    ]);
    expect(placeDatesInYears([{ uploadedAt: '2023-01-01T00:00:00.000Z' }, { uploadedAt: '2024-02-29T00:00:00.000Z' }])).toEqual([
      { uploadedAt: '2023-01-01T00:00:00.000Z' },
      { uploadedAt: '2022-02-28T00:00:00.000Z' },
    ]);
  });
});

describe('madara status and protector digest', () => {
  it('maps the upstream status words in order', () => {
    expect(mangaStatus('OnGoing')).toBe('ongoing');
    expect(mangaStatus('Em Andamento')).toBe('ongoing');
    expect(mangaStatus('En emisión')).toBe('ongoing');
    expect(mangaStatus('Completed')).toBe('completed');
    expect(mangaStatus('Concluído')).toBe('completed');
    expect(mangaStatus('On Hold')).toBe('hiatus');
    expect(mangaStatus('Cancelado')).toBe('cancelled');
    expect(mangaStatus('?')).toBe('unknown');
  });

  it('computes RFC 1321 MD5 digests', () => {
    expect(hex(md5(new Uint8Array(0)))).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(hex(md5(new TextEncoder().encode('abc')))).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(hex(md5(new TextEncoder().encode('1234567890'.repeat(8))))).toBe('57edf4a22be3c955ac49da2e2107b67a');
  });
});
