/**
 * Blank-line normalisation for the include section of `article.qmd`.
 *
 * The include section runs from the first include line to the `::: {#refs}`
 * fence, or to the end of the text when there is no fence. Lines outside it —
 * the YAML header and anything after the fence — are never touched.
 */

/** Matches one include shortcode (prefixed or legacy) on its own line. */
const INCLUDE_PATTERN = /\{\{< include\s+blocks\/_?([a-z0-9-]+)\.qmd\s*>\}\}/;

/** Fence line that closes the include section. */
const REFS_FENCE = '::: {#refs}';

/**
 * Collapse runs of two or more blank lines to a single blank line.
 *
 * Only the include section is normalised: from the first include line to the
 * `::: {#refs}` fence, or to the end of the text when no fence exists. The
 * YAML header and everything after the fence stay byte-for-byte.
 *
 * @param article - Full `article.qmd` text.
 * @returns The text with single blank lines in the include section.
 */
export function collapseIncludeSpacing(article: string): string {
  const lines = article.split('\n');
  const start = lines.findIndex((line) => INCLUDE_PATTERN.test(line.trim()));
  if (start === -1) return article;
  const fence = lines.findIndex(
    (line, index) => index > start && line.trim() === REFS_FENCE,
  );
  const end = fence === -1 ? lines.length : fence;
  const body: string[] = [];
  for (const line of lines.slice(start, end)) {
    if (line === '' && body[body.length - 1] === '') continue;
    body.push(line);
  }
  return [...lines.slice(0, start), ...body, ...lines.slice(end)].join('\n');
}
