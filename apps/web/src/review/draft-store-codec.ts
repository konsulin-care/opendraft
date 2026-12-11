/**
 * Serialization, validation and causal timestamp helpers for the local review
 * draft. Kept apart from `draft-store.ts` to stay within the file size budget.
 */

import { REVIEW_SCHEMA_ID } from '@opendraft/review';
import type {
  ResponseRevision,
  ReviewDecision,
  ReviewItem,
  ReviewSession,
  Thread,
  ThreadItem,
} from '@opendraft/review';

/** Minimal asynchronous key-value storage used by the draft. */
export interface DraftStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** A reply queued in the draft, addressed to an existing thread. */
export interface DraftReply {
  re: string;
  /** Reply id, `<login>-<base36>`, assigned when the reply is created. */
  id?: string;
  comment: string;
  at: string;
}

/** A staged decision on an existing thread. */
export interface DraftDecision {
  threadId: string;
  decision: ReviewDecision;
  at: string;
}

/** A staged revision of an item authored by the draft login. */
export interface DraftRevision {
  targetId: string;
  revise: ResponseRevision;
  at: string;
}

/** A staged retraction of an item authored by the draft login. */
export interface DraftRetraction {
  targetId: string;
  at: string;
}

/** Persisted draft state: items, replies, decisions, revisions and retractions. */
export interface DraftState {
  items: ThreadItem[];
  replies: DraftReply[];
  decisions: DraftDecision[];
  revisions: DraftRevision[];
  retractions: DraftRetraction[];
}

/** Version tag of the persisted draft payload. */
export const DRAFT_VERSION = 1;

/**
 * Build an empty draft state.
 *
 * @returns A state with no items, replies, decisions, revisions or retractions.
 */
export const emptyState = (): DraftState => ({
  items: [],
  replies: [],
  decisions: [],
  revisions: [],
  retractions: [],
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasStrings = (entry: unknown, keys: readonly string[]): boolean =>
  isRecord(entry) && keys.every((key) => typeof entry[key] === 'string');
const pick = <T>(value: unknown, keys: readonly string[]): T[] =>
  Array.isArray(value) ? value.filter((entry) => hasStrings(entry, keys)) : [];
const isRevision = (value: unknown): value is DraftRevision => {
  if (!isRecord(value) || !hasStrings(value, ['targetId', 'at'])) return false;
  const revise = value['revise'];
  if (!isRecord(revise)) return false;
  const comment = revise['comment'];
  const replace = revise['replace'];
  if (comment !== undefined && typeof comment !== 'string') return false;
  if (replace !== undefined && typeof replace !== 'string') return false;
  return comment !== undefined || replace !== undefined;
};
const restoreRevisions = (value: unknown): DraftRevision[] =>
  Array.isArray(value) ? value.filter(isRevision) : [];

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
  revisions: state.revisions,
  retractions: state.retractions,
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
      revisions: restoreRevisions(parsed['revisions']),
      retractions: pick<DraftRetraction>(parsed['retractions'], ['targetId', 'at']),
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
  const replies: ReviewItem[] = state.replies.map(({ re, id, comment, at }) => ({
    re,
    ...(id !== undefined ? { id } : {}),
    comment,
    at,
  }));
  const decisions: ReviewItem[] = state.decisions.map((entry) => ({
    re: entry.threadId, decision: entry.decision, at: entry.at,
  }));
  const revisions: ReviewItem[] = state.revisions.map(({ targetId, revise, at }) => ({
    re: targetId, revise, at,
  }));
  const retractions: ReviewItem[] = state.retractions.map(({ targetId, at }) => ({
    re: targetId, decision: 'retracted', at,
  }));
  return {
    schema: REVIEW_SCHEMA_ID,
    base,
    items: [...state.items, ...replies, ...decisions, ...revisions, ...retractions],
  };
};

/** A serialized writer for draft states. */
export interface DraftWriter {
  persist(state: DraftState): void;
  flush(): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Create a writer that serializes writes and never rejects.
 *
 * @param storage - Storage adapter the draft persists to.
 * @param key - Storage key of the draft.
 * @returns A writer that queues writes in order.
 */
export const createWriter = (storage: DraftStorage, key: string): DraftWriter => {
  let written: Promise<void> = Promise.resolve();
  const enqueue = (action: () => Promise<void>): void => {
    written = written.then(action).catch(() => undefined);
  };
  return {
    persist: (state) => enqueue(() => storage.set(key, JSON.stringify(toPersisted(state)))),
    flush: () => written,
    clear: () => {
      enqueue(() => storage.delete(key));
      return written;
    },
  };
};

/**
 * Create an empty in-memory draft storage.
 *
 * @returns Storage backed by a `Map`.
 */
export function createMemoryDraftStorage(): DraftStorage {
  const entries = new Map<string, string>();
  return {
    async get(key) {
      return entries.get(key) ?? null;
    },
    async set(key, value) {
      entries.set(key, value);
    },
    async delete(key) {
      entries.delete(key);
    },
  };
}

/**
 * Create a reply id that stays unique even with a constant random source.
 *
 * @param login - GitHub login of the reply author.
 * @param random - Random source returning values in `[0, 1)`.
 * @param taken - Ids already used by the draft or manuscript.
 * @returns A fresh `<login>-<base36>` reply id.
 */
export function uniqueReplyId(
  login: string,
  random: () => number,
  taken: ReadonlySet<string>,
): string {
  let suffix = '';
  for (let index = 0; index < 4; index += 1) {
    suffix += Math.floor(random() * 36).toString(36);
  }
  const first = `${login}-${suffix}`;
  if (!taken.has(first)) return first;
  for (let next = 1; next < 36 ** 4; next += 1) {
    const candidate = `${login}-${next.toString(36).padStart(4, '0')}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error('No free review reply id');
}

/**
 * Build the storage key for one repository and manuscript.
 *
 * @param repo - Repository in `owner/name` form.
 * @param manuscript - Manuscript id or directory.
 * @returns A stable key for the draft.
 */
export function reviewDraftStorageKey(repo: string, manuscript: string): string {
  return `review-draft:${repo}:${manuscript}`;
}
