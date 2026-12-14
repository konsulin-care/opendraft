import { describe, it, expect } from 'vitest';
import {
  CODE_REGISTRY,
  VALIDATION_CODES,
  createCodeRegistry,
  describeCode,
  getCodeDefinition,
  stageForCode,
  type ValidationCodeDefinition,
} from '../src/index.js';

const SAMPLE: ValidationCodeDefinition = {
  code: 'OD101',
  stage: 'project',
  description: 'Project configuration is missing or invalid.',
};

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
