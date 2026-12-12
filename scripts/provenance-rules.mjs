import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isMihonSourceId, mihonSourceId } from './import-sources/mihon-id.mjs';

/**
 * Offline checks of a source's Tachiyomi/Mihon identity against its workspace `upstream.json`, the record of the
 * pinned upstream declarations, and against the platforms it depends on (`{ name, path }`, the upstream path each
 * platform adapts). Each check returns error messages; an empty list means it passed.
 */
export function upstreamIdentityErrors(manifest, record, texts, platforms = []) {
  const errors = [];
  const accepted = manifest.acceptedUpstreamSourceIds ?? [];

  for (const id of accepted) if (!isMihonSourceId(id)) errors.push(`${manifest.id}: accepted ID ${id} is not a signed 64-bit decimal`);

  if (new Set(accepted).size !== accepted.length) errors.push(`${manifest.id}: accepted IDs repeat`);

  if (!manifest.upstream) {
    // Original sources may accept IDs of an equivalent extension; their README keeps the evidence.
    for (const id of accepted) if (!texts.readme?.includes(id)) errors.push(`${manifest.id}: README.md must explain accepted ID ${id}`);

    return errors;
  }

  if (!record) return [...errors, `${manifest.id}: the workspace has no upstream.json (run import:index --record)`];
  if (record.path !== manifest.upstream.path) errors.push(`${manifest.id}: upstream.json records ${record.path}`);
  if (record.revision !== manifest.upstream.revision) errors.push(`${manifest.id}: upstream.json is at ${record.revision}`);
  const source = record.sources.find((candidate) => candidate.sourceId === manifest.upstream.sourceId);

  if (!manifest.upstream.sourceId) errors.push(`${manifest.id}: adaptations declare upstream.sourceId`);
  else if (!source) errors.push(`${manifest.id}: upstream.sourceId ${manifest.upstream.sourceId} is not a source of ${record.path}`);
  else if (source.sourceId !== (source.explicitId ?? mihonSourceId(source.name, source.lang, source.versionId))) {
    errors.push(`${manifest.id}: the record of ${record.path} ${source.lang} does not reproduce its ID`);
  }

  if (accepted.includes(manifest.upstream.sourceId)) errors.push(`${manifest.id}: an accepted ID repeats upstream.sourceId`);

  for (const id of accepted) {
    if (!source?.previousIds?.includes(id) && !texts.portNotes?.includes(id)) {
      errors.push(`${manifest.id}: accepted ID ${id} is not an earlier version; PORT_NOTES.md must explain it`);
    }
  }

  if (record.multisrc) {
    if (!platforms.some((platform) => platform.path === record.multisrc)) {
      errors.push(`${manifest.id}: depends on no platform adapting ${record.multisrc}`);
    }

    if (!texts.notices?.includes(record.multisrc + '/')) {
      errors.push(`${manifest.id}: THIRD_PARTY_NOTICES.md must cite ${record.multisrc}/`);
    }

    if (!texts.portNotes?.includes(record.multisrc)) errors.push(`${manifest.id}: PORT_NOTES.md must cite ${record.multisrc}`);
  } else if (platforms.length) errors.push(`${manifest.id}: depends on a platform but ${record.path} uses no multisrc`);

  return errors;
}

/**
 * Stable IDs: every source ID ever published (read from the published index) must still exist, unless it is listed
 * in `retired-sources.json` with a reason. IDs must be unique, and a retired ID never comes back.
 */
export function stableIdErrors(publishedIds, currentIds, retired) {
  const errors = [];
  const current = new Set(currentIds);

  for (const id of currentIds.filter((value, index) => currentIds.indexOf(value) !== index)) errors.push(`${id}: duplicate source ID`);

  for (const id of publishedIds) {
    if (!current.has(id) && !retired[id]) errors.push(`${id}: a published source ID disappeared; restore it or retire it with a reason`);
  }

  for (const [id, reason] of Object.entries(retired)) {
    if (current.has(id)) errors.push(`${id}: a retired source ID is in use again`);
    if (typeof reason !== 'string' || !reason.trim()) errors.push(`${id}: a retired source ID needs a reason`);
  }

  return errors;
}

/** Files of a workspace's `src/` that still carry the scaffold's `PORT_PENDING` marker. */
export async function pendingPortFiles(directory) {
  const pending = [];
  const visit = async (path) => {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const child = resolve(path, entry.name);

      if (entry.isDirectory()) await visit(child);
      else if (entry.name.endsWith('.ts') && (await readFile(child, 'utf8')).includes('PORT_PENDING')) pending.push(child);
    }
  };

  await visit(resolve(directory, 'src'));

  return pending;
}
