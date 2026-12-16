// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara (MadaraBase status words and toStatus),
// f8f1cfa97451f0920ede37d9c9e092fc859abe65; Keiyoushi/Tachiyomi contributors.
// Changes: SDK status values.
import type { Manga } from '@manga-happiness/extractor-sdk';

const COMPLETED = [
  'completed',
  'completo',
  'completado',
  'concluído',
  'concluido',
  'finalizado',
  'achevé',
  'terminé',
  'hoàn thành',
  'مكتملة',
  'مكتمل',
  '已完结',
  'tamamlandı',
  'đã hoàn thành',
  'завершено',
  'tamamlanan',
  'complété',
];
const ONGOING = [
  'ongoing',
  'on going',
  'updating',
  'продолжается',
  'em lançamento',
  'em andamento',
  'en cours',
  'ativo',
  'lançando',
  'đang tiến hành',
  'còn nữa',
  'devam ediyor',
  'in corso',
  'in arrivo',
  'مستمرة',
  'مستمر',
  'en curso',
  'emision',
  'curso',
  'en marcha',
  'publicandose',
  'publicándose',
  'en emision',
  'en emisión',
  '连载中',
  'đang làm',
  'em postagem',
  'devam eden',
  'em progresso',
  'atualizações semanais',
  'виходить',
  'đang ra',
];
const HIATUS = [
  'on hold',
  'hiatus',
  'pausado',
  'en espera',
  'durduruldu',
  'beklemede',
  'đang chờ',
  'متوقف',
  'en pause',
  'заморожено',
  'en attente',
  'tạm dừng',
];
const CANCELLED = ['canceled', 'cancelled', 'cancelado', 'iptal edildi', 'đã hủy', 'ملغي', 'abandonné', 'заброшено', 'annulé'];

/** Upstream `toStatus`: the first word list contained in the text, case-insensitively, in this order. */
export function mangaStatus(value: string): NonNullable<Manga['status']> {
  const text = value.toLowerCase();
  const has = (words: string[]) => words.some((word) => text.includes(word));

  if (has(COMPLETED)) return 'completed';
  if (has(ONGOING)) return 'ongoing';
  if (has(HIATUS)) return 'hiatus';
  if (has(CANCELLED)) return 'cancelled';

  return 'unknown';
}
