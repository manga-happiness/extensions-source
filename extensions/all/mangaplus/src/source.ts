// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi MangaPlus.kt, Dto.kt and Filters.kt (src/all/mangaplus) at
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript per-language factories, explicit protobuf decoding, typed errors for
// API popups and missing views, private acquisition references for view tokens/image keys with
// explicit re-resolution, streaming XOR image decryption, selective update flags, shared context quotas
// and a public comments URL per chapter.
import { createDefaultContext, defineSource, positivePage, resolvePreferences, SourceError } from '@manga-happiness/extractor-sdk';
import type {
  Chapter as SdkChapter,
  FilterDefinition,
  JsonObject,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  PreferenceDefinition,
  SourceContext,
  SourceFactory,
} from '@manga-happiness/extractor-sdk';
import { allTitlesV2, allTitlesV3, decodeResponse, MAGAZINES, mangaViewer, rankingTitles, titleDetail, webHomeTitles } from './dto.js';
import type { Chapter, MangaPlusResponse, TagName, Title, TitleDetailView } from './dto.js';
import { decodeHexKey, decryptedImage } from './images.js';
import type { MangaPlusLanguage } from './languages.js';
import { mangaPlusIdentity } from './identity.js';
import { manifestFor } from './manifest.js';
import type { ProtoMessage } from './protobuf.js';

export const API_URL = 'https://jumpg-webapi.tokyo-cdn.com/api';
export const SITE = 'https://mangaplus.shueisha.co.jp';
const API_HOST = new URL(API_URL).host;
const SITE_HOST = new URL(SITE).host;
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const FILTER_TTL_MS = 300000;
const NOT_FOUND_SUBJECT = 'Not Found';
const TYPES = [
  { value: 'serializing', label: 'Serializing' },
  { value: 'completed', label: 'Completed' },
  { value: 'one-shot', label: 'One-shot' },
] as const;
const DEFAULT_TYPE = 'serializing';
const QUALITIES = ['low', 'high', 'super_high'] as const;
const HIATUS = /on (a )?hiatus|suspendid|suspendu/i;

interface ViewerReference extends JsonObject {
  chapterId: string;
  quality: string;
  split: boolean;
  viewToken: string;
  images: Array<{ url: string; key: string | null }>;
}

function preferencesFor(language: MangaPlusLanguage): PreferenceDefinition[] {
  const labels = language.labels;

  return [
    {
      id: 'imageResolution',
      label: labels.imageQuality,
      type: 'select',
      defaultValue: 'super_high',
      choices: [
        { value: 'low', label: labels.imageQualityLow },
        { value: 'high', label: labels.imageQualityMedium },
        { value: 'super_high', label: labels.imageQualityHigh },
      ],
    },
    {
      id: 'splitImage',
      label: labels.splitDoublePages,
      description: labels.splitDoublePagesSummary,
      type: 'boolean',
      defaultValue: true,
    },
    {
      id: 'subtitleOnly',
      label: labels.subtitleOnly,
      description: labels.subtitleOnlySummary,
      type: 'boolean',
      defaultValue: false,
    },
  ];
}

async function readBounded(response: Response, url: string): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  if (!reader) throw new SourceError('INVALID_RESPONSE', 'MANGA Plus returned an empty response', { url });

  try {
    for (;;) {
      const chunk = await reader.read();

      if (chunk.done) break;
      size += chunk.value.byteLength;

      if (size > MAX_RESPONSE_BYTES) throw new SourceError('INVALID_RESPONSE', 'MANGA Plus response is too large', { url });
      chunks.push(chunk.value);
    }
  } catch (error) {
    await reader.cancel(error).catch(() => {});

    throw error;
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

export function createMangaPlusSource(language: MangaPlusLanguage): SourceFactory {
  const manifest = manifestFor(language);
  const preferences = preferencesFor(language);

  return (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const policies = provided.httpPolicies!;
    const api = policies.limit(provided.http, provided.clock, { requestsPerSecond: 1, hosts: [API_HOST] });
    const context: SourceContext = {
      ...provided,
      http: policies.limit(api, provided.clock, { requestsPerSecond: 2, hosts: [SITE_HOST] }),
    };
    // Upstream sends one random SESSION-TOKEN per source instance to the API host only.
    const sessionToken = crypto.randomUUID();

    return defineSource(manifest, (context) => {
      const settings = resolvePreferences(preferences, context.preferences);
      const quality = String(settings.imageResolution);
      const split = settings.splitImage === true;
      const subtitleOnly = settings.subtitleOnly === true;
      let tags: TagName[] | undefined;
      let tagsLoadedAt = 0;

      const request = async (url: string, options: OperationOptions = {}): Promise<MangaPlusResponse> => {
        const response = await context.http.request({
          url,
          headers: { Accept: '*/*', Referer: `${SITE}/`, Origin: SITE, 'SESSION-TOKEN': sessionToken },
          ...(options.signal ? { signal: options.signal } : {}),
        });

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', 'MANGA Plus API request failed', { url, status: response.status });
        }

        const bytes = await readBounded(response, url);
        const head = new TextDecoder().decode(bytes.subarray(0, 8192));

        if (!bytes.length || /^\s*</.test(head)) {
          throw new SourceError(
            /cf-chl-|challenge-platform|just a moment|cloudflare/i.test(head) ? 'CHALLENGE' : 'INVALID_RESPONSE',
            'MANGA Plus did not return protobuf',
            { url, status: response.status },
          );
        }

        return decodeResponse(bytes);
      };
      const success = (result: MangaPlusResponse, url: string, notFound?: string): ProtoMessage => {
        if (result.success) return result.success;
        const popup = result.popup(language.internalCode);

        throw new SourceError(
          'INVALID_RESPONSE',
          popup?.subject === NOT_FOUND_SUBJECT && notFound ? notFound : popup?.body || 'MANGA Plus returned an unknown error',
          { url, ...(popup ? { subject: popup.subject, body: popup.body } : {}) },
        );
      };
      const view = <T>(value: T | undefined, url: string): T => {
        if (value === undefined) throw new SourceError('INVALID_RESPONSE', 'MANGA Plus response changed', { url });

        return value;
      };
      const query = (path: string, parameters: Record<string, string>) => `${API_URL}${path}?${new URLSearchParams(parameters)}`;
      const filterByLanguage = (titles: Title[]): Title[] => {
        const seen = new Set<number>();

        return titles.filter((title) => {
          if (title.titleId === 0 || title.language !== language.internalCode || seen.has(title.titleId)) return false;
          seen.add(title.titleId);

          return true;
        });
      };
      const manga = (title: Title): Manga => {
        const id = String(title.titleId);
        const authors = title.author
          ?.split(' / ')
          .map((value) => value.trim())
          .filter(Boolean);

        return {
          sourceId: manifest.id,
          id,
          title: title.name,
          url: `${SITE}/titles/${id}`,
          metadata: { titleId: id },
          ...(authors?.length ? { authors, artists: [...authors] } : {}),
          ...(title.portraitImageUrl ? { coverUrl: title.portraitImageUrl } : {}),
        };
      };
      const page = (items: Title[], number: number): MangasPage => ({ items: items.map(manga), page: number, hasNextPage: false });
      const allV3Url = (type: string) => query('/title_list/all_v3', { type, lang: language.internalName, clang: language.internalName });
      const loadTags = async (options?: OperationOptions): Promise<TagName[]> => {
        if (tags && context.clock.now() - tagsLoadedAt < FILTER_TTL_MS) return tags;
        const url = allV3Url(DEFAULT_TYPE);

        tags = view(allTitlesV3(success(await request(url, options), url)), url).tags.filter((tag) => tag.name && tag.slug);
        tagsLoadedAt = context.clock.now();

        return tags;
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const details = async (titleId: string, options?: OperationOptions): Promise<TitleDetailView> => {
        if (!/^\d+$/.test(titleId)) throw new SourceError('INVALID_ARGUMENT', 'MANGA Plus title ID must be numeric text');
        const url = query('/title_detailV3', { title_id: titleId, clang: language.internalName });
        const detail = view(
          titleDetail(success(await request(url, options), url, 'This title was removed from the MANGA Plus catalogue.')),
          url,
        );

        if (detail.title.language !== language.internalCode) {
          throw new SourceError('INVALID_RESPONSE', 'Title not available in this language.', { titleId, language: language.language });
        }

        return detail;
      };
      const chapter = (dto: Chapter, mangaId: string): SdkChapter => {
        const id = String(dto.chapterId);
        const number = dto.name.includes('#') ? dto.name.slice(dto.name.indexOf('#') + 1).trim() : '';
        const result: SdkChapter = {
          sourceId: manifest.id,
          id,
          mangaId,
          name: subtitleOnly && dto.subTitle !== undefined ? dto.subTitle : `${dto.name} - ${dto.subTitle}`,
          url: `${SITE}/viewer/${id}`,
          commentsUrl: `${SITE}/comments/${id}`,
          metadata: { chapterId: id },
          scanlator: 'MANGA Plus',
        };

        if (/^\d+(?:\.\d+)?$/.test(number)) result.number = number.replace(/^0+(?=\d)/, '');
        if (dto.startTimeStamp > 0) result.uploadedAt = new Date(dto.startTimeStamp * 1000).toISOString();
        if (dto.thumbnailUrl) result.thumbnailUrl = dto.thumbnailUrl;

        return result;
      };
      const resolveViewer = async (
        chapterId: string,
        viewerQuality: string,
        viewerSplit: boolean,
        options?: OperationOptions,
      ): Promise<{ id: string; value: ViewerReference }> => {
        if (!/^\d+$/.test(chapterId)) throw new SourceError('INVALID_ARGUMENT', 'MANGA Plus chapter ID must be numeric text');
        const url = query('/manga_viewer_v3', {
          chapter_id: chapterId,
          split: viewerSplit ? 'yes' : 'no',
          img_quality: viewerQuality,
          clang: language.internalName,
        });
        const viewer = view(mangaViewer(success(await request(url, options), url, 'The chapter reading period has expired.')), url);

        if (!viewer.pages.length) throw new SourceError('INVALID_RESPONSE', 'MANGA Plus returned no chapter images', { url });
        const value: ViewerReference = {
          chapterId,
          quality: viewerQuality,
          split: viewerSplit,
          viewToken: viewer.viewToken ?? '',
          images: viewer.pages.map((image) => {
            const target = new URL(image.imageUrl);

            if (target.protocol !== 'https:' || target.username || target.password) {
              throw new SourceError('INVALID_RESPONSE', 'MANGA Plus returned an invalid image URL');
            }

            if (image.encryptionKey) decodeHexKey(image.encryptionKey);

            return { url: target.href, key: image.encryptionKey || null };
          }),
        };

        return { id: context.references!.put(value), value };
      };
      const privateViewer = (page: Page): ViewerReference | undefined => {
        const ref = page.metadata.acquisitionRef;
        const value = typeof ref === 'string' ? context.references?.get(ref) : undefined;

        if (value === undefined) return undefined;
        const viewer = value as ViewerReference;

        return viewer.chapterId === page.chapterId && viewer.quality === page.metadata.quality && viewer.split === page.metadata.split
          ? viewer
          : undefined;
      };

      return {
        upstreamIdentity: mangaPlusIdentity(),
        async getPopularManga(number, options) {
          positivePage(number);
          const url = query('/title_list/rankingV2', { lang: language.internalName, type: 'hottest', clang: language.internalName });

          return page(filterByLanguage(view(rankingTitles(success(await request(url, options), url)), url)), number);
        },
        async getLatestUpdates(number, options) {
          positivePage(number);
          const url = query('/web/web_homeV4', { lang: language.internalName, clang: language.internalName });
          const entries = view(webHomeTitles(success(await request(url, options), url)), url);

          return page(
            filterByLanguage([...entries].sort((a, b) => b.updatedAt - a.updatedAt).flatMap((entry) => entry.latestChapters)),
            number,
          );
        },
        async getSearchManga(input, options) {
          const number = positivePage(input.page);
          const text = input.query?.trim() ?? '';
          const type = input.filters?.type ?? DEFAULT_TYPE;
          const genre = input.filters?.genre ?? '';

          if (typeof type !== 'string' || !TYPES.some((choice) => choice.value === type)) {
            throw new SourceError('INVALID_FILTER', 'Invalid setting: type', { key: 'type' });
          }

          if (typeof genre !== 'string') throw new SourceError('INVALID_FILTER', 'Invalid setting: genre', { key: 'genre' });
          // allV2 returns every title, while all_v3 is restricted by type (serializing, completed, one-shot).
          let titles: Title[];

          if (text && !genre && type === DEFAULT_TYPE) {
            const url = `${API_URL}/title_list/allV2`;

            titles = filterByLanguage(view(allTitlesV2(success(await request(url, options), url)), url));
          } else {
            const url = allV3Url(type);
            const result = view(allTitlesV3(success(await request(url, options), url)), url);

            titles = filterByLanguage(
              result.titles.filter((entry) => !genre || entry.genres.some((tag) => tag.slug === genre)).map((entry) => entry.title),
            );
          }

          const needle = text.toLowerCase();

          return {
            ...page(
              needle
                ? titles.filter((title) => title.name.toLowerCase().includes(needle) || (title.author ?? '').toLowerCase().includes(needle))
                : titles,
              number,
            ),
            metadata: { type, ...(genre ? { genre } : {}) },
          };
        },
        async getFilters(options): Promise<FilterDefinition[]> {
          const genres = await loadTags(options);

          return [
            { id: 'type', label: 'Status', type: 'select', defaultValue: DEFAULT_TYPE, choices: TYPES.map((choice) => ({ ...choice })) },
            ...(genres.length
              ? [
                  {
                    id: 'genre',
                    label: 'Genre',
                    type: 'select' as const,
                    dynamic: true,
                    defaultValue: '',
                    choices: [{ value: '', label: 'All' }, ...genres.map((tag) => ({ value: tag.slug, label: tag.name }))],
                  },
                ]
              : []),
          ];
        },
        async getPreferences() {
          return structuredClone(preferences);
        },
        async getMangaUpdate(input, options) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const detail = await details(input.manga.id, options);
          let updated = input.manga;

          if (input.fetchDetails) {
            const magazine = MAGAZINES[detail.labelId];
            const description = [detail.overview, detail.viewingPeriodDescription].filter(Boolean).join('\n\n');
            const status =
              detail.releaseSchedule === 8 || detail.releaseSchedule === 9
                ? 'completed'
                : detail.releaseSchedule === 10 || HIATUS.test(detail.nonAppearanceInfo)
                  ? 'hiatus'
                  : 'ongoing';

            updated = {
              ...manga(detail.title),
              genres: [...detail.genreList.map((tag) => tag.name), ...(magazine ? [magazine] : [])].filter(Boolean),
              status,
              ...(description ? { description } : {}),
            };
          }

          return {
            manga: updated,
            ...(input.fetchChapters
              ? {
                  chapters: detail.chapters
                    .filter((value) => value.subTitle !== undefined)
                    .map((value) => chapter(value, input.manga.id))
                    .reverse(),
                }
              : {}),
          };
        },
        async getPageList(reference, options): Promise<Page[]> {
          check(reference);
          const { id, value } = await resolveViewer(reference.id, quality, split, options);

          return value.images.map((_, index) => ({
            sourceId: manifest.id,
            id: `${reference.id}:${index}`,
            chapterId: reference.id,
            index,
            url: `${SITE}/viewer/${reference.id}`,
            metadata: { chapterId: reference.id, quality, split, acquisitionRef: id },
          }));
        },
        async getImage(reference, options) {
          check(reference);
          options?.signal?.throwIfAborted();

          if (
            reference.metadata.chapterId !== reference.chapterId ||
            typeof reference.metadata.quality !== 'string' ||
            !QUALITIES.includes(reference.metadata.quality as (typeof QUALITIES)[number]) ||
            typeof reference.metadata.split !== 'boolean' ||
            !Number.isSafeInteger(reference.index) ||
            reference.index < 0
          ) {
            throw new SourceError('INVALID_ARGUMENT', 'Image reference does not match a MANGA Plus chapter page');
          }

          // View tokens and image keys are private and short-lived; re-resolve the chapter explicitly when they expire.
          const viewer =
            privateViewer(reference) ??
            (await resolveViewer(reference.chapterId, reference.metadata.quality, reference.metadata.split, options)).value;
          const image = viewer.images[reference.index];

          if (!image) throw new SourceError('INVALID_ARGUMENT', 'MANGA Plus page is no longer part of this chapter');
          const response = await context.http.request({
            url: image.url,
            headers: {
              Accept: 'image/*',
              Referer: `${SITE}/`,
              ...(viewer.viewToken ? { 'Plus-Vw-Token': viewer.viewToken } : {}),
            },
            ...(options?.signal ? { signal: options.signal } : {}),
          });

          return decryptedImage(response, image.key ? decodeHexKey(image.key) : undefined, image.url);
        },
      };
    })(context);
  };
}
