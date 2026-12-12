import { manifest } from './manifest.js';
import { createYomuComicsSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createYomuComicsSource(manifest);
