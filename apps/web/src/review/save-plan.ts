/**
 * Plan a review save: splice accepted suggestions into the raw manuscript
 * files and build the session file that records the staged decisions.
 *
 * A save makes at most two commits: the text change (commit A) and the new
 * session file whose accepted responses carry `commit: <A>`. Planning is pure,
 * so the caller can inspect changed text and conflicts before committing.
 */

import {
  applyAccepted,
  newItemId,
  REVIEW_SCHEMA_ID,
  serializeSession,
  sessionFilePath,
} from '@opendraft/review';
import type {
  ReviewDecision,
  ReviewItem,
  ReviewSession,
  Thread,
  ThreadItem,
} from '@opendraft/review';

/** Current anchor of a thread in the text being saved. */
export interface CurrentAnchor {
  /** Manuscript-relative file the quote now lives in. */
  file?: string;
  /** Inclusive code-point start offset. */
  start?: number;
  /** Exclusive code-point end offset. */
  end?: number;
  /** Text at `[start, end)` in the current file. */
  exact?: string;
}

/** Local draft work that a save turns into a session file. */
export interface PlanReviewDraft {
  /** New threads created in the draft; ids are assigned on save. */
  items?: readonly (Omit<ThreadItem, 'id'> & { id?: string })[];
  /** Replies to existing threads; the save stamps their time. */
  replies?: readonly { re: string; comment?: string; at?: string }[];
  /** Staged decisions on existing threads. */
  decisions?: readonly { threadId: string; decision: ReviewDecision; at?: string }[];
}

/** Input of {@link planReviewSave}. */
export interface PlanReviewSaveInput {
  /** Staged local work. */
  draft: PlanReviewDraft;
  /** Folded threads of the manuscript, used for kinds and final states. */
  threads: readonly Thread[];
  /** Current raw text per manuscript-relative file path. */
  files: Map<string, string>;
  /** Current anchor per thread id. */
  anchors: ReadonlyMap<string, CurrentAnchor>;
  /** Manuscript directory, e.g. `manuscripts/paper`. */
  manuscriptDir: string;
  /** GitHub login of the saving user. */
  login: string;
  /** Default base commit SHA of the session. */
  base: string;
  /** Save instant; stamps every response. */
  now: Date;
  /** Ids already used in the manuscript. */
  takenIds: ReadonlySet<string>;
  /** Random source for generated item ids. */
  random?: () => number;
}

/** Session file path and content produced by a save plan. */
export interface PlannedSession {
  /** Repository-relative session file path. */
  path: string;
  /** YAML session file content. */
  content: string;
}

/** Successful save plan. */
export interface PlanReviewSaveSuccess {
  /** Discriminant for a save that may proceed. */
  ok: true;
  /** Rewritten files, or `null` when no suggestion was accepted. */
  textChanges: Map<string, string> | null;
  /**
   * Build the session file content for the text commit.
   *
   * @param textCommitSha - SHA of the text commit, or `null` for a review-only save.
   * @returns The session file path and YAML content.
   */
  sessionFor(textCommitSha: string | null): PlannedSession;
}

/** Blocked save plan. */
export interface PlanReviewSaveFailure {
  /** Discriminant for a save that must not proceed. */
  ok: false;
  /** Ids of accepted suggestions whose ranges overlap. */
  conflicts: string[];
  /** Ids of accepted suggestions that no longer match the current text. */
  outdated?: string[];
}

/** Result of {@link planReviewSave}. */
export type PlanReviewSaveResult = PlanReviewSaveSuccess | PlanReviewSaveFailure;

interface ResolvedSuggestion {
  id: string;
  file: string;
  start: number;
  end: number;
  exact: string;
  replace: string;
}

/** Keep the last decision staged per thread. */
function latestDecisions(
  decisions: readonly { threadId: string; decision: ReviewDecision }[],
): Map<string, ReviewDecision> {
  const latest = new Map<string, ReviewDecision>();
  for (const entry of decisions) latest.set(entry.threadId, entry.decision);
  return latest;
}

/** Turn a staged acceptance into a concrete splice target. */
function resolveSuggestion(
  thread: Thread,
  anchors: ReadonlyMap<string, CurrentAnchor>,
): ResolvedSuggestion | null {
  const anchor = anchors.get(thread.id);
  const file = anchor?.file ?? thread.file;
  const start = anchor?.start ?? thread.start;
  const end = anchor?.end ?? thread.end;
  if (file === undefined || start === undefined || end === undefined) {
    return null;
  }
  return {
    id: thread.id,
    file,
    start,
    end,
    exact: anchor?.exact ?? thread.exact ?? '',
    replace: thread.replace ?? '',
  };
}

/** List distinct ids from conflict pairs, preserving suggestion order. */
function conflictIds(
  order: readonly string[],
  pairs: readonly (readonly [string, string])[],
): string[] {
  const involved = new Set(pairs.flat());
  return order.filter((id) => involved.has(id));
}

/** Splice every accepted suggestion into its file. */
function spliceAccepted(
  accepted: readonly ResolvedSuggestion[],
  files: Map<string, string>,
): { textChanges: Map<string, string> } | { failure: PlanReviewSaveFailure } {
  const byFile = new Map<string, ResolvedSuggestion[]>();
  const outdated: string[] = [];
  for (const item of accepted) {
    if (!files.has(item.file)) {
      outdated.push(item.id);
      continue;
    }
    const bucket = byFile.get(item.file) ?? [];
    bucket.push(item);
    byFile.set(item.file, bucket);
  }

  const textChanges = new Map<string, string>();
  const conflicts: (readonly [string, string])[] = [];
  for (const [file, items] of byFile) {
    const result = applyAccepted(files.get(file) ?? '', items);
    if (result.ok) {
      textChanges.set(file, result.text);
      continue;
    }
    conflicts.push(...result.conflicts);
    outdated.push(...result.outdated);
  }

  if (conflicts.length > 0 || outdated.length > 0) {
    return {
      failure: {
        ok: false,
        conflicts: conflictIds(accepted.map((item) => item.id), conflicts),
        ...(outdated.length > 0 ? { outdated: [...new Set(outdated)] } : {}),
      },
    };
  }
  return { textChanges };
}

/** Build the session items, assigning ids to new threads. */
function buildItems(input: PlanReviewSaveInput): {
  items: ReviewItem[];
  acceptedIds: Set<string>;
} {
  const taken = new Set(input.takenIds);
  const random = input.random ?? Math.random;
  const items: ReviewItem[] = (input.draft.items ?? []).map((item) => {
    const id = item.id ?? newItemId(input.login, random, taken);
    taken.add(id);
    return { ...item, id } as ThreadItem;
  });
  const at = input.now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  for (const reply of input.draft.replies ?? []) {
    items.push({
      re: reply.re,
      ...(reply.comment !== undefined ? { comment: reply.comment } : {}),
      at,
    });
  }
  const latest = latestDecisions(input.draft.decisions ?? []);
  const acceptedIds = new Set<string>();
  for (const [threadId, decision] of latest) {
    if (decision === 'accepted') acceptedIds.add(threadId);
    items.push({ re: threadId, decision, at });
  }
  return { items, acceptedIds };
}

/** Collect the accepted suggestions that are still applyable. */
function collectAccepted(
  input: PlanReviewSaveInput,
  acceptedIds: ReadonlySet<string>,
): { accepted: ResolvedSuggestion[]; outdated: string[] } {
  const threads = new Map(input.threads.map((thread) => [thread.id, thread]));
  const accepted: ResolvedSuggestion[] = [];
  const outdated: string[] = [];
  for (const id of acceptedIds) {
    const thread = threads.get(id);
    if (thread === undefined || thread.kind !== 'suggestion') continue;
    if (thread.state === 'accepted' || thread.state === 'rejected') continue;
    const resolved = resolveSuggestion(thread, input.anchors);
    if (resolved === null) {
      outdated.push(id);
      continue;
    }
    accepted.push(resolved);
  }
  return { accepted, outdated };
}

/**
 * Plan a review save.
 *
 * Accepted suggestions are resolved against the current anchors and spliced
 * per file with `applyAccepted`; the resulting text map is the text commit.
 * The session file records the new draft threads and every staged response,
 * with `commit` stamped on accepted responses once the text commit is known.
 *
 * @param input - Draft, folded threads, current files, anchors and save context.
 * @returns A plan with text changes and a session factory, or blocking conflicts.
 */
export function planReviewSave(input: PlanReviewSaveInput): PlanReviewSaveResult {
  const { items, acceptedIds } = buildItems(input);
  const { accepted, outdated } = collectAccepted(input, acceptedIds);
  const spliced = spliceAccepted(accepted, input.files);
  if ('failure' in spliced) {
    const failure = spliced.failure;
    return outdated.length > 0
      ? { ...failure, outdated: [...new Set([...(failure.outdated ?? []), ...outdated])] }
      : failure;
  }

  const committed = new Set(accepted.map((item) => item.id));
  const base: ReviewSession = { schema: REVIEW_SCHEMA_ID, base: input.base, items };
  const path = sessionFilePath(input.manuscriptDir, input.now, input.login);

  /**
   * Render the session with the text commit stamped on accepted responses.
   *
   * @param textCommitSha - SHA of the text commit, or `null` for review-only.
   * @returns Session file path and YAML content.
   */
  const sessionFor = (textCommitSha: string | null): PlannedSession => {
    const commit = textCommitSha ?? undefined;
    const stamped = base.items.map((item) => {
      const response = item as { re?: string; decision?: ReviewDecision };
      const applies =
        commit !== undefined &&
        response.re !== undefined &&
        response.decision === 'accepted' &&
        committed.has(response.re);
      return applies ? { ...item, commit } : item;
    });
    return { path, content: serializeSession({ ...base, items: stamped }) };
  };

  return {
    ok: true,
    textChanges: spliced.textChanges.size > 0 ? spliced.textChanges : null,
    sessionFor,
  };
}
