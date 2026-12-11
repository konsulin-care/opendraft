/**
 * Line-level revision statistics between a base and a current block map.
 *
 * Manuscript blocks are small, so a straightforward longest-common-subsequence
 * table is enough to report how many files and lines a draft revision adds,
 * changes or removes without pulling in a full diff engine.
 */

import { workspaceManager } from '@opendraft/workspace';
import type { ProjectRecord, WorkspaceAdapter } from '@opendraft/workspace';
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';

/** Files and lines that differ between a base and a current file map. */
export interface DiffStat {
  /** Files whose content differs between base and current. */
  changed: number;
  /** Files that exist only in the current map. */
  added: number;
  /** Files that exist only in the base map. */
  removed: number;
  /** Lines present in current but not in the base (changed and added files). */
  addedLines: number;
  /** Lines present in base but not in current (changed and removed files). */
  removedLines: number;
}

/** Line changes of a single file. */
export interface LineChanges {
  /** Lines present in current but not in the base. */
  addedLines: number;
  /** Lines present in base but not in current. */
  removedLines: number;
}

/**
 * Split text into lines, ignoring the trailing newline of the last line.
 *
 * @param text - File content to split.
 * @returns Lines of the text; an empty text yields no lines.
 */
export function splitLines(text: string): string[] {
  if (text === '') return [];
  const normalized = text.endsWith('\n') ? text.slice(0, -1) : text;
  return normalized.split('\n');
}

/**
 * Count the inserted and deleted lines of a changed file with an LCS table.
 *
 * @param base - Base file content.
 * @param current - Current file content.
 * @returns Added and removed line counts of the file.
 */
export function countLineChanges(base: string, current: string): LineChanges {
  const left = splitLines(base);
  const right = splitLines(current);
  const width = right.length + 1;
  let previous = new Uint32Array(width);
  let table = new Uint32Array(width);

  for (let i = 1; i <= left.length; i += 1) {
    for (let j = 1; j <= right.length; j += 1) {
      table[j] =
        left[i - 1] === right[j - 1]
          ? previous[j - 1] + 1
          : Math.max(previous[j], table[j - 1]);
    }
    const swap = previous;
    previous = table;
    table = swap;
    table.fill(0);
  }

  const common = previous[right.length];
  return {
    addedLines: right.length - common,
    removedLines: left.length - common,
  };
}

/**
 * Compare two block maps and report file and line level changes.
 *
 * @param base - Block contents at the base commit, keyed by repository path.
 * @param current - Block contents of the current workspace, keyed the same way.
 * @returns Changed, added and removed files plus added and removed line counts.
 */
export function diffStat(
  base: ReadonlyMap<string, string>,
  current: ReadonlyMap<string, string>,
): DiffStat {
  const stat: DiffStat = {
    changed: 0,
    added: 0,
    removed: 0,
    addedLines: 0,
    removedLines: 0,
  };

  for (const [path, currentText] of current) {
    const baseText = base.get(path);
    if (baseText === undefined) {
      stat.added += 1;
      stat.addedLines += splitLines(currentText).length;
      continue;
    }
    if (baseText === currentText) continue;
    const lines = countLineChanges(baseText, currentText);
    stat.changed += 1;
    stat.addedLines += lines.addedLines;
    stat.removedLines += lines.removedLines;
  }

  for (const [path, baseText] of base) {
    if (current.has(path)) continue;
    stat.removed += 1;
    stat.removedLines += splitLines(baseText).length;
  }

  return stat;
}

/** Block file paths that count toward the revision stat. */
const BLOCK_PATH = /^manuscripts\/[^/]+\/blocks\/[^/]+$/;

/** Injection points for comparing a project's base commit with its workspace. */
export interface RevisionStatOptions {
  /** Read block texts at a commit sha; the browser reads them from the repo. */
  revisionBase?: (project: ProjectRecord, sha: string) => Promise<Map<string, string>>;
  /** Open the workspace holding the current block texts. */
  getWorkspace?: (projectId: string) => Promise<WorkspaceAdapter>;
}

/**
 * Read manuscript block texts at a commit sha by repository path.
 *
 * @param project - Project whose repository holds the base commit.
 * @param sha - Commit sha whose block blobs are read.
 * @returns Block texts keyed by repository-relative path.
 */
async function defaultRevisionBase(
  project: ProjectRecord,
  sha: string,
): Promise<Map<string, string>> {
  const { openProjectFs } = await import('@opendraft/git');
  const iso = (
    await import('../../../../packages/git/node_modules/isomorphic-git/index.js')
  ).default;
  const fs = openProjectFs(project.id) as unknown as FsClient;
  const files = new Map<string, string>();

  for (const path of await iso.listFiles({ fs, dir: '/repo', ref: sha })) {
    if (!BLOCK_PATH.test(path)) continue;
    const blob = await iso.readBlob({ fs, dir: '/repo', oid: sha, filepath: path });
    files.set(path, new TextDecoder().decode(blob.blob));
  }
  return files;
}

/**
 * Read the workspace's current manuscript block texts by repository path.
 *
 * @param workspace - Workspace whose block files are read.
 * @returns Block texts keyed by repository-relative path.
 */
async function readWorkspaceBlocks(
  workspace: WorkspaceAdapter,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();

  for (const path of await workspace.listAll()) {
    if (!BLOCK_PATH.test(path)) continue;
    const content = await workspace.readFile(path);
    if (content !== null) files.set(path, content);
  }
  return files;
}

/**
 * Resolve the base commit sha of a project's revision stat.
 *
 * @param project - Active project.
 * @returns The `forkBase` sha, else the `syncedSha`, else null for local-only projects.
 */
function revisionBaseSha(project: ProjectRecord): string | null {
  if (project.source.kind !== 'github') return null;
  return project.source.forkBase ?? project.source.syncedSha ?? null;
}

/**
 * Compare the base commit's block texts with the active workspace.
 *
 * @param project - Project whose revision is measured.
 * @param options - Optional injected base reader and workspace accessor.
 * @returns Revision stat, or null when the project has no base commit.
 */
export async function readRevisionStat(
  project: ProjectRecord,
  options: RevisionStatOptions = {},
): Promise<DiffStat | null> {
  const sha = revisionBaseSha(project);
  if (sha === null) return null;
  const readBase = options.revisionBase ?? defaultRevisionBase;
  const getWorkspace =
    options.getWorkspace ?? ((id: string) => workspaceManager.get(id));
  const [baseFiles, workspace] = await Promise.all([
    readBase(project, sha),
    getWorkspace(project.id),
  ]);

  return diffStat(baseFiles, await readWorkspaceBlocks(workspace));
}
