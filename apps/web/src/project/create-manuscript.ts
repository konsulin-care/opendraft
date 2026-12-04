import { addManuscript } from '@opendraft/manuscript';
import type { ProjectRegistry, WorkspaceAdapter } from '@opendraft/workspace';
import { parse, parseDocument } from 'yaml';
import { OPENDRAFT_CONFIG_PATH } from './scaffold';
import { toManuscriptId } from './slugify';

/** Wiring needed to create a manuscript in a project. */
export interface CreateManuscriptDeps {
  /** Workspace holding the project's files. */
  workspace: WorkspaceAdapter;
  /** Registry that stores the manuscript display name. */
  registry: Pick<ProjectRegistry, 'setManuscriptDisplayName'>;
  /** Id of the project that receives the manuscript. */
  projectId: string;
}

/**
 * Read the manuscript ids listed in `opendraft.yml`.
 *
 * @param workspace - Workspace holding the project.
 * @returns Ids from the config's `manuscripts[]` entries, in config order.
 */
async function listedIds(workspace: WorkspaceAdapter): Promise<Set<string>> {
  const raw = await workspace.readFile(OPENDRAFT_CONFIG_PATH);
  if (raw === null) return new Set();

  let config: unknown;
  try {
    config = parse(raw);
  } catch {
    return new Set();
  }
  if (typeof config !== 'object' || config === null) return new Set();
  const manuscripts = (config as { manuscripts?: unknown }).manuscripts;
  if (!Array.isArray(manuscripts)) return new Set();

  const ids = new Set<string>();
  for (const entry of manuscripts) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id } = entry as { id?: unknown };
    if (typeof id === 'string') ids.add(id);
  }
  return ids;
}

/**
 * Check whether a manuscript directory already holds files.
 *
 * @param paths - All repo-relative paths in the workspace.
 * @param id - Candidate manuscript id.
 * @returns True when at least one file lives under `manuscripts/<id>/`.
 */
function directoryHasFiles(paths: string[], id: string): boolean {
  const prefix = `manuscripts/${id}/`;
  return paths.some((path) => path.startsWith(prefix));
}

/**
 * Resolve a free manuscript id by appending `-2`, `-3`, ... while the id is
 * listed in `opendraft.yml` or its directory already holds files.
 *
 * @param base - Slug derived from the title.
 * @param listed - Ids already registered in the config.
 * @param paths - All repo-relative paths in the workspace.
 * @returns The first unused id.
 */
function uniqueId(base: string, listed: Set<string>, paths: string[]): string {
  let candidate = base;
  let suffix = 2;
  while (listed.has(candidate) || directoryHasFiles(paths, candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

/**
 * Write the display title into `manuscripts/<id>/_frontmatter.yml`,
 * preserving every other key and the file's comments.
 *
 * @param workspace - Workspace to mutate.
 * @param id - Manuscript id whose frontmatter is updated.
 * @param title - User-facing title to store.
 */
async function writeFrontmatterTitle(
  workspace: WorkspaceAdapter,
  id: string,
  title: string,
): Promise<void> {
  const path = `manuscripts/${id}/_frontmatter.yml`;
  const raw = await workspace.readFile(path);
  const doc = raw === null ? parseDocument('{}') : parseDocument(raw);
  doc.set('title', title);
  await workspace.writeFile(path, doc.toString());
}

/**
 * Create a manuscript from a user-entered title.
 *
 * Trims the title and rejects it when empty. The id is derived with
 * `toManuscriptId`, de-duplicated with a numeric suffix when the id is
 * already listed in `opendraft.yml` or its directory already holds files,
 * then registered via `addManuscript`. The title is written into the new
 * manuscript's `_frontmatter.yml` and stored as its registry display name.
 *
 * @param deps - Workspace, registry and project id.
 * @param title - User-facing manuscript title, e.g. "My Second Paper".
 * @returns The id of the created manuscript.
 */
export async function createManuscriptFromTitle(
  deps: CreateManuscriptDeps,
  title: string,
): Promise<string> {
  const displayName = title.trim();
  if (displayName === '') {
    throw new Error('Manuscript title cannot be empty');
  }

  const listed = await listedIds(deps.workspace);
  const paths = await deps.workspace.listAll();
  const id = uniqueId(toManuscriptId(displayName), listed, paths);

  await addManuscript(deps.workspace, id);
  await writeFrontmatterTitle(deps.workspace, id, displayName);
  await deps.registry.setManuscriptDisplayName(deps.projectId, id, displayName);
  return id;
}
