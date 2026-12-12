import { manifest } from './manifest.js';
import { createImperioDaBritanniaSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createImperioDaBritanniaSource(manifest);
