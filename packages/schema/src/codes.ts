/**
 * Stable validation finding codes.
 *
 * A code identifies a violation *kind*, never a particular wording of its
 * message. Rewording a message must therefore never change a code. The
 * numeric prefix selects the validation stage:
 *
 * - `OD1xx` project
 * - `OD2xx` metadata
 * - `OD3xx` assembly and headings
 * - `OD4xx` citekeys
 * - `OD5xx` RDF
 *
 * This module is intentionally dependency-free (no node builtins) so the
 * package remains safe to bundle for the browser.
 */

/** Validation stage a finding belongs to. */
export type ValidationStage = 'project' | 'metadata' | 'assembly' | 'citekeys' | 'rdf';

/** One declared validation code and its stable meaning. */
export interface ValidationCodeDefinition {
  /** Stable `OD<stage><nnn>` identifier. */
  readonly code: string;
  /** Stage bucket the code belongs to. */
  readonly stage: ValidationStage;
  /** Human-readable description of the violation kind. */
  readonly description: string;
}

/** An immutable registry of validation code definitions. */
export interface ValidationCodeRegistry {
  /** Declarations in declaration order. */
  readonly definitions: readonly ValidationCodeDefinition[];
  /** Definitions keyed by code. */
  readonly byCode: Readonly<Record<string, ValidationCodeDefinition>>;
}

/** Stage selected by the first digit of an `OD<stage><nnn>` code. */
export const STAGE_BY_PREFIX: Readonly<Record<string, ValidationStage>> = Object.freeze({
  '1': 'project',
  '2': 'metadata',
  '3': 'assembly',
  '4': 'citekeys',
  '5': 'rdf',
});

/** Shape shared by every validation code: `OD`, stage digit, two digits. */
const CODE_PATTERN = /^OD([1-5])\d{2}$/;

/**
 * Derive the stage bucket from a validation code's numeric prefix.
 *
 * @param code - Candidate code such as `OD301`.
 * @returns The matching stage, or `undefined` when the code is undeclared.
 */
export function stageForCode(code: string): ValidationStage | undefined {
  const match = CODE_PATTERN.exec(code);
  return match === null ? undefined : STAGE_BY_PREFIX[match[1]];
}

/**
 * Build an immutable code registry, rejecting malformed, empty and
 * duplicate declarations.
 *
 * @param definitions - Code declarations to register.
 * @returns Frozen definitions and a code-keyed lookup.
 * @throws When a code is malformed, mismatches its stage, has no
 * description, or is declared more than once.
 */
export function createCodeRegistry(
  definitions: readonly ValidationCodeDefinition[],
): ValidationCodeRegistry {
  const byCode: Record<string, ValidationCodeDefinition> = {};
  const frozen: ValidationCodeDefinition[] = [];

  for (const definition of definitions) {
    const expectedStage = stageForCode(definition.code);
    if (expectedStage === undefined) {
      throw new Error(`invalid validation code: ${definition.code}`);
    }
    if (definition.stage !== expectedStage) {
      throw new Error(
        `validation code ${definition.code} belongs to stage ${expectedStage}, not ${definition.stage}`,
      );
    }
    if (definition.description.trim() === '') {
      throw new Error(`validation code ${definition.code} has no description`);
    }
    if (Object.prototype.hasOwnProperty.call(byCode, definition.code)) {
      throw new Error(`duplicate validation code: ${definition.code}`);
    }

    const registered: ValidationCodeDefinition = Object.freeze({ ...definition });
    byCode[definition.code] = registered;
    frozen.push(registered);
  }

  return Object.freeze({
    definitions: Object.freeze(frozen),
    byCode: Object.freeze(byCode),
  });
}

/** All codes declared by the validation stack. */
const DECLARED_CODES: readonly ValidationCodeDefinition[] = [
  {
    code: 'OD101',
    stage: 'project',
    description: 'Project configuration is missing or invalid.',
  },
  {
    code: 'OD102',
    stage: 'project',
    description: 'A manuscript id does not match its directory name.',
  },
  {
    code: 'OD103',
    stage: 'project',
    description: 'The shared references bibliography is missing.',
  },
  {
    code: 'OD104',
    stage: 'project',
    description: 'The project pins a protocol revision that cannot be resolved.',
  },

  {
    code: 'OD201',
    stage: 'metadata',
    description: 'A metadata document does not satisfy its schema.',
  },
  {
    code: 'OD202',
    stage: 'metadata',
    description: 'A metadata document is not valid YAML.',
  },
  {
    code: 'OD203',
    stage: 'metadata',
    description: 'A required manuscript file is missing.',
  },
  {
    code: 'OD204',
    stage: 'metadata',
    description: 'A manuscript identifier does not match the allowed pattern.',
  },
  {
    code: 'OD205',
    stage: 'metadata',
    description: 'A publish-level metadata requirement is not met.',
  },
  {
    code: 'OD206',
    stage: 'metadata',
    description: 'Author metadata has an integrity problem.',
  },
  {
    code: 'OD207',
    stage: 'metadata',
    description: 'A publication identity does not match the registered repository.',
  },

  {
    code: 'OD301',
    stage: 'assembly',
    description: 'An assembly include path is invalid.',
  },
  {
    code: 'OD302',
    stage: 'assembly',
    description: 'An assembly include is duplicated.',
  },
  {
    code: 'OD303',
    stage: 'assembly',
    description: 'An included block file is missing.',
  },
  {
    code: 'OD304',
    stage: 'assembly',
    description: 'A block file name is invalid.',
  },
  {
    code: 'OD305',
    stage: 'assembly',
    description: 'A block file uses a legacy unprefixed name.',
  },
  {
    code: 'OD306',
    stage: 'assembly',
    description: 'A block file is not referenced by the assembly.',
  },
  {
    code: 'OD307',
    stage: 'assembly',
    description: 'Two included blocks share a heading anchor.',
  },
  {
    code: 'OD308',
    stage: 'assembly',
    description: 'A block heading uses an unknown class.',
  },
  {
    code: 'OD309',
    stage: 'assembly',
    description: 'A block has no heading.',
  },
  {
    code: 'OD310',
    stage: 'assembly',
    description: 'A block body contains a level-one heading after its first line.',
  },
  {
    code: 'OD311',
    stage: 'assembly',
    description: 'A section heading token is malformed.',
  },
  {
    code: 'OD401',
    stage: 'citekeys',
    description: 'A cited key is not defined in the bibliography.',
  },
  {
    code: 'OD402',
    stage: 'citekeys',
    description: 'A bibliography file cannot be parsed.',
  },
  {
    code: 'OD403',
    stage: 'citekeys',
    description: 'The bibliography named by the article is missing.',
  },
  {
    code: 'OD501',
    stage: 'rdf',
    description: 'An RDF graph violates the pinned protocol shapes.',
  },
  {
    code: 'OD502',
    stage: 'rdf',
    description: 'The RDF stage was skipped.',
  },
  {
    code: 'OD503',
    stage: 'rdf',
    description: 'The pinned protocol revision is unavailable.',
  },
  {
    code: 'OD504',
    stage: 'rdf',
    description: 'The pinned protocol revision is incompatible.',
  },
];

const REGISTRY = createCodeRegistry(DECLARED_CODES);

/** Every declared code, in declaration order. */
export const VALIDATION_CODES: readonly ValidationCodeDefinition[] = REGISTRY.definitions;

/** Declared code definitions keyed by code. */
export const CODE_REGISTRY: Readonly<Record<string, ValidationCodeDefinition>> = REGISTRY.byCode;

/** Alias for {@link CODE_REGISTRY}. */
export const CODES: Readonly<Record<string, ValidationCodeDefinition>> = CODE_REGISTRY;

/** Descriptions keyed by declared code. */
export const CODE_DESCRIPTIONS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(VALIDATION_CODES.map((definition) => [definition.code, definition.description])),
);

/**
 * Look up a declared code definition.
 *
 * @param code - Candidate code such as `OD301`.
 * @returns The definition, or `undefined` when the code is not declared.
 */
export function getCodeDefinition(code: string): ValidationCodeDefinition | undefined {
  return CODE_REGISTRY[code];
}

/**
 * Look up the description of a declared code.
 *
 * @param code - Candidate code such as `OD301`.
 * @returns The description, or `undefined` when the code is not declared.
 */
export function describeCode(code: string): string | undefined {
  return getCodeDefinition(code)?.description;
}

/**
 * Look up the stage bucket of a declared code.
 *
 * @param code - Candidate code such as `OD301`.
 * @returns The stage, or `undefined` when the code is not declared.
 */
export function codeStage(code: string): ValidationStage | undefined {
  return getCodeDefinition(code)?.stage ?? stageForCode(code);
}
