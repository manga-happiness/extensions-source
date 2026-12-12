import { manifest } from './manifest.js';
import { createNoxMangaSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createNoxMangaSource(manifest);
