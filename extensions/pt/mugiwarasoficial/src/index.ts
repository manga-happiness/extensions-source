import { manifest } from './manifest.js';
import { createMugiwarasOficialSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createMugiwarasOficialSource(manifest);
