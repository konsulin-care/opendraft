// @vitest-environment jsdom
/**
 * The shared setup file raises Testing Library's async query default so
 * waitFor / findBy* calls survive the pre-push CPU contention.
 */
import { describe, expect, it } from 'vitest';
import { getConfig } from '@testing-library/react';

describe('shared test setup', () => {
  it('raises the async query timeout default to 5000 ms', () => {
    expect(getConfig().asyncUtilTimeout).toBe(5000);
  });
});
