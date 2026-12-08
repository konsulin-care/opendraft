/**
 * Session-level review metadata staged in draft storage until the next save.
 *
 * The verdict and review request belong to the session file, not to any draft
 * item, so they live under a sibling storage key and are applied when the draft
 * is flushed.
 */

import type {
  ReviewRequest,
  ReviewSession,
  ReviewVerdict,
} from '@opendraft/review';

import type { DraftStorage } from './draft-store';

/** Optional session-level fields delivered with the next save. */
export interface SessionMeta {
  /** Overall verdict the author attaches to this review round. */
  verdict?: ReviewVerdict;
  /** Request for reviews from named collaborators. */
  request?: ReviewRequest;
  /** Person whose transcribed feedback this session records, when not the author. */
  from?: string;
}

/**
 * Storage key for the session meta belonging to a draft.
 *
 * @param draftKey - Storage key returned by `reviewDraftStorageKey`.
 * @returns The draft key with a `:meta` suffix.
 */
export function sessionMetaStorageKey(draftKey: string): string {
  return `${draftKey}:meta`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Narrow a parsed request object to the fields the review schema accepts.
 *
 * @param value - Candidate request value.
 * @returns The request, or undefined when it is not an object.
 */
function restoreRequest(value: unknown): ReviewRequest | undefined {
  if (!isRecord(value)) return undefined;
  const request: ReviewRequest = {};
  if (Array.isArray(value['reviewers'])) {
    const reviewers = value['reviewers'].filter(
      (entry): entry is string => typeof entry === 'string',
    );
    if (reviewers.length > 0) request.reviewers = reviewers;
  }
  if (typeof value['due'] === 'string') request.due = value['due'];
  if (typeof value['message'] === 'string') request.message = value['message'];
  return request;
}

/**
 * Read the staged session meta of a draft.
 *
 * Missing, corrupted or unknown values are ignored so a damaged key never
 * blocks a save.
 *
 * @param storage - Storage holding the draft.
 * @param draftKey - Storage key returned by `reviewDraftStorageKey`.
 * @returns The staged meta, or an empty object when nothing usable is stored.
 */
export async function readSessionMeta(
  storage: DraftStorage,
  draftKey: string,
): Promise<SessionMeta> {
  try {
    const raw = await storage.get(sessionMetaStorageKey(draftKey));
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const meta: SessionMeta = {};
    const verdict = parsed['verdict'];
    if (
      verdict === 'approve' ||
      verdict === 'changes-requested' ||
      verdict === 'comment'
    ) {
      meta.verdict = verdict;
    }
    const request = restoreRequest(parsed['request']);
    if (request !== undefined) meta.request = request;
    const from = parsed['from'];
    if (typeof from === 'string' && from.length > 0) meta.from = from;
    return meta;
  } catch {
    return {};
  }
}

/**
 * Stage session meta for the next save of a draft.
 *
 * @param storage - Storage holding the draft.
 * @param draftKey - Storage key returned by `reviewDraftStorageKey`.
 * @param meta - Verdict, request and from to remember.
 * @returns Nothing.
 */
export async function writeSessionMeta(
  storage: DraftStorage,
  draftKey: string,
  meta: SessionMeta,
): Promise<void> {
  await storage.set(sessionMetaStorageKey(draftKey), JSON.stringify(meta));
}

/**
 * Remove the staged session meta of a draft.
 *
 * @param storage - Storage holding the draft.
 * @param draftKey - Storage key returned by `reviewDraftStorageKey`.
 * @returns Nothing.
 */
export async function clearSessionMeta(
  storage: DraftStorage,
  draftKey: string,
): Promise<void> {
  await storage.delete(sessionMetaStorageKey(draftKey));
}

/**
 * Apply staged session meta to a session.
 *
 * @param session - Session built from the draft.
 * @param meta - Verdict, request and from to attach.
 * @returns A copy of the session with only the present meta fields set.
 */
export function withSessionMeta(
  session: ReviewSession,
  meta: SessionMeta,
): ReviewSession {
  return {
    ...session,
    ...(meta.verdict !== undefined ? { verdict: meta.verdict } : {}),
    ...(meta.request !== undefined ? { request: meta.request } : {}),
    ...(meta.from !== undefined ? { from: meta.from } : {}),
  };
}
