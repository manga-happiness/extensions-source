import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { platformWorkspaces, sourceWorkspaces } from './scripts/sources.mjs';

// One vitest run for many workspaces, each its own project. `scripts/check-sources.mjs` writes the
// workspaces of a batch to `.build/vitest-projects.json`; without it every workspace runs.
const listed = new URL('./.build/vitest-projects.json', import.meta.url);
const projects = existsSync(listed) ? JSON.parse(readFileSync(listed, 'utf8')) : [...platformWorkspaces, ...sourceWorkspaces];

export default defineConfig({ test: { projects, passWithNoTests: true } });
