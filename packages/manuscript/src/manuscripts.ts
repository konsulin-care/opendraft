/**
 * Manuscript registration: create the starter files for a new manuscript
 * and append it to `opendraft.yml`.
 *
 * `addManuscript` validates the id, rejects duplicates against the
 * existing `opendraft.yml` manuscript list without writing anything, then
 * writes the starter document set under `manuscripts/<id>/` and appends
 * `{ id, path }` to the config, preserving the protocol block and any
 * other existing entries.
 */
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { MANUSCRIPT_ID_PATTERN } from '@opendraft/schema';
import { parse, stringify } from 'yaml';
import { OPENDRAFT_CONFIG_PATH } from './scaffold.js';
import { starterManuscriptFiles, todayIsoDate } from './templates.js';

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
 * Assert that `id` is a valid, unlisted manuscript id.
 *
 * @param id - Manuscript id to validate.
 * @param listed - Parsed `manuscripts` list from `opendraft.yml`.
 * @throws If the id is malformed or already listed.
 */
function assertRegistrable(id: string, listed: unknown[]): void {
  if (!MANUSCRIPT_ID_PATTERN.test(id)) {
    throw new Error(
      `Invalid manuscript id "${id}": must be lowercase alphanumeric with hyphens.`,
    );
  }

  const duplicate = listed.some((entry) => {
    const entryId = toRecord(entry).id;
    return typeof entryId === 'string' && entryId === id;
  });
  if (duplicate) {
    throw new Error(`Manuscript "${id}" is already listed in ${OPENDRAFT_CONFIG_PATH}.`);
  }
}

/**
 * Create a new manuscript and register it in `opendraft.yml`.
 *
 * Writes the starter document set (`article.qmd`, `_author.yml`,
 * `_abstract.yml`, `_frontmatter.yml`) under `manuscripts/<id>/` and
 * appends `{ id, path }` to the `manuscripts` list of `opendraft.yml`,
 * keeping every existing entry and the protocol block. The id must be
 * lowercase alphanumeric with hyphens; an id already listed in the config
 * is rejected. Both rejections happen before any file is written.
 *
 * @param ws - Workspace adapter to write into (in-place).
 * @param id - Manuscript id and directory name (lowercase alphanumeric + hyphens).
 * @returns Resolves once the starter files and config update are written.
 * @throws If the id is malformed or already listed in `opendraft.yml`.
 */
export async function addManuscript(ws: WorkspaceAdapter, id: string): Promise<void> {
  const raw = await ws.readFile(OPENDRAFT_CONFIG_PATH);
  const config = raw === null ? {} : toRecord(parse(raw));
  const listed = Array.isArray(config.manuscripts) ? config.manuscripts : [];
  assertRegistrable(id, listed);

  const dir = `manuscripts/${id}`;
  for (const [file, content] of Object.entries(starterManuscriptFiles(todayIsoDate()))) {
    await ws.writeFile(`${dir}/${file}`, content);
  }

  await ws.writeFile(
    OPENDRAFT_CONFIG_PATH,
    stringify({ ...config, manuscripts: [...listed, { id, path: dir }] }),
  );
}

/**
 * Register an existing manuscript folder in `opendraft.yml`.
 *
 * Appends `{ id, path: "manuscripts/<id>" }` to the `manuscripts` list of
 * `opendraft.yml` without writing any manuscript files, keeping every
 * existing entry and the protocol block. The id must be lowercase
 * alphanumeric with hyphens, must not already be listed, and
 * `manuscripts/<id>/` must contain at least one file. All rejections happen
 * before any file is written.
 *
 * @param ws - Workspace adapter to mutate (in-place).
 * @param id - Manuscript id of an existing folder (lowercase alphanumeric + hyphens).
 * @returns Resolves once the config update is written.
 * @throws If the id is malformed, already listed, or its folder has no files.
 */
export async function registerManuscript(ws: WorkspaceAdapter, id: string): Promise<void> {
  const raw = await ws.readFile(OPENDRAFT_CONFIG_PATH);
  const config = raw === null ? {} : toRecord(parse(raw));
  const listed = Array.isArray(config.manuscripts) ? config.manuscripts : [];
  assertRegistrable(id, listed);

  const dir = `manuscripts/${id}`;
  const prefix = `${dir}/`;
  const files = await ws.listAll();
  if (!files.some((file) => file.startsWith(prefix))) {
    throw new Error(`Manuscript folder "${dir}" does not exist or is empty.`);
  }

  await ws.writeFile(
    OPENDRAFT_CONFIG_PATH,
    stringify({ ...config, manuscripts: [...listed, { id, path: dir }] }),
  );
}
