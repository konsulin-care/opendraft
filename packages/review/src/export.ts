import {
  collapsedAcceptedLine,
  isCollapsedAccepted,
  orderPoints,
  renderPoint,
} from './export-points';
import { parseSessionFileName } from './session-file';
import type { FoldSession, Thread } from './threads';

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
  /** Optional resolver for an evidence link of settled points. */
  evidenceHref?: (thread: Thread) => string | undefined;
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
 * Render one reviewer section: summaries, collapsed accepted suggestions and
 * the numbered points that remain.
 *
 * @param section - Section to render.
 * @param blockOrder - Manuscript block paths in reading order.
 * @param evidenceHref - Optional resolver for evidence links of points.
 * @returns Markdown lines of the section.
 */
function renderSection(
  section: ReviewerSection,
  blockOrder: readonly string[],
  evidenceHref?: (thread: Thread) => string | undefined,
): string[] {
  const name = section.transcribed
    ? `${section.key} (via ${section.author})`
    : section.key;
  const lines = [`## ${name}`, ''];
  for (const summary of section.summaries) lines.push(summary, '');
  const points = orderPoints(section.threads, blockOrder);
  const collapsed = points.filter(isCollapsedAccepted).length;
  if (collapsed > 0) lines.push(collapsedAcceptedLine(collapsed), '');
  const visible = points.filter((thread) => !isCollapsedAccepted(thread));
  visible.forEach((thread, index) => {
    lines.push(...renderPoint(thread, index + 1, evidenceHref), '');
  });
  return lines;
}

/**
 * Render the response-to-reviewers markdown export.
 *
 * One section per `from ?? author` key, ordered by key, prints the session
 * summaries and the numbered points of that reviewer. Transcribed
 * sections are headed `## <from> (via <author>)`. Points follow `blockOrder`,
 * text-anchored points before block-level points of the same block, and
 * manuscript-level ("General") points last. Accepted suggestions without a
 * non-retracted reply comment are omitted from the numbered points and
 * summarized as `Accepted <n> editorial suggestions.`. Retracted threads and
 * retracted replies are omitted from the export.
 *
 * @param input - Threads, sessions, block order and optional title.
 * @returns Markdown document ending with a newline.
 */
export function renderResponse(input: ResponseExportInput): string {
  const lines = [`# ${input.title ?? 'Response to reviewers'}`, ''];
  const visible = input.threads.filter((thread) => thread.retracted !== true);
  for (const section of collectSections(visible, input.sessions)) {
    lines.push(
      ...renderSection(section, input.blockOrder, input.evidenceHref),
    );
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
