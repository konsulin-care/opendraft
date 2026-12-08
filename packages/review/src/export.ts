import { parseSessionFileName } from './session-file';
import type { FoldSession, Thread, ThreadState } from './threads';

/** Input for {@link renderResponse}. */
export interface ResponseExportInput {
  /** Folded threads of the manuscript. */
  threads: readonly Thread[];
  /** Session files whose summaries are quoted per reviewer. */
  sessions: readonly FoldSession[];
  /** Manuscript block paths in reading order. */
  blockOrder: readonly string[];
  /** Optional document title; defaults to "Response to reviewers". */
  title?: string;
}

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
function orderPoints(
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
 * @returns Bullet lines.
 */
function replyLines(author: string, comment: string): string[] {
  const [first, ...rest] = comment.split('\n');
  const lines = [`- ${author}: ${first ?? ''}`];
  for (const line of rest) lines.push(`  ${line}`);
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
  if (thread.state === 'accepted' && thread.commit !== undefined) {
    return `${label}, changed in ${thread.commit.slice(0, 7)}`;
  }
  return label;
}

/**
 * Render one thread as a numbered response point.
 *
 * @param thread - Thread to render.
 * @param number - One-based point number within the reviewer section.
 * @returns Markdown lines of the point.
 */
function renderPoint(thread: Thread, number: number): string[] {
  const label = thread.file ?? GENERAL_LABEL;
  const lines = [`${number}. ${label}`, ''];
  if (thread.exact !== undefined) {
    lines.push(...quoteLines(thread.exact), '');
  }
  if (thread.comment !== undefined && thread.comment !== '') {
    lines.push(`Comment: ${thread.comment}`, '');
  }
  if (thread.replace !== undefined) {
    const from = thread.exact ?? '';
    lines.push(`Suggested change: ~~${from}~~ -> ${thread.replace}`, '');
  }
  const replies = thread.replies.filter((reply) => reply.retracted !== true);
  for (const reply of replies) {
    if (reply.comment === undefined || reply.comment === '') continue;
    lines.push(...replyLines(reply.author, reply.comment));
  }
  if (replies.some((reply) => reply.comment !== undefined)) {
    lines.push('');
  }
  lines.push(`Decision: ${decisionText(thread)}`);
  return lines;
}

/**
 * Collect session summaries per reviewer login, joined in session order.
 *
 * @param sessions - Session files of the manuscript.
 * @returns Map from login to combined summary text.
 */
function summariesByLogin(
  sessions: readonly FoldSession[],
): Map<string, string> {
  const ordered = [...sessions].sort((a, b) => (a.path < b.path ? -1 : 1));
  const summaries = new Map<string, string>();
  for (const entry of ordered) {
    const login = parseSessionFileName(entry.path)?.login;
    const summary = entry.session.summary?.trim();
    if (login === undefined || summary === undefined || summary === '') {
      continue;
    }
    const previous = summaries.get(login);
    const combined =
      previous === undefined ? summary : `${previous}\n\n${summary}`;
    summaries.set(login, combined);
  }
  return summaries;
}

/**
 * Group threads by their author login.
 *
 * @param threads - Threads of the manuscript.
 * @returns Map from login to that reviewer's threads.
 */
function threadsByLogin(threads: readonly Thread[]): Map<string, Thread[]> {
  const grouped = new Map<string, Thread[]>();
  for (const thread of threads) {
    const list = grouped.get(thread.author);
    if (list === undefined) grouped.set(thread.author, [thread]);
    else list.push(thread);
  }
  return grouped;
}

/**
 * Render the response-to-reviewers markdown export.
 *
 * One `## <login>` section per reviewer, ordered by login, prints that
 * reviewer's session summary and their numbered points. Points follow
 * `blockOrder`, text-anchored points before block-level points of the same
 * block, and manuscript-level ("General") points last. Retracted threads and
 * retracted replies are omitted from the export.
 *
 * @param input - Threads, sessions, block order and optional title.
 * @returns Markdown document ending with a newline.
 */
export function renderResponse(input: ResponseExportInput): string {
  const lines = [`# ${input.title ?? 'Response to reviewers'}`, ''];
  const summaries = summariesByLogin(input.sessions);
  const visible = input.threads.filter((thread) => thread.retracted !== true);
  const grouped = threadsByLogin(visible);
  const logins = [...grouped.keys()].sort((a, b) => (a < b ? -1 : 1));
  for (const login of logins) {
    lines.push(`## ${login}`, '');
    const summary = summaries.get(login);
    if (summary !== undefined) lines.push(summary, '');
    const points = orderPoints(grouped.get(login) ?? [], input.blockOrder);
    points.forEach((thread, index) => {
      lines.push(...renderPoint(thread, index + 1), '');
    });
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
