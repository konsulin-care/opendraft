/**
 * Promote a local review draft into a review session file.
 *
 * A draft authored in a local workspace belongs to `_local`, the reserved
 * handle that cannot be a GitHub login. On first publish the draft is
 * rebased onto the first commit and its ids are rewritten to the signed-in
 * login, producing the session file that travels on the draft branch.
 */

import { newItemId, REVIEW_SCHEMA_ID, sessionFilePath } from '@opendraft/review';
import type { ReviewDecision, ReviewItem, ReviewSession, ThreadItem } from '@opendraft/review';

/** Prefix of ids authored by the reserved local handle. */
export const LOCAL_ID_PREFIX = '_local-';

/** Local draft work that promotion turns into a session file. */
export interface PromoteLocalDraftInput {
  /** New threads created in the draft. */
  items?: readonly ThreadItem[];
  /** Replies to existing threads. */
  replies?: readonly { re: string; comment?: string; at?: string }[];
  /** Staged decisions on existing threads. */
  decisions?: readonly { threadId: string; decision: ReviewDecision; at?: string }[];
}

/** Inputs of {@link promoteLocalDraft}. */
export interface PromoteLocalDraftOptions {
  /** GitHub login that takes ownership of the draft. */
  login: string;
  /** Commit sha the promoted session is based on. */
  base: string;
  /** Promotion instant; names the session file and stamps missing times. */
  now: Date | (() => Date);
  /** Ids already used in the manuscript; rewritten ids avoid them. */
  taken?: ReadonlySet<string>;
  /** Manuscript directory, e.g. `manuscripts/paper`. */
  manuscriptDir: string;
  /** Random source for regenerated item ids. */
  random?: () => number;
}

/** Session file path and session produced by promotion. */
export interface PromotedLocalDraft {
  /** Repository-relative path of the session file. */
  path: string;
  /** Promoted session, ready to serialize and commit. */
  session: ReviewSession;
}

/** Format an instant as the second-precision UTC timestamp used by sessions. */
function formatAt(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Resolve the instant the draft is promoted at. */
function resolveNow(now: Date | (() => Date)): Date {
  return now instanceof Date ? now : now();
}

/** Rewrite every id once, so replies and decisions target the new ids. */
function createIdMapper(
  login: string,
  taken: ReadonlySet<string>,
  random: () => number,
): (id: string) => string {
  const used = new Set(taken);
  const rewritten = new Map<string, string>();

  return (id: string): string => {
    const known = rewritten.get(id);
    if (known !== undefined) {
      return known;
    }
    if (!id.startsWith(LOCAL_ID_PREFIX)) {
      used.add(id);
      rewritten.set(id, id);
      return id;
    }
    const candidate = `${login}-${id.slice(LOCAL_ID_PREFIX.length)}`;
    const next = used.has(candidate) ? newItemId(login, random, used) : candidate;
    used.add(next);
    rewritten.set(id, next);
    return next;
  };
}

/**
 * Promote a local draft into a review session for the signed-in login.
 *
 * Item ids authored as `_local-<suffix>` become `<login>-<suffix>`, and every
 * reply or decision target is rewritten with them. Each thread and the
 * session itself are based on the given commit sha.
 *
 * @param draft - Draft items, replies and decisions.
 * @param options - Login, base sha, instant, manuscript directory and taken ids.
 * @returns The session file path and the promoted session.
 */
export function promoteLocalDraft(
  draft: PromoteLocalDraftInput,
  options: PromoteLocalDraftOptions,
): PromotedLocalDraft {
  const now = resolveNow(options.now);
  const at = formatAt(now);
  const mapId = createIdMapper(options.login, options.taken ?? new Set(), options.random ?? Math.random);

  const items: ReviewItem[] = (draft.items ?? []).map((item) => ({
    ...item,
    id: mapId(item.id),
    base: options.base,
    at: item.at ?? at,
  }));
  const replies: ReviewItem[] = (draft.replies ?? []).map((reply) => ({
    re: mapId(reply.re),
    ...(reply.comment === undefined ? {} : { comment: reply.comment }),
    at: reply.at ?? at,
  }));
  const decisions: ReviewItem[] = (draft.decisions ?? []).map((entry) => ({
    re: mapId(entry.threadId),
    decision: entry.decision,
    at: entry.at ?? at,
  }));

  return {
    path: sessionFilePath(options.manuscriptDir, now, options.login),
    session: {
      schema: REVIEW_SCHEMA_ID,
      base: options.base,
      items: [...items, ...replies, ...decisions],
    },
  };
}
