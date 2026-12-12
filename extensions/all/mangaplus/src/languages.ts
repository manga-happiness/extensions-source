// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangaplus (build.gradle.kts, MangaPlus.kt,
// Dto.kt and assets/i18n) at ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript language table with textual source IDs and the preference strings it uses.

export interface MangaPlusLabels {
  imageQuality: string;
  imageQualityLow: string;
  imageQualityMedium: string;
  imageQualityHigh: string;
  splitDoublePages: string;
  splitDoublePagesSummary: string;
  subtitleOnly: string;
  subtitleOnlySummary: string;
}

export interface MangaPlusLanguage {
  /** Stable textual source ID in this repository. */
  id: string;
  /** Manifest language tag, as declared upstream. */
  language: string;
  /** Tachiyomi/Mihon source ID of the upstream source of this language (MD5 of `manga plus by shueisha/<lang>/1`). */
  upstreamSourceId: string;
  /** `lang`/`clang` query value used by the MANGA Plus API. */
  internalName: string;
  /** Numeric language code carried by MANGA Plus titles. */
  internalCode: number;
  labels: MangaPlusLabels;
}

const english: MangaPlusLabels = {
  imageQuality: 'Image quality',
  imageQualityLow: 'Low',
  imageQualityMedium: 'Medium',
  imageQualityHigh: 'High',
  splitDoublePages: 'Split double pages',
  splitDoublePagesSummary: 'Only a few titles supports disabling this setting.',
  subtitleOnly: 'Show subtitle only',
  subtitleOnlySummary: 'Removes the redundant chapter number from the chapter name.',
};
const portuguese: MangaPlusLabels = {
  ...english,
  imageQuality: 'Qualidade da imagem',
  imageQualityLow: 'Baixa',
  imageQualityMedium: 'Média',
  imageQualityHigh: 'Alta',
  splitDoublePages: 'Dividir as páginas duplas',
  splitDoublePagesSummary: 'Somente poucos títulos suportam a desativação desta configuração.',
};
const vietnamese: MangaPlusLabels = {
  ...english,
  imageQuality: 'Chất lượng ảnh',
  imageQualityLow: 'Thấp',
  imageQualityMedium: 'Vừa',
  imageQualityHigh: 'Cao',
  splitDoublePages: 'Tách trang đôi',
  splitDoublePagesSummary: 'Chỉ một số truyện hỗ trợ không tách trang đôi.',
};

export const LANGUAGE_ENGLISH = 0;
export const LANGUAGE_SPANISH = 1;

export const mangaPlusLanguages: readonly MangaPlusLanguage[] = [
  {
    id: 'en.mangaplus',
    language: 'en',
    upstreamSourceId: '1998944621602463790',
    internalName: 'eng',
    internalCode: LANGUAGE_ENGLISH,
    labels: english,
  },
  {
    id: 'es.mangaplus',
    language: 'es',
    upstreamSourceId: '1286073245950890830',
    internalName: 'esp',
    internalCode: LANGUAGE_SPANISH,
    labels: english,
  },
  { id: 'fr.mangaplus', language: 'fr', upstreamSourceId: '7642759409549978864', internalName: 'fra', internalCode: 2, labels: english },
  { id: 'id.mangaplus', language: 'id', upstreamSourceId: '932564577108614127', internalName: 'ind', internalCode: 3, labels: english },
  {
    id: 'pt.mangaplus',
    language: 'pt-BR',
    upstreamSourceId: '3444662672352788181',
    internalName: 'ptb',
    internalCode: 4,
    labels: portuguese,
  },
  { id: 'ru.mangaplus', language: 'ru', upstreamSourceId: '3520485566708512181', internalName: 'rus', internalCode: 5, labels: english },
  { id: 'th.mangaplus', language: 'th', upstreamSourceId: '6345211913721743017', internalName: 'tha', internalCode: 6, labels: english },
  { id: 'vi.mangaplus', language: 'vi', upstreamSourceId: '4696259977267090434', internalName: 'vie', internalCode: 9, labels: vietnamese },
  { id: 'de.mangaplus', language: 'de', upstreamSourceId: '1893513843840146580', internalName: 'deu', internalCode: 7, labels: english },
];
