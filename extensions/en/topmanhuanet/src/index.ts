import { manifest } from './manifest.js';
import { createTopManhuaNetSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createTopManhuaNetSource(manifest);
