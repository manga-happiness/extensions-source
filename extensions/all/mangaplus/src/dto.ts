// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangaplus/src/eu/kanade/tachiyomi/extension/all/mangaplus/Dto.kt
// at 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: kotlinx protobuf classes replaced by explicit TypeScript decoders over the same field numbers;
// IDs stay text, absent optional messages are reported instead of dereferenced; the chapter thumbnail (field 5)
// is kept without its aspect ratio.
import { LANGUAGE_ENGLISH, LANGUAGE_SPANISH } from './languages.js';
import { ProtoMessage } from './protobuf.js';

export interface Popup {
  subject: string;
  body: string;
}

export interface TagName {
  name: string;
  slug: string;
}

export interface Title {
  titleId: number;
  name: string;
  author?: string;
  portraitImageUrl: string;
  language: number;
}

export interface UpdatedTitle {
  latestChapters: Title[];
  updatedAt: number;
}

export interface AllTitlesV3Entry {
  title: Title;
  genres: TagName[];
}

export interface Chapter {
  chapterId: number;
  name: string;
  subTitle?: string;
  startTimeStamp: number;
  thumbnailUrl?: string;
}

export interface TitleDetailView {
  title: Title;
  overview: string;
  viewingPeriodDescription: string;
  nonAppearanceInfo: string;
  chapters: Chapter[];
  genreList: TagName[];
  releaseSchedule: number;
  labelId: number;
}

export interface MangaPage {
  imageUrl: string;
  encryptionKey?: string;
}

export interface MangaViewer {
  pages: MangaPage[];
  titleId?: number;
  viewToken?: string;
}

/** Decoded `MangaPlusResponse`; `success` stays lazy so each endpoint reads only its view. */
export interface MangaPlusResponse {
  success?: ProtoMessage;
  popup(languageCode: number): Popup | undefined;
}

const text = (message: ProtoMessage, number: number) => message.string(number) ?? '';
const tag = (message: ProtoMessage): TagName => ({ name: text(message, 1), slug: text(message, 2) });
const popup = (message: ProtoMessage | undefined): Popup | undefined =>
  message ? { subject: text(message, 1), body: text(message, 2) } : undefined;

export function decodeResponse(bytes: Uint8Array): MangaPlusResponse {
  const root = ProtoMessage.decode(bytes);
  const success = root.message(1);
  const error = root.message(2);

  return {
    ...(success ? { success } : {}),
    popup(languageCode) {
      if (!error) return undefined;
      const english = popup(error.message(2));

      return languageCode === LANGUAGE_SPANISH ? (popup(error.message(3)) ?? english) : english;
    },
  };
}

export function decodeTitle(message: ProtoMessage): Title {
  const author = message.string(3);

  return {
    titleId: message.int32(1) ?? 0,
    name: text(message, 2),
    ...(author !== undefined ? { author } : {}),
    portraitImageUrl: text(message, 4),
    language: message.int32(7) ?? LANGUAGE_ENGLISH,
  };
}

/** `SuccessResult.titleRankingView(37).rankedTitles(3).titles(2)`. */
export function rankingTitles(success: ProtoMessage): Title[] | undefined {
  return success
    .message(37)
    ?.messages(3)
    .flatMap((ranked) => ranked.messages(2).map(decodeTitle));
}

/** `SuccessResult.webHomeView(38)`: groups(2).titles(2) plus featured(7).title(2). */
export function webHomeTitles(success: ProtoMessage): UpdatedTitle[] | undefined {
  const view = success.message(38);

  if (!view) return undefined;
  const updated = (message: ProtoMessage): UpdatedTitle => ({
    latestChapters: message.messages(3).flatMap((latest) => {
      const title = latest.message(1);

      return title ? [decodeTitle(title)] : [];
    }),
    updatedAt: message.int32(6) ?? 0,
  });
  const featured = view.message(7)?.message(2);

  return [...view.messages(2).flatMap((group) => group.messages(2).map(updated)), ...(featured ? [updated(featured)] : [])];
}

/** `SuccessResult.allTitlesView(25).allTitlesGroup(1).titles(2)`. */
export function allTitlesV2(success: ProtoMessage): Title[] | undefined {
  return success
    .message(25)
    ?.messages(1)
    .flatMap((group) => group.messages(2).map(decodeTitle));
}

/** `SuccessResult.allTitlesViewV3(35)`: tags(2) and titles(3). */
export function allTitlesV3(success: ProtoMessage): { tags: TagName[]; titles: AllTitlesV3Entry[] } | undefined {
  const view = success.message(35);

  if (!view) return undefined;

  return {
    tags: view.messages(2).map(tag),
    titles: view.messages(3).flatMap((entry) => {
      const title = entry.message(2);

      return title ? [{ title: decodeTitle(title), genres: entry.messages(3).map(tag) }] : [];
    }),
  };
}

const chapter = (message: ProtoMessage): Chapter => {
  const subTitle = message.string(4);
  const thumbnailUrl = message.string(5);

  return {
    chapterId: message.int32(2) ?? 0,
    name: text(message, 3),
    ...(subTitle !== undefined ? { subTitle } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    startTimeStamp: message.int32(6) ?? 0,
  };
};

/** `SuccessResult.titleDetailView(8)`. */
export function titleDetail(success: ProtoMessage): TitleDetailView | undefined {
  const view = success.message(8);
  const title = view?.message(1);

  if (!view || !title) return undefined;

  return {
    title: decodeTitle(title),
    overview: text(view, 3),
    viewingPeriodDescription: text(view, 7),
    nonAppearanceInfo: text(view, 8),
    chapters: view.messages(28).flatMap((group) => [...group.messages(2).map(chapter), ...group.messages(4).map(chapter)]),
    genreList: view.messages(31).map(tag),
    releaseSchedule: view.message(32)?.int32(1) ?? 0,
    labelId: view.message(39)?.int32(1) ?? -1,
  };
}

/** `SuccessResult.mangaViewer(10)`. */
export function mangaViewer(success: ProtoMessage): MangaViewer | undefined {
  const view = success.message(10);

  if (!view) return undefined;
  const titleId = view.int32(9);
  const viewToken = view.string(19);

  return {
    pages: view.messages(1).flatMap((entry) => {
      const page = entry.message(1);

      if (!page) return [];
      const encryptionKey = page.string(5);

      return [{ imageUrl: text(page, 1), ...(encryptionKey !== undefined ? { encryptionKey } : {}) }];
    }),
    ...(titleId !== undefined ? { titleId } : {}),
    ...(viewToken !== undefined ? { viewToken } : {}),
  };
}

export const MAGAZINES: Readonly<Record<number, string>> = {
  1: 'Weekly Shounen Jump',
  2: 'Jump SQ.',
  3: 'V Jump',
  4: 'Weekly Young Jump',
  5: 'Shounen Jump+',
  8: 'MANGA Plus Creators',
  9: 'Manga Mee',
  12: 'Tonari no Young Jump',
  16: 'Saikyou Jump',
  19: 'Shounen Jump GIGA',
  20: 'Ultra Jump',
  21: 'Dash X Comic',
  23: 'Bessatsu Margaret',
  24: 'Young Jump+',
};
