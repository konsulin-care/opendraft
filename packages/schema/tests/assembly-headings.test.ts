import { describe, it, expect } from 'vitest';
import { analyzeBlockHeading } from '../src/assembly-headings.js';

const PATH = 'blocks/_methods.qmd';

describe('analyzeBlockHeading: class rule', () => {
  it('accepts non-role classes such as .unnumbered, .wide and .columns', () => {
    const result = analyzeBlockHeading(
      PATH,
      '# Methods {#sec-methods .unnumbered .wide .columns}\n\nbody',
    );

    expect(result.errors).toEqual([]);
  });

  it('accepts .doco-section and .deo-<role> classes from SECTION_ROLES', () => {
    const generic = analyzeBlockHeading(PATH, '# Methods {#sec-methods .doco-section}\n\nbody');
    const role = analyzeBlockHeading(PATH, '# Methods {#sec-methods .deo-methods}\n\nbody');

    expect(generic.errors).toEqual([]);
    expect(role.errors).toEqual([]);
  });

  it('rejects a .deo-<role> class whose role is not in SECTION_ROLES and names the class', () => {
    const result = analyzeBlockHeading(PATH, '# Methods {#sec-methods .deo-bogus}\n\nbody');

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('.deo-bogus');
    expect(result.errors[0].code).toBe('OD308');
  });

  it('still reports the anchor of the first level-1 heading', () => {
    const result = analyzeBlockHeading(
      PATH,
      '# Methods {#sec-methods .deo-methods .unnumbered .wide}\n\nbody',
    );

    expect(result.anchor).toBe('sec-methods');
    expect(result.errors).toEqual([]);
  });
});

describe('analyzeBlockHeading: heading warnings', () => {
  it('codes a missing heading as OD309', () => {
    const result = analyzeBlockHeading(PATH, 'plain body text\nsecond line');

    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].code).toBe('OD309');
  });

  it('codes a level-1 heading in the body as OD310', () => {
    const result = analyzeBlockHeading(PATH, '# Methods {#sec-methods}\n\n# Stray\n\nbody');

    expect(result.warnings.some((warning) => warning.code === 'OD310')).toBe(true);
  });
});

describe('analyzeBlockHeading: {-} unnumbered token', () => {
  it('parses anchor and class from a heading with a {-} unnumbered token', () => {
    const result = analyzeBlockHeading(
      PATH,
      '# Declarations {#sec-declarations .doco-section {-}}\n\nbody',
    );

    expect(result.anchor).toBe('sec-declarations');
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});
