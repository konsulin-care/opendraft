// @vitest-environment node
/**
 * Brand asset tests: the shared open-book icon that serves as logo, favicon and
 * PWA icon, plus the favicon link in the document head.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Read a file next to this test file. */
function read(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
}

const icon = read('./public/icon.svg');
const html = read('./index.html');
const robots = read('./public/robots.txt');

/** Path data of the lucide book-open-text glyph used by the header mark. */
const BOOK_PATHS = [
  'M12 5v16',
  'M16 13h2',
  'M16 9h2',
  'M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z',
  'M6 13h2',
  'M6 9h2',
];

describe('brand icon', () => {
  it('draws a white rounded square on a 512 canvas', () => {
    expect(icon).toContain('viewBox="0 0 512 512"');

    const background = icon.match(/<rect\b[^>]*>/)?.[0] ?? '';
    expect(background).toContain('width="512"');
    expect(background).toContain('height="512"');
    expect(background).toContain('rx="96"');
    expect(background).toContain('fill="#ffffff"');
  });

  it('strokes the header book glyph in the editor text color', () => {
    const glyph = icon.match(/<g\b[^>]*>/)?.[0] ?? '';
    expect(glyph).toContain('fill="none"');
    expect(glyph).toContain('stroke="#212529"');

    for (const path of BOOK_PATHS) {
      expect(icon).toContain(`d="${path}"`);
    }
  });
});

describe('favicon link', () => {
  it('links the svg icon from the document head', () => {
    expect(html).toMatch(
      /<link\b[^>]*rel="icon"[^>]*type="image\/svg\+xml"[^>]*href="\/icon\.svg"[^>]*>/,
    );
  });
});

describe('robots.txt', () => {
  it('disallows the demo and storybook showcases for all agents', () => {
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Disallow: /@demo');
    expect(robots).toContain('Disallow: /@storybook');
  });
});
