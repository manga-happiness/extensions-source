import { manifest } from './manifest.js';
import { createMangaLivreToSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createMangaLivreToSource(manifest);
