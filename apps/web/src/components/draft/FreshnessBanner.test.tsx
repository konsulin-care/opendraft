// @vitest-environment jsdom
/**
 * Freshness banner tests: the behind notice with an Update button, the hidden
 * states, the in-flight disabled button and the resolve-conflicts prompt.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { Freshness } from '../../suggest/freshness';
import type { UpdateDraftResult } from '../../suggest/update-draft';
import { FreshnessBanner } from './FreshnessBanner';

const BEHIND_ONE: Freshness = { state: 'behind', behindBy: 1, upstreamSha: 'sha-1' };
const BEHIND_THREE: Freshness = { state: 'behind', behindBy: 3, upstreamSha: 'sha-3' };
const FRESH: Freshness = { state: 'fresh', behindBy: 0, upstreamSha: 'sha-1' };

/** Deferred promise with an externally controlled resolver. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('FreshnessBanner hidden states', () => {
  it('renders nothing for a null freshness', () => {
    const { container } = render(
      <FreshnessBanner
        freshness={null}
        defaultBranch="main"
        onUpdate={vi.fn(async (): Promise<UpdateDraftResult> => ({ kind: 'current' }))}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when fresh', () => {
    const { container } = render(
      <FreshnessBanner
        freshness={FRESH}
        defaultBranch="main"
        onUpdate={vi.fn(async (): Promise<UpdateDraftResult> => ({ kind: 'current' }))}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when unknown', () => {
    const { container } = render(
      <FreshnessBanner
        freshness={{ state: 'unknown' }}
        defaultBranch="main"
        onUpdate={vi.fn(async (): Promise<UpdateDraftResult> => ({ kind: 'current' }))}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when rate limited', () => {
    const { container } = render(
      <FreshnessBanner
        freshness={{ state: 'rate-limited', retryAfterMs: 30_000 }}
        defaultBranch="main"
        onUpdate={vi.fn(async (): Promise<UpdateDraftResult> => ({ kind: 'current' }))}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('FreshnessBanner behind notice', () => {
  it('shows the plural change count with an Update button', () => {
    render(
      <FreshnessBanner
        freshness={BEHIND_THREE}
        defaultBranch="main"
        onUpdate={vi.fn(async (): Promise<UpdateDraftResult> => ({ kind: 'current' }))}
      />,
    );
    expect(screen.getByText('main has 3 new changes')).toBeInTheDocument();
    expect(screen.getByTestId('freshness-update')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument();
  });

  it('shows the singular change count for one commit', () => {
    render(
      <FreshnessBanner
        freshness={BEHIND_ONE}
        defaultBranch="main"
        onUpdate={vi.fn(async (): Promise<UpdateDraftResult> => ({ kind: 'current' }))}
      />,
    );
    expect(screen.getByText('main has 1 new change')).toBeInTheDocument();
  });
});

describe('FreshnessBanner update action', () => {
  it('calls onUpdate and disables the button while it runs', async () => {
    const pending = deferred<UpdateDraftResult>();
    const onUpdate = vi.fn(() => pending.promise);
    render(
      <FreshnessBanner freshness={BEHIND_THREE} defaultBranch="main" onUpdate={onUpdate} />,
    );

    const updateButton = screen.getByTestId('freshness-update');
    expect(updateButton).toHaveTextContent('Update');
    fireEvent.click(updateButton);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Update' })).toBeDisabled();

    pending.resolve({ kind: 'updated' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Update' })).not.toBeDisabled(),
    );
  });

  it('shows the resolve-conflicts prompt when the update is conflicted', async () => {
    const onUpdate = vi.fn(async (): Promise<UpdateDraftResult> => ({
      kind: 'conflicted',
      count: 2,
    }));
    const onOpenConflicts = vi.fn();
    render(
      <FreshnessBanner
        freshness={BEHIND_THREE}
        defaultBranch="main"
        onUpdate={onUpdate}
        onOpenConflicts={onOpenConflicts}
      />,
    );

    fireEvent.click(screen.getByTestId('freshness-update'));
    expect(
      await screen.findByText('main changed the same blocks — resolve 2 conflicts to continue'),
    ).toBeInTheDocument();

    const resolveButton = screen.getByTestId('freshness-resolve');
    expect(resolveButton).toHaveTextContent('Resolve');
    fireEvent.click(resolveButton);
    expect(onOpenConflicts).toHaveBeenCalledTimes(1);
  });
});
