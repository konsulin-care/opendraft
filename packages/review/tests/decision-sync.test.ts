import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { REVIEW_DECISIONS } from '../src/session-io';

interface DecisionSchema {
  properties?: {
    items?: {
      items?: {
        oneOf?: {
          properties?: {
            decision?: { enum?: unknown[] };
          };
        }[];
      };
    };
  };
}

/**
 * Read the decision enum from the review JSON schema.
 *
 * @returns The raw enum values declared for a response decision.
 */
function schemaDecisions(): unknown[] {
  const path = fileURLToPath(
    new URL('../../schema/schemas/review.schema.json', import.meta.url),
  );
  const schema = JSON.parse(readFileSync(path, 'utf8')) as DecisionSchema;
  const variants = schema.properties?.items?.items?.oneOf ?? [];
  for (const variant of variants) {
    const values = variant.properties?.decision?.enum;
    if (values !== undefined) return values;
  }
  return [];
}

describe('REVIEW_DECISIONS', () => {
  it('equals the decision enum of review.schema.json in the same order', () => {
    expect([...REVIEW_DECISIONS]).toEqual(schemaDecisions());
  });
});
