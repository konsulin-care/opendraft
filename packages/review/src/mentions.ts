import type { Thread } from './threads';

/** GitHub login pattern used by review requests and thread ids. */
const LOGIN = '[A-Za-z0-9][A-Za-z0-9-]{0,38}';

/** Matches an `@login` token that is not part of an email or a longer word. */
const MENTION_PATTERN = new RegExp(`(?<![\\w@])@(${LOGIN})(?![A-Za-z0-9_-])`, 'g');

/** Matches fenced code blocks, including their language info string. */
const FENCED_CODE = /(?:```|~~~)[\s\S]*?(?:```|~~~)/g;

/** Matches inline code spans on a single line. */
const INLINE_CODE = /`[^`\n]*`/g;

/**
 * Drop fenced and inline code so mentions inside code are not extracted.
 *
 * @param markdown - Markdown source to process.
 * @returns The markdown with code spans and fenced blocks removed.
 */
function stripCode(markdown: string): string {
  return markdown.replace(FENCED_CODE, ' ').replace(INLINE_CODE, ' ');
}

/**
 * Extract the unique GitHub logins mentioned with `@login` in markdown.
 *
 * Emails, inline code spans and fenced code blocks are ignored. Uniqueness is
 * case-insensitive and the first spelling seen is preserved in the result.
 *
 * @param markdown - Markdown text to scan.
 * @returns Login names in first-mention order, without duplicates.
 */
export function extractMentions(markdown: string): string[] {
  const seen = new Map<string, string>();
  const source = stripCode(markdown);
  for (const match of source.matchAll(MENTION_PATTERN)) {
    const login = match[1];
    const key = login.toLowerCase();
    if (!seen.has(key)) seen.set(key, login);
  }
  return [...seen.values()];
}

/**
 * Tell whether a thread's text mentions a login.
 *
 * The thread comment and every reply comment that has not been retracted are
 * checked case-insensitively.
 *
 * @param thread - Folded thread to inspect.
 * @param login - Login to look for.
 * @returns `true` when a non-retracted comment mentions the login.
 */
export function threadMentions(thread: Thread, login: string): boolean {
  const wanted = login.toLowerCase();
  const mentions = (text?: string): boolean =>
    text !== undefined &&
    extractMentions(text).some((mention) => mention.toLowerCase() === wanted);

  if (mentions(thread.comment)) return true;
  return thread.replies.some((reply) => !reply.retracted && mentions(reply.comment));
}
