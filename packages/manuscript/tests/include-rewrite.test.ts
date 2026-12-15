import { describe, expect, it } from 'vitest';
import { rewriteIncludeLine, rewriteLegacyIncludes } from '../src/include-rewrite';

/** Canonical include line used by the fixtures. */
const CANONICAL = '{{< include blocks/_intro.qmd >}}';

describe('rewriteIncludeLine', () => {
  it('prefixes a bare legacy block file with blocks/', () => {
    expect(rewriteIncludeLine('{{< include _intro.qmd >}}')).toBe(CANONICAL);
  });

  it('adds the underscore to a blocks/ include that names the legacy file', () => {
    expect(rewriteIncludeLine('{{< include blocks/intro.qmd >}}')).toBe(CANONICAL);
  });

  it('leaves an already canonical include byte-identical', () => {
    expect(rewriteIncludeLine(CANONICAL)).toBe(CANONICAL);
  });

  it('leaves a non-block include untouched', () => {
    expect(rewriteIncludeLine('{{< include ../shared/methods.qmd >}}')).toBe(
      '{{< include ../shared/methods.qmd >}}',
    );
  });
});

describe('rewriteLegacyIncludes', () => {
  it('rewrites every legacy block include and keeps the rest of the assembly', () => {
    const article = [
      '---',
      'title: Demo',
      '---',
      '',
      '{{< include _intro.qmd >}}',
      '',
      '{{< include blocks/methods.qmd >}}',
      '',
      'See @sec-intro.',
      '',
    ].join('\n');

    const updated = rewriteLegacyIncludes(article);

    expect(updated).toContain(CANONICAL);
    expect(updated).toContain('{{< include blocks/_methods.qmd >}}');
    expect(updated).toContain('See @sec-intro.');
    expect(updated).not.toContain('{{< include _intro.qmd >}}');
    expect(updated).not.toContain('blocks/methods.qmd');
  });

  it('is idempotent on a second run', () => {
    const article = `{{< include _intro.qmd >}}\n`;

    const once = rewriteLegacyIncludes(article);
    const twice = rewriteLegacyIncludes(once);

    expect(twice).toBe(once);
  });
});
