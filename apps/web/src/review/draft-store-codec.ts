/**
 * Serialization, validation and causal timestamp helpers for the local review
 * draft. Kept apart from `draft-store.ts` to stay within the file size budget.
 */

import { REVIEW_SCHEMA_ID } from '@opendraft/review';
import type {
  ReviewDecision,
  ReviewItem,
  ReviewSession,
  Thread,
  ThreadItem,
} from '@opendraft/review';

/** A reply queued in the draft, addressed to an existing thread. */
export interface DraftReply {
  re: string;
  comment: string;
  at: string;
}

/** A staged decision on an existing thread. */
export interface DraftDecision {
  threadId: string;
  decision: ReviewDecision;
  at: string;
}

/** Persisted draft state: items, replies and decisions at one version. */
export interface DraftState {
  items: ThreadItem[];
  replies: DraftReply[];
  decisions: DraftDecision[];
}

/** Version tag of the persisted draft payload. */
export const DRAFT_VERSION = 1;

/**
 * Build an empty draft state.
 *
 * @returns A state with no items, replies or decisions.
 */
export const emptyState = (): DraftState => ({ items: [], replies: [], decisions: [] });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasStrings = (entry: unknown, keys: readonly string[]): boolean =>
  isRecord(entry) && keys.every((key) => typeof entry[key] === 'string');
const pick = <T>(value: unknown, keys: readonly string[]): T[] =>
  Array.isArray(value) ? value.filter((entry) => hasStrings(entry, keys)) : [];

/**
 * Format a date as an ISO UTC timestamp without a millisecond part.
 *
 * @param date - Date to format.
 * @returns Timestamp such as `2026-11-27T10:15:00Z`.
 */
export const formatAt = (date: Date): string =>
  date.toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * Clamp a new draft timestamp after the latest known item of its thread.
 *
 * The result is `max(now, latest + 1 ms)` in ISO UTC, so a clock running
 * behind a future-dated fold item never produces an out-of-order entry.
 *
 * @param now - Wall clock of the draft action.
 * @param latest - Latest timestamp already present on the thread, if any.
 * @returns ISO UTC timestamp strictly after `latest` when it is later than `now`.
 */
export function clampAt(now: Date, latest: string | undefined): string {
  const parsed = latest === undefined ? Number.NaN : Date.parse(latest);
  if (Number.isNaN(parsed) || now.getTime() > parsed) {
    return formatAt(now);
  }
  return new Date(parsed + 1).toISOString();
}

/**
 * Find the latest timestamp among a thread root and its replies.
 *
 * @param thread - Folded thread, or undefined when the id is unknown.
 * @returns The latest ISO timestamp, or undefined for an unknown thread.
 */
export function latestThreadAt(thread: Thread | undefined): string | undefined {
  if (thread === undefined) return undefined;
  let latest = thread.at;
  let latestTime = Date.parse(latest);
  for (const reply of thread.replies) {
    const replyTime = Date.parse(reply.at);
    if (!Number.isNaN(replyTime) && (Number.isNaN(latestTime) || replyTime > latestTime)) {
      latest = reply.at;
      latestTime = replyTime;
    }
  }
  return latest;
}

/**
 * Wrap a draft state with its persisted version tag.
 *
 * @param state - Current draft state.
 * @returns The payload written to storage.
 */
export const toPersisted = (state: DraftState): DraftState & { version: number } => ({
  version: DRAFT_VERSION,
  items: state.items,
  replies: state.replies,
  decisions: state.decisions,
});

/**
 * Deserialize persisted JSON, tolerating corrupted or older payloads.
 *
 * @param raw - Raw storage value, or null when nothing was stored.
 * @returns The restored state, or an empty state when it cannot be read.
 */
export const restoreState = (raw: string | null): DraftState => {
  try {
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (!isRecord(parsed) || parsed['version'] !== DRAFT_VERSION) {
      return emptyState();
    }
    return {
      items: pick<ThreadItem>(parsed['items'], ['id', 'at']),
      replies: pick<DraftReply>(parsed['replies'], ['re', 'comment', 'at']),
      decisions: pick<DraftDecision>(parsed['decisions'], ['threadId', 'decision', 'at']),
    };
  } catch {
    return emptyState();
  }
};

/**
 * Serialize all draft responses followed by the draft thread items.
 *
 * @param state - Current draft state.
 * @param base - Default base commit SHA for the session.
 * @returns The session file a save would write.
 */
export const buildSession = (state: DraftState, base: string): ReviewSession => {
  const replies: ReviewItem[] = state.replies.map(({ re, comment, at }) => ({ re, comment, at }));
  const decisions: ReviewItem[] = state.decisions.map((entry) => ({
    re: entry.threadId, decision: entry.decision, at: entry.at,
  }));
  return { schema: REVIEW_SCHEMA_ID, base, items: [...state.items, ...replies, ...decisions] };
};
