import type { Processor, Transformer } from 'unified';

/** Inline footnote opener: remark escapes the bracket after the caret. */
const INLINE_NOTE_OPEN = /\^\\\[/g;
/** Include/shortcode span, e.g. `{{< include _x.qmd >}}`. */
const SHORTCODE = /\{\{<[\s\S]*?>\}\}/g;
/** Inline math span, e.g. `$x_1$`. */
const INLINE_MATH = /\$(?:\\.|[^$\n])+\$/g;
/** Cross-reference number tilde, e.g. `Fig.~1`. */
const CROSSREF_TILDE = /\\~(?=\d)/g;

/**
 * Strip backslash escapes that remark-stringify adds inside Pandoc/Quarto
 * inline syntax.
 *
 * remark-stringify escapes characters that could start markdown constructs
 * (brackets after `^`, underscores in shortcodes and math, tildes before
 * digits). Pandoc treats those characters literally, so the escapes break
 * round-trip fidelity with the raw `.qmd` text.
 *
 * @param text - The escaped markdown string.
 * @returns The string with Pandoc inline escapes removed.
 */
export function stripPandocEscapes(text: string): string {
  let result = text;
  // `^\[note]` -> `^[note]`.
  result = result.replace(INLINE_NOTE_OPEN, '^[');
  // Underscores inside shortcodes and inline math are literal.
  result = result.replace(SHORTCODE, (match) => match.replace(/\\_/g, '_'));
  result = result.replace(INLINE_MATH, (match) => match.replace(/\\_/g, '_'));
  // `Fig.\~1` -> `Fig.~1`.
  result = result.replace(CROSSREF_TILDE, '~');
  return result;
}

/**
 * Remark plugin that prevents Pandoc inline syntax from gaining backslash
 * escapes during serialization.
 *
 * Wraps the remark-stringify compiler and strips the added escapes from
 * the serialized markdown output.
 *
 * @returns The unified attacher wrapping the active compiler.
 */
export function pandocInlineRemarkPlugin(this: Processor): Transformer {
  return () => {
    // Wrap the compiler set by remark-stringify.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const proc = this as any;
    const originalCompiler = proc?.compiler;
    if (typeof originalCompiler !== 'function') return;

    proc.compiler = (tree: unknown) => {
      const markdown: string = originalCompiler.call(proc, tree);
      return stripPandocEscapes(markdown);
    };
  };
}
