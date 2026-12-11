/**
 * One review thread card of the reader sidebar.
 *
 * The card shows the anchored quote, the comment, a suggestion as deleted and
 * inserted text, the replies and the folded state. Decision actions follow the
 * shared review policy: Accept/Reject need push access (a suggestion author may
 * withdraw), comments resolve or reopen for their author or a pusher. Anchors
 * that could only be approximated carry an outdated warning.
 */

import type { ReviewDecision, ThreadReply } from '@opendraft/review';

import { AuthorAvatar, authorLabel } from './author-avatar';
import type { ReviewerSession } from './author-avatar';
import { useOptionalReviewContext } from './review-context';
import { threadStateStyle } from './thread-state-style';
import { ThreadCardActions } from './ThreadCardActions';
import type { ViewThread } from './thread-view';

/** Props for {@link ThreadCard}. */
export interface ThreadCardProps {
  /** Thread to render, including its display-only outdated flag. */
  thread: ViewThread;
  /** GitHub login of the viewer, used by the decision policy. */
  viewer: string;
  /** Whether the viewer has push access to the repository. */
  canPush: boolean;
  /** Signed-in reviewer supplying the viewer's display name and avatar. */
  reviewer?: ReviewerSession | null;
  /** Called with the thread id and the decision the viewer staged. */
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
}

/** Text shown when the anchor no longer matches the current manuscript text. */
export const OUTDATED_NOTICE = 'Text changed since this comment';

const CARD = 'flex flex-col gap-3 rounded-md border border-outline p-4';
const AUTHOR = 'truncate text-sm font-medium';
const QUOTE =
  'whitespace-pre-wrap break-words rounded-sm border-l border-gray-300 bg-gray-50 px-2 py-1 font-serif text-sm text-gray-700';
const DELETED = `${QUOTE} line-through decoration-red-600`;
const INSERTED =
  'whitespace-pre-wrap break-words rounded-sm border-l border-green-700 bg-green-50 px-2 py-1 font-serif text-sm text-green-800';
const COMMENT = 'whitespace-pre-wrap break-words text-sm text-gray-800';
const REPLY_LIST = 'flex flex-col gap-2 border-t border-gray-200 pt-3';
const REPLY = 'flex flex-col gap-1 text-sm text-gray-700';
const REPLY_AUTHOR = 'text-xs font-medium text-gray-500';
const OUTDATED = 'text-xs font-medium text-amber-800';
const MENTION =
  'rounded-sm bg-blue-50 px-0.5 font-medium text-blue-700';

/** Matches an `@login` token that is not part of an email or a longer word. */
const MENTION_PATTERN = /(?<![\w@])(@[A-Za-z0-9][A-Za-z0-9-]{0,38})(?![A-Za-z0-9_-])/g;

/**
 * Render text with `@login` tokens highlighted as mention spans.
 *
 * Text without mentions renders as a single unchanged string.
 *
 * @param text - Comment or reply text to render.
 * @returns The text split into plain and highlighted parts.
 */
function MentionText({ text }: { text: string }) {
  const parts = text.split(MENTION_PATTERN);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} data-testid="mention" className={MENTION}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/**
 * Render one reply with its author and recorded decision.
 *
 * @param reply - Reply to render.
 * @param index - Position of the reply in the thread, used as key fallback.
 * @returns The reply row.
 */
function ReplyRow({ reply, index }: { reply: ThreadReply; index: number }) {
  return (
    <li key={`${reply.at}-${reply.author}-${index}`} className={REPLY}>
      <span className={REPLY_AUTHOR}>{reply.author}</span>
      {reply.comment !== undefined ? (
        <span className={COMMENT}>
          <MentionText text={reply.comment} />
        </span>
      ) : null}
      {reply.decision !== undefined ? (
        <span className={REPLY_AUTHOR}>{reply.decision}</span>
      ) : null}
    </li>
  );
}

/**
 * Render the replies of a thread.
 *
 * @param replies - Replies in recording order.
 * @returns The reply list, or null when the thread has no replies.
 */
function ReplyList({ replies }: { replies: readonly ThreadReply[] }) {
  if (replies.length === 0) return null;
  return (
    <ul className={REPLY_LIST}>
      {replies.map((reply, index) => (
        <ReplyRow key={`${reply.at}-${reply.author}-${index}`} reply={reply} index={index} />
      ))}
    </ul>
  );
}

/**
 * Render the quote, or the suggestion as deleted and inserted text.
 *
 * @param thread - Thread whose anchor text is shown.
 * @returns Quote block or the suggestion diff.
 */
function AnchorText({ thread }: { thread: ViewThread }) {
  const exact = thread.exact ?? '';
  if (thread.kind === 'suggestion') {
    return (
      <p className="flex flex-wrap items-baseline gap-1">
        {exact !== '' ? (
          <del data-testid="thread-quote" className={DELETED}>
            {exact}
          </del>
        ) : null}
        <ins data-testid="thread-replace" className={INSERTED}>
          {thread.replace ?? ''}
        </ins>
      </p>
    );
  }
  if (exact === '') return null;
  return (
    <blockquote data-testid="thread-quote" className={QUOTE}>
      {exact}
    </blockquote>
  );
}

/**
 * Render a review thread card.
 *
 * @param props - See {@link ThreadCardProps}.
 * @returns The thread card with its content and allowed decision actions.
 */
export function ThreadCard({ thread, viewer, canPush, reviewer = null, onDecide }: ThreadCardProps) {
  const style = threadStateStyle(thread.state);
  const review = useOptionalReviewContext();
  // A read-only surface hides every decision, even for a signed-in pusher.
  const hideActions = review?.readOnly === true;

  return (
    <article
      data-testid="thread-card"
      data-state={thread.state}
      data-thread-state={thread.state}
      className={`${CARD} ${style.row} ${style.stripe}`}
    >
      <header className="flex items-center gap-2">
        <AuthorAvatar author={thread.author} session={reviewer} size={24} />
        <span data-testid="thread-author" className={`${AUTHOR} ${style.text}`}>
          {thread.from !== undefined
            ? `${thread.from} (transcribed by ${authorLabel(thread.author, reviewer)})`
            : authorLabel(thread.author, reviewer)}
        </span>
      </header>

      {thread.outdated === true ? <p className={OUTDATED}>{OUTDATED_NOTICE}</p> : null}

      <AnchorText thread={thread} />

      {thread.comment !== undefined ? (
        <p className={COMMENT}>
          <MentionText text={thread.comment} />
        </p>
      ) : null}

      <ReplyList replies={thread.replies} />

      {hideActions ? null : (
        <ThreadCardActions
          thread={thread}
          viewer={viewer}
          canPush={canPush}
          onDecide={onDecide}
        />
      )}
    </article>
  );
}

export default ThreadCard;
