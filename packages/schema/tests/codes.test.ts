import { describe, it, expect } from 'vitest';
import {
  CODE_REGISTRY,
  VALIDATION_CODES,
  createCodeRegistry,
  describeCode,
  getCodeDefinition,
  stageForCode,
  validateAssembly,
  type ValidationCodeDefinition,
} from '../src/index.js';

/** Assert every finding (error or warning) carries a declared code. */
function expectDeclaredCodes(result: ReturnType<typeof validateAssembly>): void {
  for (const finding of [...result.errors, ...result.warnings]) {
    expect(finding.code).toBeDefined();
    expect(CODE_REGISTRY[finding.code as string]).toBeDefined();
  }
}

const SAMPLE: ValidationCodeDefinition = {
  code: 'OD101',
  stage: 'project',
  description: 'Project configuration is missing or invalid.',
};

/** One validateAssembly call per finding kind the registry must cover. */
const FINDING_RESULTS = [
  validateAssembly({
    assembly: '{{< include ../outside/x.qmd >}}',
    blockFiles: {},
    files: [],
  }),
  validateAssembly({
    assembly: ['{{< include blocks/_intro.qmd >}}', '{{< include blocks/_intro.qmd >}}'].join('\n'),
    blockFiles: { 'blocks/_intro.qmd': '# Intro {#sec-other .deo-introduction {-}}\n\nbody' },
    files: ['_intro.qmd', 'intro.qmd', `_${'a'.repeat(41)}.qmd`, '_scratch.qmd'],
  }),
  validateAssembly({
    assembly: '{{< include blocks/_ghost.qmd >}}',
    blockFiles: {},
    files: [],
  }),
  validateAssembly({
    assembly: '{{< include blocks/_missing-heading.qmd >}}',
    blockFiles: { 'blocks/_missing-heading.qmd': 'plain body text' },
    files: ['_missing-heading.qmd'],
  }),
  validateAssembly({
    assembly: '{{< include blocks/_stray.qmd >}}',
    blockFiles: { 'blocks/_stray.qmd': '# Stray {#sec-stray}\n\n# Stray again\n\nbody' },
    files: ['_stray.qmd'],
  }),
  validateAssembly({
    assembly: ['{{< include blocks/_intro.qmd >}}', '{{< include blocks/_other.qmd >}}'].join('\n'),
    blockFiles: {
      'blocks/_intro.qmd': '# Intro {#sec-intro .deo-introduction {-}}\n\nbody',
      'blocks/_other.qmd': '# Other {#sec-intro .doco-section {-}}\n\nbody',
    },
    files: ['_intro.qmd', '_other.qmd'],
  }),
];

describe('validation code registry', () => {
  it('declares every code once with exactly one description', () => {
    const codes = VALIDATION_CODES.map((definition) => definition.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(VALIDATION_CODES.length).toBeGreaterThan(0);

    for (const definition of VALIDATION_CODES) {
      expect(definition.description.trim()).not.toBe('');
      expect(CODE_REGISTRY[definition.code]).toBe(definition);
      expect(describeCode(definition.code)).toBe(definition.description);
    }
  });

  it('rejects a duplicate code', () => {
    expect(() => createCodeRegistry([SAMPLE, { ...SAMPLE }])).toThrow(/duplicate/i);
  });

  it('derives each code stage bucket from its OD prefix', () => {
    const expected = {
      OD1: 'project',
      OD2: 'metadata',
      OD3: 'assembly',
      OD4: 'citekeys',
      OD5: 'rdf',
    } as const;

    for (const definition of VALIDATION_CODES) {
      expect(definition.stage).toBe(expected[definition.code.slice(0, 3) as keyof typeof expected]);
      expect(stageForCode(definition.code)).toBe(definition.stage);
    }
    expect(stageForCode('OD101')).toBe('project');
    expect(stageForCode('OD301')).toBe('assembly');
    expect(stageForCode('OD999')).toBeUndefined();
  });

  it('looks up an undeclared code as undefined and a declared code by description', () => {
    expect(describeCode('OD999')).toBeUndefined();
    expect(getCodeDefinition('OD999')).toBeUndefined();
    expect(describeCode('OD101')).toBe('Project configuration is missing or invalid.');
    expect(getCodeDefinition('OD101')).toEqual(SAMPLE);
  });
});

describe('validateAssembly: finding codes', () => {
  it('gives every error and warning a code declared in the registry', () => {
    for (const result of FINDING_RESULTS) {
      expect(result.errors.length + result.warnings.length).toBeGreaterThan(0);
      expectDeclaredCodes(result);
    }
  });

  it('shares one code between two different heading-class violations', () => {
    const result = validateAssembly({
      assembly: ['{{< include blocks/_intro.qmd >}}', '{{< include blocks/_other.qmd >}}'].join('\n'),
      blockFiles: {
        'blocks/_intro.qmd': '# Intro {#sec-intro .deo-bogus}\n\nbody',
        'blocks/_other.qmd': '# Other {#sec-other .deo-wrong}\n\nbody',
      },
      files: ['_intro.qmd', '_other.qmd'],
    });

    const classErrors = result.errors.filter((error) => error.message.includes('unknown heading class'));
    expect(classErrors).toHaveLength(2);
    expect(classErrors[0].code).toBe(classErrors[1].code);
    expect(classErrors[0].code).toBeDefined();
  });

  it('gives a duplicate anchor a code distinct from the heading-class code', () => {
    const result = validateAssembly({
      assembly: ['{{< include blocks/_intro.qmd >}}', '{{< include blocks/_other.qmd >}}'].join('\n'),
      blockFiles: {
        'blocks/_intro.qmd': '# Intro {#sec-intro .deo-bogus}\n\nbody',
        'blocks/_other.qmd': '# Other {#sec-intro .doco-section {-}}\n\nbody',
      },
      files: ['_intro.qmd', '_other.qmd'],
    });

    const classError = result.errors.find((error) => error.message.includes('unknown heading class'));
    const duplicate = result.errors.find((error) => error.message.includes('duplicate anchor'));
    expect(classError?.code).toBeDefined();
    expect(duplicate?.code).toBeDefined();
    expect(duplicate?.code).not.toBe(classError?.code);
  });
});
