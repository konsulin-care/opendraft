import { describe, expect, it } from 'vitest';
import { tokenizeMarkdown } from '../src/merge/markdown-tokens';

function join(tokens: string[]): string {
  return tokens.join('');
}

const ROUND_TRIP_FIXTURES = [
  '',
  'hello',
  'hello\n',
  '# Title\n\nParagraph one.\n\nParagraph two.\n',
  'line one\r\nline two\r\n\r\n- item\r\n',
  '\n\nleading blanks\n',
  'no trailing newline at all',
  '```\ncode\n\nmore\n```\n\nafter\n',
];

describe('tokenizeMarkdown round-trip', () => {
  it('reproduces the input byte for byte when tokens are joined', () => {
    for (const text of ROUND_TRIP_FIXTURES) {
      expect(join(tokenizeMarkdown(text))).toBe(text);
    }
  });
});

describe('tokenizeMarkdown blocks', () => {
  it('keeps a fenced code block as one token across blank lines', () => {
    const text = 'before\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\nafter\n';
    const tokens = tokenizeMarkdown(text);
    const code = tokens.find((token) => token.startsWith('```ts'));
    expect(code).toBe('```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n');
    expect(tokens.filter((token) => token.includes('const b = 2;'))).toHaveLength(1);
  });

  it('keeps a Quarto ::: fenced div as one token across blank lines', () => {
    const text = 'before\n\n::: {.callout}\nNote one.\n\nNote two.\n:::\n\nafter\n';
    const tokens = tokenizeMarkdown(text);
    const div = tokens.find((token) => token.startsWith(':::'));
    expect(div).toBe('::: {.callout}\nNote one.\n\nNote two.\n:::\n\n');
  });

  it('keeps a pipe table containing blank lines as one token', () => {
    const text = 'before\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| 3 | 4 |\n\nafter\n';
    const tokens = tokenizeMarkdown(text);
    const table = tokens.find((token) => token.startsWith('| A | B |'));
    expect(table).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| 3 | 4 |\n\n');
  });

  it('makes each top-level list item a separate token', () => {
    const text = '- one\n  continued\n- two\n\nAfter.\n';
    const tokens = tokenizeMarkdown(text);
    const items = tokens.filter((token) => /^[-*+]\s/.test(token));
    expect(items).toEqual(['- one\n  continued\n', '- two\n\n']);
  });

  it('makes each include shortcode line a separate token', () => {
    const text = '{{< include _a.md >}}\n{{< include _b.md >}}\n\nAfter.\n';
    const tokens = tokenizeMarkdown(text);
    const includes = tokens.filter((token) => token.startsWith('{{<'));
    expect(includes).toEqual([
      '{{< include _a.md >}}\n',
      '{{< include _b.md >}}\n\n',
    ]);
  });
});
