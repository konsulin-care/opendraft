/**
 * stopTranscribing tests: saving staged work, clearing the source, switching
 * the mode and keeping everything intact when the save fails.
 */
import { describe, expect, it, vi } from 'vitest';

import { stopTranscribing } from './stop-transcribing';

type StopReview = Parameters<typeof stopTranscribing>[0];

type ReviewStub = StopReview & {
  save: ReturnType<typeof vi.fn>;
  setSessionMeta: ReturnType<typeof vi.fn>;
};

/** Build a review stub with the given unsaved count and save outcome. */
function reviewWith(unsavedCount: number, save: () => Promise<unknown>): ReviewStub {
  return {
    unsavedCount,
    save: vi.fn(save),
    setSessionMeta: vi.fn(),
  } as unknown as ReviewStub;
}

describe('stopTranscribing success', () => {
  it('saves unsaved work before clearing the from source and switching to editing', async () => {
    const review = reviewWith(2, async () => ({ ok: true }));
    const setMode = vi.fn();
    const order: string[] = [];
    review.save.mockImplementation(async () => {
      order.push('save');
      return { ok: true };
    });
    review.setSessionMeta.mockImplementation(() => order.push('clear'));
    setMode.mockImplementation(() => order.push('editing'));

    const messages = await stopTranscribing(review, setMode);

    expect(messages).toEqual([]);
    expect(order).toEqual(['save', 'clear', 'editing']);
    expect(review.setSessionMeta).toHaveBeenCalledWith({ from: undefined });
    expect(setMode).toHaveBeenCalledWith('editing');
  });

  it('skips the save when nothing is unsaved but still clears the source', async () => {
    const review = reviewWith(0, async () => ({ ok: true }));
    const setMode = vi.fn();

    const messages = await stopTranscribing(review, setMode);

    expect(messages).toEqual([]);
    expect(review.save).not.toHaveBeenCalled();
    expect(review.setSessionMeta).toHaveBeenCalledWith({ from: undefined });
    expect(setMode).toHaveBeenCalledWith('editing');
  });
});

describe('stopTranscribing failure', () => {
  it('returns the save failure messages and leaves the source and mode untouched', async () => {
    const review = reviewWith(1, async () => ({
      ok: false,
      kind: 'invalid',
      errors: ['Missing title'],
    }));
    const setMode = vi.fn();

    const messages = await stopTranscribing(review, setMode);

    expect(messages).toEqual(['Missing title']);
    expect(review.setSessionMeta).not.toHaveBeenCalled();
    expect(setMode).not.toHaveBeenCalled();
  });

  it('returns a generic message and keeps the source when the save throws', async () => {
    const review = reviewWith(1, async () => {
      throw new Error('offline');
    });
    const setMode = vi.fn();

    const messages = await stopTranscribing(review, setMode);

    expect(messages).toEqual(['Review save failed']);
    expect(review.setSessionMeta).not.toHaveBeenCalled();
    expect(setMode).not.toHaveBeenCalled();
  });
});
