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

/** Indentation placing point detail lines under their numbered item. */
const DETAIL_INDENT = '   ';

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
  return lines;
}

/** A reviewer section collected from threads and session summaries. */
interface ReviewerSection {
  /** Section key: the transcribed source name or the author login. */
  key: string;
  /** GitHub login behind the section, used for `via` headings. */
  author: string;
  /** `true` when the section holds transcribed feedback. */
  transcribed: boolean;
  threads: Thread[];
  summaries: string[];
}

/**
 * Group threads and their session summaries by `from ?? author`.
 *
 * @param threads - Threads of the manuscript.
 * @param sessions - Session files carrying the summaries.
 * @returns Sections ordered by key.
 */
function collectSections(
  threads: readonly Thread[],
  sessions: readonly FoldSession[],
): ReviewerSection[] {
  const sections = new Map<string, ReviewerSection>();
  const ensure = (key: string, author: string, transcribed: boolean) => {
    const existing = sections.get(key);
    if (existing !== undefined) return existing;
    const section: ReviewerSection = {
      key,
      author,
      transcribed,
      threads: [],
      summaries: [],
    };
    sections.set(key, section);
    return section;
  };
  for (const thread of threads) {
    const section = ensure(
      thread.from ?? thread.author,
      thread.author,
      thread.from !== undefined,
    );
    section.threads.push(thread);
  }
  const ordered = [...sessions].sort((a, b) => (a.path < b.path ? -1 : 1));
  for (const entry of ordered) {
    const login = parseSessionFileName(entry.path)?.login;
    const summary = entry.session.summary?.trim();
    if (login === undefined || summary === undefined || summary === '') {
      continue;
    }
    const transcribed = entry.session.from !== undefined;
    const section = ensure(entry.session.from ?? login, login, transcribed);
    if (transcribed) section.transcribed = true;
    section.summaries.push(summary);
  }
  return [...sections.values()].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  );
}

/**
 * Render the response-to-reviewers markdown export.
 *
 * One section per `from ?? author` key, ordered by key, prints the session
 * summaries and the numbered points of that reviewer. Transcribed
 * sections are headed `## <from> (via <author>)`. Points follow `blockOrder`,
 * text-anchored points before block-level points of the same block, and
 * manuscript-level ("General") points last. Retracted threads and retracted
 * replies are omitted from the export.
 *
 * @param input - Threads, sessions, block order and optional title.
 * @returns Markdown document ending with a newline.
 */
export function renderResponse(input: ResponseExportInput): string {
  const lines = [`# ${input.title ?? 'Response to reviewers'}`, ''];
  const visible = input.threads.filter((thread) => thread.retracted !== true);
  for (const section of collectSections(visible, input.sessions)) {
    const name = section.transcribed
      ? `${section.key} (via ${section.author})`
      : section.key;
    lines.push(`## ${name}`, '');
    for (const summary of section.summaries) lines.push(summary, '');
    const points = orderPoints(section.threads, input.blockOrder);
    points.forEach((thread, index) => {
      lines.push(...renderPoint(thread, index + 1), '');
    });
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
