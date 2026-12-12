import { manifest } from './manifest.js';
import { createMangaOnlineSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createMangaOnlineSource(manifest);
