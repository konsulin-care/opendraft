import { describe, expect, it } from 'vitest';
import { isIgnoredPath } from '../src/ignore.js';

function reader(files: Record<string, string>) {
  return async (p: string): Promise<string | null> => files[p] ?? null;
}

describe('isIgnoredPath', () => {
  const read = reader({ 'manuscripts/.gitignore': '*\n!*/\n!*qmd\n!*yml' });

  it('keeps whitelisted qmd and yml files', async () => {
    expect(
      await isIgnoredPath(read, 'manuscripts/open-source-infrastructure/blocks/_introduction.qmd'),
    ).toBe(false);
    expect(await isIgnoredPath(read, 'manuscripts/open-source-infrastructure/_quarto.yml')).toBe(
      false,
    );
  });

  it('ignores other files', async () => {
    expect(await isIgnoredPath(read, 'manuscripts/open-source-infrastructure/article.tex')).toBe(
      true,
    );
    expect(await isIgnoredPath(read, 'manuscripts/open-source-infrastructure/article.pdf')).toBe(
      true,
    );
  });

  it('handles ignored dirs and missing gitignores', async () => {
    expect(await isIgnoredPath(reader({ '.gitignore': 'build/' }), 'build/x.qmd')).toBe(true);
    expect(await isIgnoredPath(reader({}), 'a/b.qmd')).toBe(false);
  });
});
