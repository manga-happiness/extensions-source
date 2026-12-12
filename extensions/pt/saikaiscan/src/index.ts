import { manifest } from './manifest.js';
import { createSaikaiScanSource } from './source.js';

export { manifest } from './manifest.js';
export const createSource = createSaikaiScanSource(manifest);
