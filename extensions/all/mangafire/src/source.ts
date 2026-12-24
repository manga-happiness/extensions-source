// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../MangaFire.kt,
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript per-language factories on the public SDK; VRF-signed `/api/v2/` URLs built
// before the shared transport and encrypted bodies read before parsing, chapter references of earlier
// API generations refused with a refresh request, the captcha mapped to SDK browser verification, typed errors instead of
// empty successes, selective update flags, cancellation, shared context quotas (2 requests per second to
// the site host only, image hosts unthrottled), preferences as SDK definitions (content rating as one switch
// per rating), no automatic captcha solving, and the site keys read by an automatic browser task (once per instance
// and again once per retired key) instead of a WebView, keeping the pinned keys on hosts without browser tasks.
// Requests are signed with the site's time, as upstream a8f1fea0d8e43c73ad87c4cd2bb986a464fd162c.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  positivePage,
  readSourceJson,
  resolveFilters,
  resolvePreferences,
  SourceError,
  sourceIdText,
} from '@manga-happiness/extractor-sdk';
import type {
  BrowserCapability,
  Chapter,
  JsonValue,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  PreferenceDefinition,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { CaptchaVerification, isCaptchaRequired } from './challenge.js';
import {
  API_ID,
  itemsOf,
  invalid,
  mergeChapters,
  REFERENCE_API,
  titlePath,
  toChapter,
  toManga,
  toMangaDetails,
  toVolumeChapter,
} from './dto.js';
import type { ChapterDto, MangaDetailsDto, MangaDto, PagesResponse, TagDto, VolumeDto } from './dto.js';
import { CONTENT_RATINGS, filterDefinitions, filterParams } from './filters.js';
import { mangaFireIdentity } from './identity.js';
import { SiteClock } from './site-clock.js';
import { readSiteKeys } from './site-keys.js';
import { decryptedResponse, isKeyRetired, PINNED_KEYS, signedApiUrl } from './vrf.js';
import type { SiteKeys } from './vrf.js';

export const SITE = 'https://mangafire.to';
const SITE_HOST = new URL(SITE).hostname;
const LIMIT = '50';
const CHAPTER_LIMIT = '200';
const AUTHOR_CACHE_SIZE = 20;
const SUMMARY = 'Requires Chapter List Refresh to Apply';
const API_HEADERS = {
  Accept: 'application/json',
  Referer: `${SITE}/`,
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-origin',
};

type Params = Array<[string, string]>;

/** The language code MangaFire's API uses for a source language. */
export function langCodeOf(language: string): string {
  if (language === 'es-419') return 'es-la';
  if (language === 'pt-BR') return 'pt-br';

  return language;
}

const ratingPreference = (rating: string) => `contentRating${rating.charAt(0).toUpperCase()}${rating.slice(1)}`;

export const PREFERENCES: PreferenceDefinition[] = [
  ...CONTENT_RATINGS.map((rating): PreferenceDefinition => ({
    id: ratingPreference(rating),
    label: `Content Rating: ${rating.charAt(0).toUpperCase()}${rating.slice(1)}`,
    description: 'Every rating is shown when none is selected',
    type: 'boolean',
    defaultValue: false,
  })),
  {
    id: 'showAsVolumes',
    label: 'Prefer Volume Release',
    description: `Lists only the chapters collected in volumes. ${SUMMARY}`,
    type: 'boolean',
    defaultValue: false,
  },
  { id: 'mergeChapters', label: 'Merge duplicate chapters', description: SUMMARY, type: 'boolean', defaultValue: false },
  {
    id: 'preferOfficial',
    label: 'Prefer official chapters',
    description: 'Applies when duplicate chapters are merged',
    type: 'boolean',
    defaultValue: true,
  },
];

const HID = API_ID;
const VOLUME_REFERENCE = /^volume-([A-Za-z0-9]+)$/;

interface AuthorTag {
  param: 'authors[]' | 'artists[]';
  id: string;
}

export const createMangaFireSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const context: SourceContext = {
      ...provided,
      // Upstream `rateLimit(2) { it.host == baseUrlHost }`: image hosts are not throttled.
      http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 2, hosts: [SITE_HOST] }),
    };
    const langCode = langCodeOf(manifest.language);

    return defineSource(manifest, () => {
      const preferences = resolvePreferences(PREFERENCES, context.preferences);
      const contentRating = CONTENT_RATINGS.filter((rating) => preferences[ratingPreference(rating)] === true);
      const filters = filterDefinitions(contentRating);
      const verification = new CaptchaVerification(context, SITE);
      const authorTags = new Map<string, AuthorTag | null>();

      // Upstream reads the site's keys with a WebView; without automatic browser tasks the pinned keys stay.
      const browser = context.browser?.run ? (context.browser as BrowserCapability & Required<Pick<BrowserCapability, 'run'>>) : undefined;
      const siteClock = new SiteClock(context.clock);
      let keys: SiteKeys | undefined;
      let reading: Promise<SiteKeys> | undefined;
      /**
       * The keys to sign with: read once per instance, and read again only when [retired] are still the current
       * ones (another request may have read new keys meanwhile). Concurrent requests share one reading.
       */
      const currentKeys = (options: OperationOptions, retired?: SiteKeys): Promise<SiteKeys> => {
        if (!browser) return Promise.resolve(PINNED_KEYS);
        if (keys && keys !== retired) return Promise.resolve(keys);

        reading ??= readSiteKeys(context.http, browser, SITE, siteClock, options)
          .then((read) => (keys = read))
          .finally(() => {
            reading = undefined;
          });

        return reading;
      };

      const api = async <T>(path: string, params: Params, options: OperationOptions, pageUrl: string): Promise<T> => {
        let used = await currentKeys(options);
        // Signed again for each attempt: the signature names the current 10-minute period.
        const send = async () => {
          const answer = await context.http.request({
            url: await signedApiUrl(SITE, path, params, siteClock.now(), used),
            headers: API_HEADERS,
            ...(options.signal ? { signal: options.signal } : {}),
          });

          // The refusal may be about the time, so the next signature follows the site's.
          if (answer.status === 403) siteClock.synchronize(answer);

          return answer;
        };
        const failure = (status: number) =>
          new SourceError('HTTP_ERROR', 'MangaFire API request failed', { url: `${SITE}${path}`, status });
        /**
         * The 403 body. Keys the site retired are read again once and the request repeated once, as upstream;
         * without automatic browser tasks the source cannot read them and reports the gap.
         */
        const forbidden = async (rejected: Response, retry: boolean): Promise<{ body: string; response?: Response }> => {
          const body = await rejected.text();

          if (!isKeyRetired(403, body)) return { body };

          if (!browser) {
            throw new SourceError(
              'UNSUPPORTED_CAPABILITY',
              "MangaFire retired the API keys this source signs with; reading the site's new keys needs automatic browser tasks, which this host does not offer",
              { url: `${SITE}${path}`, status: 403, reason: 'key_retired' },
            );
          }

          if (!retry) {
            throw new SourceError('HTTP_ERROR', 'MangaFire refused the keys it revealed', {
              url: `${SITE}${path}`,
              status: 403,
              reason: 'key_retired',
            });
          }

          used = await currentKeys(options, used);
          const repeated = await send();

          return repeated.status === 403 ? forbidden(repeated, false) : { body: '', response: repeated };
        };
        let response = await send();

        if (response.status === 403) {
          const first = await forbidden(response, true);

          if (first.response) {
            response = first.response;
          } else {
            if (!isCaptchaRequired(403, first.body)) throw failure(403);

            await verification.verify(pageUrl, options);
            response = await send();

            if (response.status === 403) {
              if (isCaptchaRequired(403, (await forbidden(response, false)).body)) {
                throw new SourceError('INTERVENTION_REQUIRED', 'MangaFire still requires its captcha after verification', {
                  url: pageUrl,
                  reason: 'captcha_required',
                });
              }

              throw failure(403);
            }
          }
        }

        if (!response.ok) {
          await response.body?.cancel();

          throw failure(response.status);
        }

        return readSourceJson<T>(await decryptedResponse(response, used), `${SITE}${path}`);
      };

      const mangaList = async (params: Params, page: number, options: OperationOptions): Promise<MangasPage> => {
        const data = itemsOf<MangaDto>(await api<unknown>('/api/v2/titles', params, options, `${SITE}/`), 'title list');

        return {
          items: data.data.map((item) => toManga(item, manifest.id, SITE)),
          page,
          hasNextPage: data.meta?.has_more === true,
        };
      };
      const listParams = (order: string, page: number): Params => [
        [`order[${order}]`, 'desc'],
        ['languages[]', langCode],
        ['page', String(page)],
        ['limit', LIMIT],
        ...contentRating.map((rating): [string, string] => ['content_ratings[]', rating]),
      ];
      /** The first author or artist tag of a name, searched as `authors[]` or `artists[]` by its type. */
      const authorTag = async (query: string, options: OperationOptions): Promise<AuthorTag | null> => {
        if (authorTags.has(query)) {
          const cached = authorTags.get(query)!;

          // Keep the most recently used names, like the upstream access-ordered cache.
          authorTags.delete(query);
          authorTags.set(query, cached);

          return cached;
        }

        const response = await api<{ data?: TagDto[] }>('/api/v2/tags', [['keyword', query]], options, `${SITE}/`);

        if (!Array.isArray(response?.data)) throw invalid('MangaFire tag response has no tag list');
        const tag = response.data!.find((entry) => entry.type === 'author' || entry.type === 'artist');
        const found: AuthorTag | null = tag ? { param: tag.type === 'artist' ? 'artists[]' : 'authors[]', id: String(tag.id) } : null;

        authorTags.set(query, found);

        if (authorTags.size > AUTHOR_CACHE_SIZE) authorTags.delete(authorTags.keys().next().value!);

        return found;
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const hidOf = (manga: Pick<Manga, 'id'>) => {
        if (!HID.test(manga.id)) throw new SourceError('INVALID_ARGUMENT', 'MangaFire work ID is invalid');

        return manga.id;
      };
      /** The work page a person can open to solve the captcha; the site home when the reference has none. */
      const workPage = (manga: Pick<Manga, 'url'>) => (manga.url.startsWith(`${SITE}/title/`) ? manga.url : `${SITE}/`);
      const mangaBase = (manga: Manga) => {
        const slug = typeof manga.metadata.slug === 'string' ? manga.metadata.slug : undefined;

        return `${SITE}${titlePath(hidOf(manga), slug)}`;
      };

      /** `fetchAllPages`: every page of a list in the source language, newest first, the rest after the first. */
      const fetchAllPages = async <T>(manga: Manga, list: 'chapters' | 'volumes', options: OperationOptions): Promise<T[]> => {
        const hid = hidOf(manga);
        const page = (number: number) =>
          api<unknown>(
            `/api/v2/titles/${hid}/${list}`,
            [
              ['language', langCode],
              ['order', 'desc'],
              ['page', String(number)],
              ['limit', CHAPTER_LIMIT],
              ['with_total', '1'],
            ],
            options,
            workPage(manga),
          ).then((value) => itemsOf<T>(value, list === 'chapters' ? 'chapter list' : 'volume list'));
        const first = await page(1);
        const lastPage = first.meta?.last_page ?? 1;

        if (!Number.isSafeInteger(lastPage) || lastPage < 1) throw invalid(`MangaFire ${list} list has an invalid last page`);
        const rest = await Promise.all(Array.from({ length: lastPage - 1 }, (_, index) => page(index + 2)));

        return [first, ...rest].flatMap((response) => response.data);
      };
      /** Volumes of the source language when preferred, else (or without any) every chapter, merged when asked. */
      const fetchChapters = async (manga: Manga, options: OperationOptions): Promise<Chapter[]> => {
        const base = mangaBase(manga);

        if (preferences.showAsVolumes === true) {
          const volumes = await fetchAllPages<VolumeDto>(manga, 'volumes', options);

          if (volumes.length) return volumes.map((volume) => toVolumeChapter(volume, manga, base));
        }

        const chapters = (await fetchAllPages<ChapterDto>(manga, 'chapters', options)).map((chapter) => toChapter(chapter, manga, base));

        return preferences.mergeChapters === true ? mergeChapters(chapters, preferences.preferOfficial === true) : chapters;
      };

      return {
        upstreamIdentity: mangaFireIdentity(SITE),
        async getPopularManga(page, options = {}) {
          positivePage(page);

          return mangaList(listParams('views_30d', page), page, options);
        },
        async getLatestUpdates(page, options = {}) {
          positivePage(page);

          return mangaList(listParams('chapter_updated_at', page), page, options);
        },
        async getSearchManga(input, options = {}) {
          const page = positivePage(input.page);
          const values = resolveFilters(filters, (input.filters ?? {}) as Record<string, JsonValue>);
          const author = typeof values.author === 'string' ? values.author.trim() : '';
          let tag: AuthorTag | null = null;

          if (author) {
            tag = await authorTag(author, options);

            // Upstream answers an author with no tag as a page without results.
            if (tag === null) return { items: [], page, hasNextPage: false };
          }

          const query = input.query?.trim() ?? '';
          const params: Params = [
            ...(query ? [['keyword', query] as [string, string]] : []),
            ['languages[]', langCode],
            ['page', String(page)],
            ['limit', LIMIT],
            ...(tag ? [[tag.param, tag.id] as [string, string]] : []),
            ...filterParams(values),
          ];

          return mangaList(params, page, options);
        },
        async getFilters() {
          return structuredClone(filters);
        },
        async getPreferences() {
          return structuredClone(PREFERENCES);
        },
        async getMangaUpdate(input, options = {}) {
          check(input.manga);
          const hid = hidOf(input.manga);
          const [details, chapters] = await Promise.all([
            input.fetchDetails
              ? api<{ data?: MangaDetailsDto }>(`/api/v2/titles/${hid}`, [], options, workPage(input.manga)).then((value) => {
                  if (typeof value?.data !== 'object' || value.data === null) throw invalid('MangaFire title response has no data');

                  return toMangaDetails(value.data, manifest.id, SITE);
                })
              : Promise.resolve(input.manga),
            input.fetchChapters ? fetchChapters(input.manga, options) : Promise.resolve(input.chapters),
          ]);

          return { manga: details, ...(chapters ? { chapters } : {}) };
        },
        async getPageList(chapter, options = {}): Promise<Page[]> {
          check(chapter);
          const volume = VOLUME_REFERENCE.exec(chapter.id)?.[1];

          // Upstream "Refresh manga": IDs of earlier API generations name chapters the site no longer serves.
          if (chapter.metadata?.api !== REFERENCE_API || (!volume && !API_ID.test(chapter.id))) {
            throw new SourceError('INVALID_ARGUMENT', 'MangaFire chapter reference is outdated; refresh the work');
          }

          const pageUrl = HID.test(chapter.mangaId) ? `${SITE}${titlePath(chapter.mangaId)}` : `${SITE}/`;
          const path = volume ? `/api/v2/volumes/${volume}` : `/api/v2/chapters/${chapter.id}`;
          const response = await api<PagesResponse>(path, [], options, pageUrl);
          const pages = response?.data?.pages?.items;

          if (!Array.isArray(pages)) throw invalid('MangaFire page response has no page list');
          if (!pages.length) throw invalid('MangaFire returned no chapter images');

          return pages.map((page, index) => ({
            sourceId: manifest.id,
            id: `${chapter.id}:${index}`,
            chapterId: chapter.id,
            index,
            url: chapter.url,
            imageUrl: sourceIdText(page?.url, 'image URL'),
            metadata: {},
          }));
        },
        async getImage(page, options) {
          check(page);

          return fetchImage(context, page, options, async (reference) => {
            const url = new URL(sourceIdText(reference.imageUrl, 'image URL'));

            if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
              throw new SourceError('INVALID_ARGUMENT', 'MangaFire image URL is invalid');
            }

            return { url: url.href, headers: { Referer: `${SITE}/`, Accept: 'image/avif,image/webp,image/*' } };
          });
        },
      };
    })(context);
  };
