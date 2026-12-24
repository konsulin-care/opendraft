/**
 * Canonical heading line utilities for block files.
 *
 * A block file opens with a heading
 * `# Title {#sec-<short> .deo-<role> .class}` (role class optional: custom
 * sections carry no class) followed by the section body.
 * `splitHeading` parses that first line into title, anchor, role and the
 * ordered class list and returns the remaining body verbatim; a file
 * without such a leading heading comes back body-only with null heading
 * parts. `joinHeading` reassembles heading and body into canonical file
 * text, exactly inverting `splitHeading`; `retitleHeading` rewrites only
 * the title and keeps the attribute block byte-identical; `normalizeBlockFile`
 * repairs a missing blank line between the heading and a non-empty body.
 */

/** Parts of a canonical heading, used when rejoining a block file. */
export interface BlockHeading {
  /** Heading text between `# ` and the attribute block. */
  title: string;
  /** Anchor id including the `sec-` prefix, e.g. `sec-methods`. */
  anchor: string;
  /** Role without the `deo-` prefix, e.g. `methods`; omit for no class. */
  type?: string | null;
  /** Ordered class list without the leading dots, role class included. */
  classes?: string[];
}

/** A block file split into heading parts and the remaining body. */
export interface SplitHeading {
  /** Heading title, or `null` when the file has no canonical leading heading. */
  title: string | null;
  /** Anchor id including the `sec-` prefix, or `null` without a heading. */
  anchor: string | null;
  /** Role without the `deo-` prefix; `null` for a heading with no class
   *  or a file with no heading. */
  type: string | null;
  /** Ordered class list without the leading dots; empty without a heading. */
  classes: string[];
  /** Text after the heading line; the whole file when there is no heading. */
  body: string;
}

/** Matches `# <title> {#sec-<short> [ .<class>]*}` on a single line. */
const HEADING_PATTERN = /^# (.+) \{#(sec-[a-z0-9-]+)((?:\s+\.[^\s{}]+)*)\}$/;

/** Matches a canonical heading line, capturing `# ` and the attribute block. */
const HEADING_TAIL_PATTERN = /^(# ).+(\{#sec-[a-z0-9-]+(?:\s+\.[^\s{}]+)*\})$/;

/** Prefix of a `.deo-<type>` role class token. */
const TYPE_PREFIX = 'deo-';

/** Generic section type and its canonical `.doco-section` class. */
const GENERIC_TYPE = 'section';
const GENERIC_CLASS = 'doco-section';

/**
 * Map a heading class token to its section type.
 *
 * @param className - Class without the leading dot, e.g. `deo-methods`;
 *                    `undefined` when the heading carries no class.
 * @returns The generic `'section'` for `.doco-section` and the legacy
 *          `.deo-section`, the role for `.deo-<role>`, or `null` for a
 *          class-less heading.
 */
function classToType(className: string | undefined): string | null {
  if (className === undefined) return null;
  if (className === GENERIC_CLASS || className === `${TYPE_PREFIX}${GENERIC_TYPE}`) {
    return GENERIC_TYPE;
  }
  return className.slice(TYPE_PREFIX.length);
}

/**
 * Parse the class tail of a heading attribute block.
 *
 * @param tail - Whitespace-prefixed `.class` tokens, e.g. ` .a .b`.
 * @returns Ordered class names without the leading dots; empty for a
 *          class-less heading.
 */
function parseClasses(tail: string): string[] {
  const trimmed = tail.trim();
  if (trimmed === '') return [];
  return trimmed.split(/\s+/).map((token) => token.replace(/^\./, ''));
}

/**
 * Pick the role type from an ordered class list.
 *
 * @param classes - Class names without dots.
 * @returns The section type for the first role class, or `null` when no
 *          class names a role.
 */
function typeOfClasses(classes: string[]): string | null {
  const roleClass = classes.find(
    (className) => className.startsWith(TYPE_PREFIX) || className === GENERIC_CLASS,
  );
  return classToType(roleClass);
}

/**
 * Split a block file at its canonical leading heading.
 *
 * Only the first line is considered, so H2 and deeper headings anywhere in
 * the body stay untouched. A file whose first line is not a canonical
 * heading is returned entirely as `body` with all heading parts null.
 * Rejoining the result reproduces the input exactly.
 *
 * @param text - Full block file text.
 * @returns Heading parts plus the remaining body; the whole file as
 *          `body` (and null parts) when there is no leading heading.
 */
export function splitHeading(text: string): SplitHeading {
  const lineEnd = text.indexOf('\n');
  const firstLine = (lineEnd === -1 ? text : text.slice(0, lineEnd)).replace(/\r$/, '');
  const match = HEADING_PATTERN.exec(firstLine);
  if (match === null) {
    return { title: null, anchor: null, type: null, classes: [], body: text };
  }
  const [, title, anchor, tail] = match;
  const classes = parseClasses(tail);
  const body = lineEnd === -1 ? '' : text.slice(lineEnd + 1);
  return { title, anchor, type: typeOfClasses(classes), classes, body };
}

/**
 * Join heading parts and a body into canonical block file text.
 *
 * The heading becomes the file's first line —
 * `# <title> {#<anchor> .doco-section}` for the generic `'section'`
 * type, `# <title> {#<anchor> .deo-<role>}` for a role, and no class
 * when the role is absent or null — followed by the body verbatim, the
 * exact inverse of `splitHeading`. When `classes` is present, the role
 * class is emitted first and the remaining classes follow in their
 * original order, so no class is dropped on a rewrite.
 *
 * @param heading - Heading parts (use literals when the file had no
 *                  leading heading of its own).
 * @param body - Section body, typically the `body` from `splitHeading`.
 * @returns Canonical block file text.
 */
export function joinHeading(heading: BlockHeading, body: string): string {
  const roleClass = heading.type
    ? heading.type === GENERIC_TYPE
      ? GENERIC_CLASS
      : `${TYPE_PREFIX}${heading.type}`
    : null;
  const classes = heading.classes ?? [];
  const ordered: string[] = [];
  if (roleClass !== null) ordered.push(roleClass);
  for (const className of classes) {
    if (className !== roleClass) ordered.push(className);
  }
  const role = ordered.length === 0 ? '' : ordered.map((className) => ` .${className}`).join('');
  return `# ${heading.title} {#${heading.anchor}${role}}\n${body}`;
}

/**
 * Rewrite only the heading title of a block file.
 *
 * The attribute block (anchor and every class token) is copied
 * byte-for-byte, so a legacy `.deo-section` heading stays `.deo-section`,
 * a multi-class heading keeps all of its classes and a class-less heading
 * stays class-less; only the title text changes. Unlike
 * `splitHeading` + `joinHeading`, this never normalizes or reorders the
 * classes.
 *
 * @param text - Full block file text.
 * @param title - New heading title.
 * @returns The file text with only the first line's title replaced, or
 *          `text` unchanged when the first line is not a canonical
 *          heading (the caller handles that case).
 */
export function retitleHeading(text: string, title: string): string {
  const lineEnd = text.indexOf('\n');
  const firstLine = (lineEnd === -1 ? text : text.slice(0, lineEnd)).replace(/\r$/, '');
  const match = HEADING_TAIL_PATTERN.exec(firstLine);
  if (match === null) return text;
  const body = lineEnd === -1 ? '' : text.slice(lineEnd + 1);
  return `${match[1]}${title} ${match[2]}\n${body}`;
}

/**
 * Ensure one blank line between a canonical leading heading and a non-empty
 * body.
 *
 * The heading line and body bytes are kept verbatim: a body that already
 * starts with a newline, a body that is empty or whitespace-only, and a file
 * whose first line is not a canonical heading all come back unchanged.
 *
 * @param text - Full block file text.
 * @returns The file text with a blank line after the heading when the body
 *          was adjacent to it.
 */
export function normalizeBlockFile(text: string): string {
  const lineEnd = text.indexOf('\n');
  if (lineEnd === -1) return text;
  const firstLine = text.slice(0, lineEnd).replace(/\r$/, '');
  if (HEADING_PATTERN.exec(firstLine) === null) return text;
  const body = text.slice(lineEnd + 1);
  if (body.trim() === '' || body.startsWith('\n')) return text;
  return `${text.slice(0, lineEnd + 1)}\n${body}`;
}
