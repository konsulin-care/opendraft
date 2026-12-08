import { applyDecision } from './decide';
import {
  applyRetraction,
  applyRevision,
  resolveRevisionTarget,
} from './revise';
import type { ThreadRevision } from './revise';
import { parseSessionFileName } from './session-file';
import type {
  ReviewDecision,
  ReviewItem,
  ReviewSession,
  ResponseItem,
  ThreadItem,
} from './session-io';

/** Where a session file came from: trusted, pending, or a local draft. */
export type SessionOrigin = 'trusted' | 'pending' | 'draft';

/** One session file and the path it was read from. */
export interface FoldSession {
  path: string;
  session: ReviewSession;
  /** Origin of the session; absent means trusted. */
  origin?: SessionOrigin;
}

/** Kind of a review thread, derived from the presence of `replace`. */
export type ThreadKind = 'comment' | 'suggestion';

/** Folded state of a review thread. */
export type ThreadState =
  | 'open'
  | 'resolved'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'addressed';

/** A response recorded on a thread. */
export interface ThreadReply {
  /** Reply id, `<login>-<base36>`, when the response declared one. */
  id?: string;
  author: string;
  /** Optional markdown reply. */
  comment?: string;
  /** Decision the responder asked to record. */
  decision?: ReviewDecision;
  /** Commit that applied an accepted suggestion. */
  commit?: string;
  at: string;
  /** `true` when the decision changed the thread state. */
  applied: boolean;
  /** `true` when only a missing push grant prevented the decision. */
  pending?: boolean;
  /** `true` when the reply's author revised its comment. */
  edited?: boolean;
  /** `true` when the reply's author retracted it. */
  retracted?: boolean;
}

/** A thread folded from all review sessions of a manuscript. */
export interface Thread {
  id: string;
  /** GitHub login of the thread author. */
  author: string;
  kind: ThreadKind;
  file?: string;
  start?: number;
  end?: number;
  exact?: string;
  prefix?: string;
  suffix?: string;
  comment?: string;
  replace?: string;
  /** Effective base: the item override or the session base. */
  base: string;
  at: string;
  /** Folded state after every authorized decision. */
  state: ThreadState;
  /** Commit that applied an accepted or addressed suggestion. */
  commit?: string;
  /** `true` when the thread's author revised its text. */
  edited?: boolean;
  /** Superseded versions of the thread text, oldest first. */
  revisions?: ThreadRevision[];
  /** `true` when the thread's author retracted it. */
  retracted?: boolean;
  replies: ThreadReply[];
}

/** Result of folding every session of a manuscript. */
export interface FoldResult {
  threads: Thread[];
  /** Non-fatal data problems, such as duplicate ids. */
  problems: string[];
}

/**
 * Predicate telling whether a login may record a decision on a thread.
 *
 * Callers close over push access, which is not part of session data.
 */
export type ThreadDecider = (
  actor: string,
  thread: Pick<Thread, 'author' | 'kind'>,
  decision: ReviewDecision,
  origin?: SessionOrigin,
) => boolean;

interface Located {
  item: ReviewItem;
  path: string;
  index: number;
  author: string;
  base: string;
  origin?: SessionOrigin;
}

interface FoldContext {
  threads: Map<string, Thread>;
  canDecide: ThreadDecider;
  problems: string[];
}

function isResponse(item: ReviewItem): item is ResponseItem {
  return typeof (item as { re?: unknown }).re === 'string';
}

function compareLocated(a: Located, b: Located): number {
  if (a.item.at !== b.item.at) return a.item.at < b.item.at ? -1 : 1;
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  return a.index - b.index;
}

function locate(sessions: readonly FoldSession[]): Located[] {
  const located: Located[] = [];
  for (const entry of sessions) {
    const author = parseSessionFileName(entry.path)?.login ?? '';
    entry.session.items.forEach((item, index) => {
      located.push({
        item,
        path: entry.path,
        index,
        author,
        base: entry.session.base,
        origin: entry.origin,
      });
    });
  }
  return located.sort(compareLocated);
}

function copyAnchor(thread: Thread, item: ThreadItem): void {
  if (item.file !== undefined) thread.file = item.file;
  if (item.start !== undefined) thread.start = item.start;
  if (item.end !== undefined) thread.end = item.end;
  if (item.exact !== undefined) thread.exact = item.exact;
  if (item.prefix !== undefined) thread.prefix = item.prefix;
  if (item.suffix !== undefined) thread.suffix = item.suffix;
  if (item.comment !== undefined) thread.comment = item.comment;
  if (item.replace !== undefined) thread.replace = item.replace;
}

function toThread(item: ThreadItem, located: Located): Thread {
  const thread: Thread = {
    id: item.id,
    author: located.author,
    kind: item.replace !== undefined ? 'suggestion' : 'comment',
    base: item.base ?? located.base,
    at: item.at,
    state: 'open',
    revisions: [],
    replies: [],
  };
  copyAnchor(thread, item);
  return thread;
}

function collectThreads(located: readonly Located[]): FoldContext {
  const context: FoldContext = {
    threads: new Map<string, Thread>(),
    canDecide: () => false,
    problems: [],
  };
  for (const entry of located) {
    if (isResponse(entry.item)) continue;
    if (context.threads.has(entry.item.id)) {
      context.problems.push(
        `${entry.path}: duplicate thread id "${entry.item.id}" (kept first)`,
      );
      continue;
    }
    context.threads.set(entry.item.id, toThread(entry.item, entry));
  }
  return context;
}

function toReply(
  response: ResponseItem,
  located: Located,
  applied: boolean,
  pending: boolean,
): ThreadReply {
  const reply: ThreadReply = {
    author: located.author,
    at: response.at,
    applied,
    pending,
  };
  if ('id' in response) reply.id = response.id;
  if (response.comment !== undefined) reply.comment = response.comment;
  if (response.decision !== undefined) reply.decision = response.decision;
  if (response.commit !== undefined) reply.commit = response.commit;
  return reply;
}

function applyResponse(
  response: ResponseItem,
  located: Located,
  context: FoldContext,
): void {
  const target = resolveRevisionTarget(context.threads, response.re);
  if (target === undefined) return;
  const thread = target.thread;
  if (response.decision === 'retracted') {
    const retracted = applyRetraction(target, located.author);
    thread.replies.push(toReply(response, located, retracted, false));
    return;
  }
  if (
    response.revise !== undefined &&
    applyRevision(target, response.revise, response.at, located.author)
  ) {
    return;
  }
  const allowed =
    response.decision !== undefined &&
    context.canDecide(
      located.author,
      thread,
      response.decision,
      located.origin,
    );
  const applied =
    response.decision !== undefined
      ? applyDecision(thread, response.decision, response.commit, allowed)
      : false;
  const pending = response.decision !== undefined && !allowed;
  thread.replies.push(toReply(response, located, applied, pending));
}

/** Fold responses, deferring any response whose target is not processed yet. */
function foldResponses(
  responses: readonly Located[],
  context: FoldContext,
): void {
  let queue: readonly Located[] = responses;
  while (queue.length > 0) {
    const deferred = queue.filter((entry) => {
      const response = entry.item as ResponseItem;
      if (resolveRevisionTarget(context.threads, response.re) !== undefined) {
        applyResponse(response, entry, context);
        return false;
      }
      return true;
    });
    if (deferred.length === queue.length) {
      for (const entry of deferred) {
        const response = entry.item as ResponseItem;
        context.problems.push(
          `${entry.path}: response to unknown thread "${response.re}"`,
        );
      }
      return;
    }
    queue = deferred;
  }
}

/**
 * Fold all review sessions of a manuscript into threads.
 * Items are ordered by `at`, then session file path, then item index. Thread
 * state derives from authorized decisions only; responses wait for their target.
 *
 * @param sessions - Session files to fold.
 * @param canDecide - Predicate telling whether a responder may decide.
 * @returns Threads plus non-fatal problems such as duplicates or unknown ids.
 */
export function foldThreads(
  sessions: readonly FoldSession[],
  canDecide: ThreadDecider,
): FoldResult {
  const located = locate(sessions);
  const context = collectThreads(located);
  context.canDecide = canDecide;
  foldResponses(located.filter((entry) => isResponse(entry.item)), context);
  return { threads: [...context.threads.values()], problems: context.problems };
}
