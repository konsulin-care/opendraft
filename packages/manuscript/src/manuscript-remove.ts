/**
 * Manuscript removal: delete a manuscript's folder and drop its entry from
 * `opendraft.yml`.
 *
 * `removeManuscript` validates that the id is listed and not published
 * before touching the workspace, then deletes every file under the entry's
 * `path` and rewrites the config without that entry. The protocol block and
 * all other manuscript entries are preserved.
 */
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { parse, stringify } from 'yaml';
import { OPENDRAFT_CONFIG_PATH } from './scaffold.js';

/**
 * Narrow an arbitrary parsed value to a plain record.
 *
 * @param value - Parsed YAML value.
 * @returns The value as a record, or an empty record for non-objects.
 */
function toRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

/**
 * Read the `path` field of a manuscript config entry.
 *
 * @param entry - Parsed manuscript entry.
 * @param id - Manuscript id used as a fallback directory.
 * @returns The configured path, or `manuscripts/<id>` when absent.
 */
function entryPath(entry: Record<string, unknown>, id: string): string {
  const path = entry.path;
  return typeof path === 'string' && path.length > 0 ? path : `manuscripts/${id}`;
}

/**
 * Remove a manuscript folder and its `opendraft.yml` entry.
 *
 * The id must be listed in `opendraft.yml` and its entry must not carry a
 * `concept-doi` (published manuscripts are immutable). Both rejections
 * happen before any file is written or deleted. Otherwise every file under
 * the entry's `path` is deleted and the config is rewritten without that
 * entry, keeping the protocol block and every other entry.
 *
 * @param ws - Workspace adapter to mutate (in-place).
 * @param id - Manuscript id listed in `opendraft.yml`.
 * @returns Resolves once the files and config update are written.
 * @throws If the id is not listed or the manuscript is published (`concept-doi`).
 */
export async function removeManuscript(ws: WorkspaceAdapter, id: string): Promise<void> {
  const raw = await ws.readFile(OPENDRAFT_CONFIG_PATH);
  const config = raw === null ? {} : toRecord(parse(raw));
  const listed = Array.isArray(config.manuscripts) ? config.manuscripts : [];

  const index = listed.findIndex((entry) => {
    const entryId = toRecord(entry).id;
    return typeof entryId === 'string' && entryId === id;
  });
  if (index === -1) {
    throw new Error(`Manuscript "${id}" is not listed in ${OPENDRAFT_CONFIG_PATH}.`);
  }

  const entry = toRecord(listed[index]);
  if (typeof entry['concept-doi'] === 'string' && entry['concept-doi'].length > 0) {
    throw new Error(
      `Manuscript "${id}" is published (concept-doi) and cannot be removed.`,
    );
  }

  const dir = entryPath(entry, id).replace(/\/+$/, '');
  const prefix = `${dir}/`;
  for (const file of await ws.listAll()) {
    if (file === dir || file.startsWith(prefix)) {
      await ws.deleteFile(file);
    }
  }

  const remaining = listed.filter((_, position) => position !== index);
  await ws.writeFile(
    OPENDRAFT_CONFIG_PATH,
    stringify({ ...config, manuscripts: remaining }),
  );
}
