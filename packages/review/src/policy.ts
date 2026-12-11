import type { ReviewDecision } from './session-io';
import type { ThreadDecider } from './threads';

/** Actor asking to record a decision. */
export interface PolicyActor {
  /** GitHub login of the actor. */
  login: string;
  /** Whether the actor has push access to the repository. */
  canPush: boolean;
}

/** Thread a decision applies to. */
export interface PolicyThread {
  /** Login of the thread author. */
  author: string;
  /** Whether the thread is a comment or a suggestion. */
  kind: 'comment' | 'suggestion';
}

/** Compare two logins case-insensitively. */
function sameLogin(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Decide whether an actor may record a decision on a thread.
 *
 * Suggestions accept/reject need push access, except that a suggestion's own
 * author may withdraw it by recording `rejected`. `withdrawn` and `addressed`
 * only apply to suggestions: withdrawn is author-only, addressed needs push
 * access. `retracted` is not a thread decision here and is always refused;
 * the fold handles it against the targeted item's author. Comments
 * resolve/reopen for the thread author or an actor with push access.
 *
 * @param actor GitHub login and push access of the actor.
 * @param thread Author and kind of the thread being decided.
 * @param decision Decision the actor wants to record.
 * @returns `true` when the actor is allowed to record the decision.
 */
export function canDecide(
  actor: PolicyActor,
  thread: PolicyThread,
  decision: ReviewDecision,
): boolean {
  const isAuthor = sameLogin(actor.login, thread.author);

  if (thread.kind === 'suggestion') {
    if (decision === 'accepted') {
      return actor.canPush;
    }
    if (decision === 'rejected') {
      return actor.canPush || isAuthor;
    }
    if (decision === 'withdrawn') {
      return isAuthor;
    }
    if (decision === 'addressed') {
      return actor.canPush;
    }
    return false;
  }

  if (decision === 'resolved' || decision === 'reopened') {
    return actor.canPush || isAuthor;
  }
  return false;
}

/**
 * Build a thread decider from the viewer's identity and push access.
 *
 * Push-gated decisions are authorized when the session is trusted (absent
 * origin), or when it is a draft session owned by the viewer and the viewer
 * can push. Author-based rules apply identically in every origin.
 *
 * @param viewer GitHub login and push access of the current viewer.
 * @returns A decider suitable for `foldThreads`.
 */
export function authorityDecider(viewer: PolicyActor): ThreadDecider {
  return (actor, thread, decision, origin) => {
    const pushGrant =
      origin === undefined ||
      origin === 'trusted' ||
      (origin === 'draft' &&
        sameLogin(actor, viewer.login) &&
        viewer.canPush);
    const authorOnly = canDecide(
      { login: actor, canPush: false },
      thread,
      decision,
    );
    if (authorOnly) return true;
    return (
      pushGrant &&
      canDecide({ login: actor, canPush: true }, thread, decision)
    );
  };
}
