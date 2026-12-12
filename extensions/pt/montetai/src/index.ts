import { manifest } from './manifest.js';
import { createMonteTaiSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createMonteTaiSource(manifest);
