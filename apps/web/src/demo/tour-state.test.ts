// @vitest-environment jsdom
/**
 * Tour state tests: the seen flag and step index live under plain keys (the
 * demo storage namespace adds the scenario prefix), marking, writing and
 * clearing round-trip, and a storage that throws degrades to defaults.
 */
import { describe, expect, it } from 'vitest';
import {
  TOUR_SEEN_KEY,
  TOUR_STEP_KEY,
  clearTourSeen,
  clearTourStep,
  isTourSeen,
  markTourSeen,
  readTourStep,
  writeTourStep,
} from './tour-state';

/** In-memory storage stub covering the methods the helper uses. */
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

/** Storage whose every method throws, as in private-mode browsers. */
const throwingStorage = {
  getItem: (): string | null => {
    throw new Error('storage disabled');
  },
  setItem: (): void => {
    throw new Error('storage disabled');
  },
  removeItem: (): void => {
    throw new Error('storage disabled');
  },
};

describe('tour seen flag', () => {
  it('reads false on empty storage and true after marking the plain key', () => {
    const storage = memoryStorage();
    expect(isTourSeen(storage)).toBe(false);

    markTourSeen(storage);

    expect(storage.data.get(TOUR_SEEN_KEY)).toBe('1');
    expect(TOUR_SEEN_KEY).toBe('demo-tour-seen');
    expect(isTourSeen(storage)).toBe(true);
  });

  it('clears the flag so the tour counts as unseen again', () => {
    const storage = memoryStorage();
    markTourSeen(storage);

    clearTourSeen(storage);

    expect(isTourSeen(storage)).toBe(false);
    expect(storage.data.has(TOUR_SEEN_KEY)).toBe(false);
  });

  it('degrades to unseen when storage throws', () => {
    expect(() => markTourSeen(throwingStorage)).not.toThrow();
    expect(() => clearTourSeen(throwingStorage)).not.toThrow();
    expect(isTourSeen(throwingStorage)).toBe(false);
  });
});

describe('tour progress', () => {
  it('reads zero on empty storage and round-trips a written step index', () => {
    const storage = memoryStorage();
    expect(readTourStep(storage)).toBe(0);

    writeTourStep(2, storage);

    expect(storage.data.get(TOUR_STEP_KEY)).toBe('2');
    expect(TOUR_STEP_KEY).toBe('demo-tour-step');
    expect(readTourStep(storage)).toBe(2);
  });

  it('clears stored progress and ignores invalid values', () => {
    const storage = memoryStorage();
    writeTourStep(3, storage);

    clearTourStep(storage);
    expect(storage.data.has(TOUR_STEP_KEY)).toBe(false);
    expect(readTourStep(storage)).toBe(0);

    storage.setItem(TOUR_STEP_KEY, 'not-a-number');
    expect(readTourStep(storage)).toBe(0);
    storage.setItem(TOUR_STEP_KEY, '-1');
    expect(readTourStep(storage)).toBe(0);
  });

  it('degrades tour progress to the first step when storage throws', () => {
    expect(() => writeTourStep(2, throwingStorage)).not.toThrow();
    expect(() => clearTourStep(throwingStorage)).not.toThrow();
    expect(readTourStep(throwingStorage)).toBe(0);
  });
});
