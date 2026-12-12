import { manifest } from './manifest.js';
import { createLycanToonsSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createLycanToonsSource(manifest);
