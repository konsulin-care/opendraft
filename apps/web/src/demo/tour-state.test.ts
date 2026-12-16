// @vitest-environment jsdom
/**
 * Tour seen flag tests: the flag lives under the plain `demo-tour-seen` key (the
 * demo storage namespace adds the scenario prefix), marking then clearing it
 * round-trips, and a storage that throws degrades to "not seen".
 */
import { describe, expect, it } from 'vitest';
import { TOUR_SEEN_KEY, clearTourSeen, isTourSeen, markTourSeen } from './tour-state';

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

describe('tour state', () => {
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
