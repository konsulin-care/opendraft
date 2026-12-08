import type { Thread, ThreadState } from './threads';

/** Heading label of manuscript-level points. */
const GENERAL_LABEL = 'General';

/** Human-readable decision labels. */
const DECISION_LABELS: Record<ThreadState, string> = {
  open: 'Open',
  resolved: 'Resolved',
  accepted: 'Accepted',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  addressed: 'Addressed',
};

/** Indentation placing point detail lines under their numbered item. */
const DETAIL_INDENT = '   ';

/** Sort key placing one thread in the point order. */
interface PointKey {
  manuscript: number;
  blockIndex: number;
  file: string;
  level: number;
  start: number;
  at: string;
  id: string;
}

/**
 * Compare two sort keys in manuscript order.
 *
 * @param a - Left key.
 * @param b - Right key.
 * @returns Negative, zero or positive comparison result.
 */
function compareKeys(a: PointKey, b: PointKey): number {
  if (a.manuscript !== b.manuscript) return a.manuscript - b.manuscript;
  if (a.blockIndex !== b.blockIndex) return a.blockIndex - b.blockIndex;
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  if (a.level !== b.level) return a.level - b.level;
  if (a.start !== b.start) return a.start - b.start;
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Derive the point sort key of a thread.
 *
 * @param thread - Thread to place.
 * @param blockOrder - Manuscript block paths in reading order.
 * @returns The sort key.
 */
function pointKey(thread: Thread, blockOrder: readonly string[]): PointKey {
  if (thread.file === undefined) {
    return {
      manuscript: 1,
      blockIndex: 0,
      file: '',
      level: 0,
      start: 0,
      at: thread.at,
      id: thread.id,
    };
  }
  const found = blockOrder.indexOf(thread.file);
  return {
    manuscript: 0,
    blockIndex: found === -1 ? blockOrder.length : found,
    file: thread.file,
    level: thread.start === undefined ? 1 : 0,
    start: thread.start ?? 0,
    at: thread.at,
    id: thread.id,
  };
}

/**
 * Sort threads into export order.
 *
 * @param threads - Threads of one reviewer.
 * @param blockOrder - Manuscript block paths in reading order.
 * @returns A new array in point order.
 */
export function orderPoints(
  threads: readonly Thread[],
  blockOrder: readonly string[],
): Thread[] {
  return [...threads].sort((a, b) =>
    compareKeys(pointKey(a, blockOrder), pointKey(b, blockOrder)),
  );
}

/**
 * Render the quoted anchor text of a thread as markdown blockquote lines.
 *
 * @param exact - Text the thread was anchored to.
 * @returns Quote lines indented for a numbered list item.
 */
function quoteLines(exact: string): string[] {
  return exact.split('\n').map((line) => `   > ${line}`);
}

/**
 * Render a reply comment as a markdown bullet, keeping multi-line replies.
 *
 * @param author - Reply author login.
 * @param comment - Reply text.
 * @returns Bullet lines indented under the numbered item.
 */
function replyLines(author: string, comment: string): string[] {
  const [first, ...rest] = comment.split('\n');
  const lines = [`${DETAIL_INDENT}- ${author}: ${first ?? ''}`];
  for (const line of rest) lines.push(`${DETAIL_INDENT}  ${line}`);
  return lines;
}

/**
 * Render the decision line of a thread.
 *
 * @param thread - Thread whose folded state is rendered.
 * @returns The decision text, without the "Decision: " prefix.
 */
function decisionText(thread: Thread): string {
  const label = DECISION_LABELS[thread.state];
  const changed =
    thread.state === 'accepted' || thread.state === 'addressed';
  if (changed && thread.commit !== undefined) {
    return `${label}, changed in ${thread.commit.slice(0, 7)}`;
  }
  return label;
}

/**
 * Tell whether a thread collapses into its section's accepted summary.
 *
 * Accepted suggestions without a non-retracted reply comment are omitted
 * from the numbered points and counted in the section instead.
 *
 * @param thread - Thread to classify.
 * @returns `true` when the thread is a collapsed accepted suggestion.
 */
export function isCollapsedAccepted(thread: Thread): boolean {
  if (thread.kind !== 'suggestion' || thread.state !== 'accepted') {
    return false;
  }
  const replies = thread.replies.filter((reply) => reply.retracted !== true);
  return !replies.some(
    (reply) => reply.comment !== undefined && reply.comment !== '',
  );
}

/**
 * Render the section summary line of collapsed accepted suggestions.
 *
 * @param count - Number of collapsed suggestions in the section.
 * @returns One markdown line, singular for one suggestion.
 */
export function collapsedAcceptedLine(count: number): string {
  const noun = count === 1 ? 'suggestion' : 'suggestions';
  return `Accepted ${count} editorial ${noun}.`;
}

/**
 * Tell whether a thread state counts as settled for evidence links.
 *
 * @param state - Folded thread state.
 * @returns `true` for resolved, accepted or addressed threads.
 */
function isSettled(state: ThreadState): boolean {
  return state === 'resolved' || state === 'accepted' || state === 'addressed';
}

/**
 * Resolve the evidence line of a settled thread, if any.
 *
 * @param thread - Thread to resolve evidence for.
 * @param evidenceHref - Optional resolver for an evidence link of a point.
 * @returns The evidence href, or `undefined` when no line is rendered.
 */
function evidenceLine(
  thread: Thread,
  evidenceHref?: (thread: Thread) => string | undefined,
): string | undefined {
  if (!isSettled(thread.state)) return undefined;
  const href = evidenceHref?.(thread);
  return href === undefined || href === '' ? undefined : href;
}

/**
 * Render one thread as a numbered response point.
 *
 * @param thread - Thread to render.
 * @param number - One-based point number within the reviewer section.
 * @param evidenceHref - Optional resolver for an evidence link of a point.
 * @returns Markdown lines of the point.
 */
export function renderPoint(
  thread: Thread,
  number: number,
  evidenceHref?: (thread: Thread) => string | undefined,
): string[] {
  const label = thread.file ?? GENERAL_LABEL;
  const lines = [`${number}. ${label}`, ''];
  if (thread.exact !== undefined) {
    lines.push(...quoteLines(thread.exact), '');
  }
  if (thread.comment !== undefined && thread.comment !== '') {
    lines.push(`${DETAIL_INDENT}Comment: ${thread.comment}`, '');
  }
  if (thread.replace !== undefined) {
    const from = thread.exact ?? '';
    lines.push(
      `${DETAIL_INDENT}Suggested change: ~~${from}~~ -> ${thread.replace}`,
      '',
    );
  }
  const replies = thread.replies.filter((reply) => reply.retracted !== true);
  for (const reply of replies) {
    if (reply.comment === undefined || reply.comment === '') continue;
    lines.push(...replyLines(reply.author, reply.comment));
  }
  if (replies.some((reply) => reply.comment !== undefined)) {
    lines.push('');
  }
  lines.push(`${DETAIL_INDENT}Decision: ${decisionText(thread)}`);
  const href = evidenceLine(thread, evidenceHref);
  if (href !== undefined) lines.push(`${DETAIL_INDENT}Evidence: ${href}`);
  return lines;
}
