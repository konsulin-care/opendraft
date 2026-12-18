import { describe, expect, it, vi } from 'vitest';
import type { UseDraftResult } from './use-draft';
import { runAction, type ActionContext } from './draft-section-actions';

/** Build a signed-in, installed action context with a stubbed draft. */
function makeContext(overrides: Partial<ActionContext> = {}): ActionContext {
  const draft = {
    finishMerge: vi.fn(async () => undefined),
    save: vi.fn(async () => undefined),
    startNew: vi.fn(async () => undefined),
    showChanges: vi.fn(async () => undefined),
    status: null,
  } as unknown as UseDraftResult;
  return {
    session: { user: 'octocat' },
    owners: [{ login: 'octocat' }],
    draft,
    openGate: vi.fn(),
    startPreview: vi.fn(),
    startRound: vi.fn(),
    openDialog: vi.fn(),
    ...overrides,
  };
}

describe('runAction GATED_ACTIONS', () => {
  it('calls finishMerge for the Finish merge label when signed in with an installed owner', () => {
    const context = makeContext();
    runAction(context, 'Finish merge');
    expect(context.draft.finishMerge).toHaveBeenCalledTimes(1);
  });
});
