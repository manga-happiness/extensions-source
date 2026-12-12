// SPDX-License-Identifier: MIT
// TaoSect categories: WordPress `generos` term IDs; "Todas" is the empty default.
import type { FilterDefinition } from '@manga-happiness/extractor-sdk';

const categories: Array<[label: string, termId: string]> = [
  ['4Koma', '31'],
  ['Ação', '24'],
  ['Adulto', '84'],
  ['Artes Marciais', '21'],
  ['Aventura', '25'],
  ['Comédia', '26'],
  ['Culinária', '66'],
  ['Doujinshi', '78'],
  ['Drama', '22'],
  ['Ecchi', '12'],
  ['Escolar', '30'],
  ['Esporte', '76'],
  ['Fantasia', '23'],
  ['Harém', '29'],
  ['Histórico', '75'],
  ['Horror', '83'],
  ['Isekai', '18'],
  ['Josei', '122'],
  ['Light Novel', '20'],
  ['Manhua', '61'],
  ['Militar', '113'],
  ['Mistério', '124'],
  ['Oneshot', '108'],
  ['Psicológico', '56'],
  ['Romance', '7'],
  ['Sci-fi', '27'],
  ['seine', '125'],
  ['Seinen', '28'],
  ['Shoujo', '55'],
  ['Shounen', '54'],
  ['Slice of life', '19'],
  ['Sobrenatural', '17'],
  ['Tragédia', '57'],
  ['Vida Escolar', '109'],
  ['Webtoon', '62'],
  ['Yuri', '116'],
  ['Zumbi', '123'],
];

export const filters: FilterDefinition[] = [
  {
    id: 'category',
    label: 'Categoria',
    type: 'select',
    defaultValue: '',
    choices: [{ value: '', label: 'Todas' }, ...categories.map(([label, value]) => ({ value, label }))],
  },
];
