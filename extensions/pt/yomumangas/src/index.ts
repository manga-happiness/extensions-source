import { manifest } from './manifest.js';
import { createYomuMangasSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createYomuMangasSource(manifest);
