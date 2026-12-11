import type { ResponseRevision } from './session-io';
import type { Thread, ThreadReply } from './threads';

/** A superseded version of a thread's text. */
export interface ThreadRevision {
  /** Timestamp at which this version stopped being current. */
  at: string;
  /** Markdown comment of the superseded version. */
  comment?: string;
  /** Suggestion text of the superseded version. */
  replace?: string;
}

/** A resolved revision target: a thread root or one of its replies. */
export interface RevisionTarget {
  /** Thread that owns the target. */
  thread: Thread;
  /** Target reply when `re` named a reply id. */
  reply?: ThreadReply;
}

/** Compare two logins case-insensitively. */
function sameLogin(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Resolve a response target to a thread root or one of its replies.
 *
 * Thread ids win over reply ids so an id collision stays deterministic.
 *
 * @param threads - Folded threads keyed by thread id.
 * @param re - Thread id or reply id referenced by a response.
 * @returns The resolved target, or `undefined` when no item has that id.
 */
export function resolveRevisionTarget(
  threads: ReadonlyMap<string, Thread>,
  re: string,
): RevisionTarget | undefined {
  const thread = threads.get(re);
  if (thread !== undefined) return { thread };
  for (const candidate of threads.values()) {
    const reply = candidate.replies.find((item) => item.id === re);
    if (reply !== undefined) return { thread: candidate, reply };
  }
  return undefined;
}

/**
 * Capture the current text of a thread as a superseded revision entry.
 *
 * @param thread - Thread whose text is being replaced.
 * @param at - Timestamp at which the current text stops being current.
 * @returns The revision entry, or `undefined` when the thread carries no text.
 */
function superseded(
  thread: Thread,
  at: string,
): ThreadRevision | undefined {
  const revision: ThreadRevision = { at };
  if (thread.comment !== undefined) revision.comment = thread.comment;
  if (thread.replace !== undefined) revision.replace = thread.replace;
  return revision.comment === undefined && revision.replace === undefined
    ? undefined
    : revision;
}

/**
 * Retract a thread root or reply when its author asks for it.
 *
 * Only the author of the targeted item may retract it. Retracting sets a flag
 * on the item rather than changing the folded thread state. A reply retraction
 * leaves the owning thread untouched.
 *
 * @param target - Resolved thread or reply being retracted.
 * @param author - Login of the responder.
 * @returns `true` when the retraction marked the target; otherwise `false`.
 */
export function applyRetraction(
  target: RevisionTarget,
  author: string,
): boolean {
  const { thread, reply } = target;
  if (reply !== undefined) {
    if (!sameLogin(author, reply.author)) return false;
    reply.retracted = true;
    return true;
  }
  if (!sameLogin(author, thread.author)) return false;
  thread.retracted = true;
  return true;
}

/**
 * Apply a revision to a thread root or reply when its author asks for it.
 *
 * Only the target's author may revise. A suggestion's replacement text is
 * revisable only while the suggestion is open. Thread revisions record the
 * superseded text in `revisions` and set `edited`; a reply revision replaces
 * its comment and sets `edited` on the reply.
 *
 * @param target - Resolved thread or reply being revised.
 * @param revision - Replacement comment and/or suggestion text.
 * @param at - Timestamp of the revise response.
 * @param author - Login of the responder.
 * @returns `true` when the revision changed the target; `false` leaves it untouched.
 */
export function applyRevision(
  target: RevisionTarget,
  revision: ResponseRevision,
  at: string,
  author: string,
): boolean {
  const { thread, reply } = target;
  if (revision.comment === undefined && revision.replace === undefined) {
    return false;
  }

  if (reply !== undefined) {
    if (!sameLogin(author, reply.author)) return false;
    if (revision.comment === undefined) return false;
    reply.comment = revision.comment;
    reply.edited = true;
    return true;
  }

  if (!sameLogin(author, thread.author)) return false;
  if (
    thread.kind === 'suggestion' &&
    revision.replace !== undefined &&
    thread.state !== 'open'
  ) {
    return false;
  }

  const previous = superseded(thread, at);
  if (previous !== undefined) {
    const history = thread.revisions ?? [];
    history.push(previous);
    thread.revisions = history;
  }
  if (revision.comment !== undefined) thread.comment = revision.comment;
  if (revision.replace !== undefined) thread.replace = revision.replace;
  thread.edited = true;
  return true;
}
