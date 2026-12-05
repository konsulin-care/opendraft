/**
 * Apply one accepted suggestion to the raw manuscript file.
 *
 * The thread is re-anchored against the current file text with the review
 * engine and the `replace` text is spliced in at the resulting code-point
 * range. Nothing is serialized through the editor: the raw file is edited and
 * written back as-is.
 */

import { anchorAcrossFiles, applyAccepted as spliceAccepted, cpSlice } from '@opendraft/review';
import type { Thread } from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import type { CurrentAnchor } from './save-plan';

/** Why {@link applyAccepted} refused to touch the file. */
export type ApplyAcceptedFailureReason =
  | 'not-suggestion'
  | 'orphaned'
  | 'missing-file'
  | 'outdated';

/** Outcome of applying a single suggestion. */
export type ApplyAcceptedResult =
  | {
      /** Discriminant for a written splice. */
      ok: true;
      /** Manuscript-relative file that was rewritten. */
      file: string;
      /** File text after the splice. */
      text: string;
    }
  | {
      /** Discriminant for a refused splice. */
      ok: false;
      /** Why the suggestion could not be applied. */
      reason: ApplyAcceptedFailureReason;
    };

/** Normalize the manuscript directory without a trailing slash. */
function normalizeDir(manuscriptDir: string): string {
  return manuscriptDir.replace(/\/+$/, '');
}

/**
 * Read every manuscript text file except review sessions.
 *
 * @param workspace - Workspace holding the manuscript files.
 * @param dir - Normalized manuscript directory without a trailing slash.
 * @returns Text per manuscript-relative file path.
 */
export async function readManuscriptFiles(
  workspace: WorkspaceAdapter,
  dir: string,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const path of await workspace.listAll()) {
    if (!path.startsWith(`${dir}/`) || path.startsWith(`${dir}/_review/`)) continue;
    const text = await workspace.readFile(path);
    if (text !== null) files.set(path.slice(dir.length + 1), text);
  }
  return files;
}

/**
 * Re-anchor every suggestion thread against the current manuscript files.
 *
 * @param threads - Folded threads of the manuscript.
 * @param files - Current text per manuscript-relative file path.
 * @returns Current anchor per suggestion thread id.
 */
export function anchorThreads(
  threads: readonly Thread[],
  files: Map<string, string>,
): Map<string, CurrentAnchor> {
  const anchors = new Map<string, CurrentAnchor>();
  for (const thread of threads) {
    if (thread.kind !== 'suggestion' || thread.start === undefined) continue;
    const result = anchorAcrossFiles(thread, files);
    if (result.start === undefined || result.end === undefined) continue;
    const file = result.file ?? thread.file;
    const text = file === undefined ? undefined : files.get(file);
    const anchor: CurrentAnchor = { start: result.start, end: result.end };
    if (file !== undefined) anchor.file = file;
    if (text !== undefined) anchor.exact = cpSlice(text, result.start, result.end);
    anchors.set(thread.id, anchor);
  }
  return anchors;
}

/**
 * Re-anchor a suggestion and splice its replacement into the raw file.
 *
 * The anchor is resolved across the manuscript files first, so a suggestion
 * whose text moved is applied at its new location. An orphaned anchor, a
 * missing file or text that no longer matches refuses the splice and leaves
 * the workspace untouched.
 *
 * @param workspace - Workspace holding the manuscript files.
 * @param manuscriptDir - Manuscript directory, e.g. `manuscripts/paper`.
 * @param thread - Suggestion thread whose `replace` text is applied.
 * @returns The rewritten file text, or the refusal reason.
 */
export async function applyAccepted(
  workspace: WorkspaceAdapter,
  manuscriptDir: string,
  thread: Thread,
): Promise<ApplyAcceptedResult> {
  if (thread.kind !== 'suggestion') {
    return { ok: false, reason: 'not-suggestion' };
  }

  const dir = normalizeDir(manuscriptDir);
  const files = await readManuscriptFiles(workspace, dir);
  const anchor = anchorAcrossFiles(thread, files);
  if (
    anchor.status === 'orphaned' ||
    anchor.status === 'unanchored' ||
    anchor.start === undefined ||
    anchor.end === undefined
  ) {
    return { ok: false, reason: 'orphaned' };
  }

  const file = anchor.file ?? thread.file;
  const current = file === undefined ? undefined : files.get(file);
  if (file === undefined || current === undefined) {
    return { ok: false, reason: 'missing-file' };
  }

  const result = spliceAccepted(current, [
    {
      id: thread.id,
      start: anchor.start,
      end: anchor.end,
      exact: cpSlice(current, anchor.start, anchor.end),
      replace: thread.replace ?? '',
    },
  ]);
  if (!result.ok) {
    return { ok: false, reason: 'outdated' };
  }

  await workspace.writeFile(`${dir}/${file}`, result.text);
  return { ok: true, file, text: result.text };
}
