/**
 * Split markdown into block tokens for the three-way merge.
 *
 * Tokens cover paragraphs, fenced code blocks, Quarto `:::` divs, pipe
 * tables, top-level list items and `{{< include >}}` shortcodes. Each token
 * carries the blank lines that follow it, so joining the tokens reproduces
 * the input byte for byte.
 */

/** One source line, including its original line ending. */
interface SourceLine {
  text: string;
}

/** Pattern for a fenced code block opener. */
const FENCE_OPEN = /^[ \t]{0,3}(`{3,}|~{3,})/;

/** Pattern for a `:::` div opener or closer. */
const DIV_LINE = /^[ \t]*:::/;

/** Pattern for a closing `:::` div line. */
const DIV_CLOSE = /^[ \t]*:::+[ \t]*$/;

/** Pattern for a top-level list item marker. */
const LIST_ITEM = /^([-*+]|\d+[.)])(?:[ \t]+|$)/;

/** Pattern for a pipe table delimiter row. */
const TABLE_DELIMITER =
  /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/;

/** Pattern for an include shortcode that fills a whole line. */
const INCLUDE_LINE = /^[ \t]*\{\{<[ \t]*include[ \t]+[^>]*>\}\}[ \t]*$/;

function splitLines(text: string): SourceLine[] {
  const matches = text.match(/[^\n]*\n|[^\n]+$/g);
  return (matches ?? []).map((line) => ({ text: line }));
}

function contentOf(line: SourceLine): string {
  return line.text.replace(/\r?\n$/, '');
}

function isBlank(line: SourceLine): boolean {
  return /^\s*$/.test(contentOf(line));
}

function indentOf(line: SourceLine): number {
  const match = /^[ \t]*/.exec(contentOf(line));
  return match ? match[0].length : 0;
}

function isFenceStart(line: SourceLine): boolean {
  return FENCE_OPEN.test(contentOf(line));
}

function isDivStart(line: SourceLine): boolean {
  return DIV_LINE.test(contentOf(line));
}

function isIncludeLine(line: SourceLine): boolean {
  return INCLUDE_LINE.test(contentOf(line));
}

function isTopLevelListItem(line: SourceLine): boolean {
  return indentOf(line) === 0 && LIST_ITEM.test(contentOf(line));
}

/**
 * Test whether a pipe table starts at the given line.
 *
 * @param lines All source lines.
 * @param index Candidate header line.
 * @returns True when a header and delimiter row begin at the index.
 */
function isTableStart(lines: SourceLine[], index: number): boolean {
  const header = lines[index];
  const delimiter = lines[index + 1];
  if (header === undefined || delimiter === undefined) return false;
  if (!contentOf(header).includes('|')) return false;
  return TABLE_DELIMITER.test(contentOf(delimiter));
}

/**
 * Find the end of a fenced code block starting at the given line.
 *
 * @param lines All source lines.
 * @param start Opening fence line.
 * @returns Index just past the closing fence (or the input end).
 */
function endOfFence(lines: SourceLine[], start: number): number {
  const opener = FENCE_OPEN.exec(contentOf(lines[start]));
  if (opener === null) return start + 1;
  const fence = opener[1];
  const marker = fence[0];
  const minimum = fence.length;
  const markerPattern = marker === '`' ? '`' : '~';
  const closing = new RegExp(
    `^[ \\t]{0,3}${markerPattern}{${minimum},}[ \\t]*$`,
  );
  let index = start + 1;
  while (index < lines.length) {
    if (closing.test(contentOf(lines[index]))) return index + 1;
    index += 1;
  }
  return index;
}

/**
 * Find the end of a Quarto `:::` fenced div, accounting for nesting.
 *
 * @param lines All source lines.
 * @param start Opening div line.
 * @returns Index just past the matching closing fence.
 */
function endOfDiv(lines: SourceLine[], start: number): number {
  let depth = 1;
  let index = start + 1;
  while (index < lines.length && depth > 0) {
    const content = contentOf(lines[index]);
    if (DIV_CLOSE.test(content)) {
      depth -= 1;
    } else if (DIV_LINE.test(content)) {
      depth += 1;
    }
    index += 1;
  }
  return index;
}

/**
 * Find the end of a pipe table starting at the given line.
 *
 * Blank lines inside the table are kept when another table row follows them.
 *
 * @param lines All source lines.
 * @param start Header line.
 * @returns Index just past the last table line.
 */
function endOfTable(lines: SourceLine[], start: number): number {
  let index = start + 2;
  while (index < lines.length) {
    if (contentOf(lines[index]).includes('|')) {
      index += 1;
      continue;
    }
    if (isBlank(lines[index])) {
      let next = index;
      while (next < lines.length && isBlank(lines[next])) next += 1;
      if (next < lines.length && contentOf(lines[next]).includes('|')) {
        index = next;
        continue;
      }
    }
    break;
  }
  return index;
}

/**
 * Find the end of a top-level list item.
 *
 * Nested or indented continuation lines belong to the item. The item ends at
 * the next top-level item or at the first unindented non-list line.
 *
 * @param lines All source lines.
 * @param start Top-level list marker line.
 * @returns Index just past the item content.
 */
function endOfListItem(lines: SourceLine[], start: number): number {
  let index = start + 1;
  while (index < lines.length) {
    if (isBlank(lines[index])) {
      let next = index;
      while (next < lines.length && isBlank(lines[next])) next += 1;
      if (next < lines.length && indentOf(lines[next]) > 0) {
        index = next;
        continue;
      }
      break;
    }
    if (isTopLevelListItem(lines[index])) break;
    if (indentOf(lines[index]) === 0) break;
    index += 1;
  }
  return index;
}

/**
 * Find the end of a paragraph.
 *
 * @param lines All source lines.
 * @param start First paragraph line.
 * @returns Index just past the last paragraph line.
 */
function endOfParagraph(lines: SourceLine[], start: number): number {
  let index = start + 1;
  while (index < lines.length) {
    const line = lines[index];
    if (isBlank(line)) break;
    if (isFenceStart(line)) break;
    if (isDivStart(line)) break;
    if (isIncludeLine(line)) break;
    if (isTopLevelListItem(line)) break;
    if (isTableStart(lines, index)) break;
    index += 1;
  }
  return index;
}

/**
 * Find the end of a block starting at the given line.
 *
 * @param lines All source lines.
 * @param start First line of the block.
 * @returns Index just past the block content.
 */
function endOfBlock(lines: SourceLine[], start: number): number {
  const line = lines[start];
  if (isFenceStart(line)) return endOfFence(lines, start);
  if (isDivStart(line)) return endOfDiv(lines, start);
  if (isIncludeLine(line)) return start + 1;
  if (isTopLevelListItem(line)) return endOfListItem(lines, start);
  if (isTableStart(lines, start)) return endOfTable(lines, start);
  return endOfParagraph(lines, start);
}

function endOfTrailingBlanks(lines: SourceLine[], start: number): number {
  let index = start;
  while (index < lines.length && isBlank(lines[index])) index += 1;
  return index;
}

/**
 * Tokenize markdown into block tokens for merging.
 *
 * Joining the returned tokens reproduces the input exactly, because every
 * token keeps its source text including line endings and trailing blanks.
 *
 * @param text Markdown source.
 * @returns Block tokens in source order.
 */
export function tokenizeMarkdown(text: string): string[] {
  const lines = splitLines(text);
  const tokens: string[] = [];
  let index = 0;
  while (index < lines.length) {
    if (isBlank(lines[index])) {
      const end = endOfTrailingBlanks(lines, index);
      tokens.push(lines.slice(index, end).map((line) => line.text).join(''));
      index = end;
      continue;
    }
    const contentEnd = endOfBlock(lines, index);
    const end = endOfTrailingBlanks(lines, contentEnd);
    tokens.push(lines.slice(index, end).map((line) => line.text).join(''));
    index = end;
  }
  return tokens;
}
