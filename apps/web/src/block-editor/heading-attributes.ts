/**
 * Pandoc heading attribute blocks.
 *
 * A heading may end with a Pandoc attribute block such as
 * `{#sec-methods .deo-methods .wide}`, `{-}` or `{}`. The block is part
 * of the document text, so serialization must keep it byte-for-byte;
 * the WYSIWYG view hides it and applies the parsed id and classes to
 * the rendered heading element instead.
 */
import { Plugin } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';

/** A parsed trailing Pandoc attribute block. */
export interface HeadingAttributes {
  /** `#id` value without the hash, or null when absent. */
  id: string | null;
  /** Ordered `.class` values without the dot. */
  classes: string[];
  /** True for `{-}` / `.unnumbered`: the heading is unnumbered. */
  unnumbered: boolean;
  /** Raw attribute block text, braces included. */
  text: string;
  /** Offset of the opening brace inside the parsed text. */
  from: number;
  /** Offset just past the closing brace. */
  to: number;
}

/** Trailing `{...}` block with no nested braces. */
const TRAILING_BLOCK = /\{([^{}]*)\}\s*$/;
/** `#id` token. */
const ID_TOKEN = /^#([^\s#.{}]+)$/;
/** `.class` token. */
const CLASS_TOKEN = /^\.([^\s#.{}]+)$/;
/** `-` token marks an unnumbered heading. */
const UNNUMBERED_TOKEN = /^-+$/;

/**
 * Parse the trailing Pandoc attribute block of a heading's text.
 *
 * Only a block at the very end of the text is considered, and only
 * when it follows whitespace or starts the text. Tokens other than
 * `#id`, `.class` and `-` make the block invalid (returns null) so a
 * literal brace in prose is not mistaken for attributes.
 *
 * @param text - Heading text, e.g. `Results {#sec-results .wide}`.
 * @returns The parsed attributes and range, or null without a block.
 */
export function parseHeadingAttributes(text: string): HeadingAttributes | null {
  const match = TRAILING_BLOCK.exec(text);
  if (match === null) return null;
  const from = match.index;
  if (from > 0 && !/\s/.test(text[from - 1] ?? '')) return null;
  const raw = match[0].trimEnd();
  const body = match[1] ?? '';
  const tokens = body.trim() === '' ? [] : body.trim().split(/\s+/);
  let id: string | null = null;
  let unnumbered = false;
  const classes: string[] = [];
  for (const token of tokens) {
    const idMatch = ID_TOKEN.exec(token);
    if (idMatch !== null) {
      if (id !== null) return null;
      id = idMatch[1] ?? null;
      continue;
    }
    const classMatch = CLASS_TOKEN.exec(token);
    if (classMatch !== null) {
      const className = classMatch[1];
      if (className !== undefined) {
        classes.push(className);
        if (className === 'unnumbered') unnumbered = true;
      }
      continue;
    }
    if (UNNUMBERED_TOKEN.test(token)) {
      unnumbered = true;
      continue;
    }
    return null;
  }
  return { id, classes, unnumbered, text: raw, from, to: from + raw.length };
}

/**
 * Strip a trailing attribute block from heading text.
 *
 * @param text - Heading text, with or without an attribute block.
 * @returns The heading title without the block, trailing space removed.
 */
export function headingTitle(text: string): string {
  const attributes = parseHeadingAttributes(text);
  if (attributes === null) return text.trim();
  return text.slice(0, attributes.from).trimEnd();
}

/**
 * Build the Pandoc-style automatic identifier for a heading title.
 *
 * @param title - Heading title with the attribute block already removed.
 * @returns A lowercase hyphenated slug; empty for an empty title.
 */
export function slugHeadingTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}

/**
 * Resolve the id a heading should expose to Milkdown's id syncer.
 *
 * @param text - Heading text, attribute block included.
 * @returns The block's `#id` when present, otherwise the title slug.
 */
export function headingId(text: string): string {
  return parseHeadingAttributes(text)?.id ?? slugHeadingTitle(headingTitle(text));
}

/** Class applied to the hidden attribute-block text in the editor. */
export const HEADING_ATTRIBUTE_CLASS = 'pandoc-heading-attribute';

/**
 * ProseMirror plugin that hides heading attribute text and applies the
 * parsed id and classes to the heading element.
 *
 * The document itself is never touched: serialization still emits the
 * attribute block verbatim, while an inline decoration hides it and a
 * node decoration carries the id and classes for CSS and tests.
 *
 * @returns The configured ProseMirror plugin.
 */
export const headingAttributeDecoration = $prose(
  () =>
    new Plugin({
      props: {
        decorations(state) {
          const decos: Decoration[] = [];
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'heading') return;
            const text = node.textContent;
            const attributes = parseHeadingAttributes(text);
            if (attributes === null) return;
            const nodeAttrs: Record<string, string> = {};
            if (attributes.id !== null) nodeAttrs['id'] = attributes.id;
            if (attributes.classes.length > 0) nodeAttrs['class'] = attributes.classes.join(' ');
            if (Object.keys(nodeAttrs).length > 0) {
              decos.push(Decoration.node(pos, pos + node.nodeSize, nodeAttrs));
            }
            decos.push(
              Decoration.inline(pos + 1 + attributes.from, pos + 1 + attributes.to, {
                class: HEADING_ATTRIBUTE_CLASS,
              }),
            );
          });
          return DecorationSet.create(state.doc, decos);
        },
      },
    }),
);
