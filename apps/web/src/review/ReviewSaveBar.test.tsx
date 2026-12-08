// @vitest-environment jsdom
/**
 * ReviewSaveBar tests: the unsaved counter and the Save button, "Save &
 * publish" for push users with accepted suggestions staged, and the conflict
 * and validation errors a failed save reports.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ReviewSaveBar } from './ReviewSaveBar';
import type { SaveBarResult } from './ReviewSaveBar';
import { loginUrl } from '../github/bff-client';

const { announceRound } = vi.hoisted(() => ({ announceRound: vi.fn(async () => undefined) }));
vi.mock('../github/bff-review', () => ({ announceRound }));

const PULL = { owner: 'konsulin-care', repo: 'citizen-science', pull: 7 };

describe('ReviewSaveBar saving', () => {
  it('shows the number of unsaved changes and calls save on Save', async () => {
    const onSave = vi.fn(async (): Promise<SaveBarResult> => ({ ok: true }));
    render(<ReviewSaveBar unsavedCount={3} canPush={false} onSave={onSave} />);

    expect(screen.getByTestId('save-bar-count')).toHaveTextContent('3 unsaved');

    fireEvent.click(screen.getByTestId('save-bar-save'));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('save-bar-errors')).not.toBeInTheDocument();
  });

  it('hides the publish action from users without push access', () => {
    render(
      <ReviewSaveBar unsavedCount={1} canPush={false} textChangesStaged onSave={vi.fn()} />,
    );

    expect(screen.queryByTestId('save-bar-publish')).not.toBeInTheDocument();
  });
});

describe('ReviewSaveBar publish', () => {
  it('offers Save & publish to push users when accepted suggestions are staged', async () => {
    const onSave = vi.fn(async (): Promise<SaveBarResult> => ({ ok: true }));
    const onSaveAndPublish = vi.fn(async (): Promise<SaveBarResult> => ({ ok: true }));
    render(
      <ReviewSaveBar
        unsavedCount={2}
        canPush
        textChangesStaged
        onSave={onSave}
        onSaveAndPublish={onSaveAndPublish}
      />,
    );

    const publish = screen.getByTestId('save-bar-publish');
    expect(publish).toHaveTextContent('Save & publish');

    fireEvent.click(publish);
    await waitFor(() => expect(onSaveAndPublish).toHaveBeenCalledTimes(1));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('omits Save & publish when no accepted suggestion is staged', () => {
    render(<ReviewSaveBar unsavedCount={1} canPush textChangesStaged={false} onSave={vi.fn()} />);

    expect(screen.queryByTestId('save-bar-publish')).not.toBeInTheDocument();
  });
});

describe('ReviewSaveBar anonymous', () => {
  it('offers a Sign in to save link back to the current path while work is unsaved', () => {
    window.history.replaceState({}, '', '/konsulin-care/citizen-science?manuscript=intro');
    render(<ReviewSaveBar login="" unsavedCount={2} canPush={false} onSave={vi.fn()} />);

    const link = screen.getByTestId('save-bar-sign-in');
    expect(link).toHaveTextContent('Sign in to save');
    expect(link).toHaveAttribute(
      'href',
      loginUrl('/konsulin-care/citizen-science?manuscript=intro'),
    );
    expect(screen.queryByTestId('save-bar-save')).toBeNull();
    expect(screen.queryByTestId('save-bar-publish')).toBeNull();
    window.history.replaceState({}, '', '/');
  });

  it('renders no controls for an anonymous reader without unsaved work', () => {
    const { container } = render(
      <ReviewSaveBar login="" unsavedCount={0} canPush={false} onSave={vi.fn()} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});

describe('ReviewSaveBar round announcement', () => {
  it('announces the planned reviewers after a successful save on a pull route', async () => {
    announceRound.mockClear();
    const onSave = vi.fn(async (): Promise<SaveBarResult> => ({ ok: true }));
    render(
      <ReviewSaveBar
        unsavedCount={1}
        canPush={false}
        request={{ reviewers: ['@sari', 'Dr. Sari Wulandari'] }}
        route={PULL}
        handoff={() => 'Round 1 brief'}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByTestId('save-bar-save'));

    await waitFor(() =>
      expect(announceRound).toHaveBeenCalledWith('konsulin-care', 'citizen-science', 7, {
        reviewers: ['sari'],
        body: 'Round 1 brief',
      }),
    );
  });
});

describe('ReviewSaveBar round announcement failures', () => {
  it('does not announce without a pull route', async () => {
    announceRound.mockClear();
    const onSave = vi.fn(async (): Promise<SaveBarResult> => ({ ok: true }));
    render(
      <ReviewSaveBar
        unsavedCount={1}
        canPush={false}
        request={{ reviewers: ['@sari'] }}
        route={{ owner: 'konsulin-care', repo: 'citizen-science' }}
        handoff={() => 'Round 1 brief'}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByTestId('save-bar-save'));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(announceRound).not.toHaveBeenCalled();
  });

  it('shows a non-blocking notice when the announcement fails', async () => {
    announceRound.mockClear();
    announceRound.mockRejectedValueOnce(new Error('rate limited'));
    const onSave = vi.fn(async (): Promise<SaveBarResult> => ({ ok: true }));
    render(
      <ReviewSaveBar
        unsavedCount={1}
        canPush={false}
        request={{ reviewers: ['@sari'] }}
        route={PULL}
        handoff={() => 'Round 1 brief'}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByTestId('save-bar-save'));

    expect(await screen.findByTestId('save-bar-announce-notice')).toHaveTextContent(
      'Saved, but GitHub reviewers could not be requested',
    );
    expect(screen.queryByTestId('save-bar-errors')).not.toBeInTheDocument();
  });
});

describe('ReviewSaveBar errors', () => {
  it('shows conflicting suggestion ids returned by save', async () => {
    const onSave = vi.fn(
      async (): Promise<SaveBarResult> => ({
        ok: false,
        kind: 'conflict',
        conflicts: ['budi-7k2f', 'budi-8a3b'],
      }),
    );
    render(<ReviewSaveBar unsavedCount={2} canPush={false} onSave={onSave} />);

    fireEvent.click(screen.getByTestId('save-bar-save'));

    expect(await screen.findByTestId('save-bar-errors')).toHaveTextContent('budi-7k2f');
    expect(screen.getByTestId('save-bar-errors')).toHaveTextContent('budi-8a3b');
  });

  it('shows validation messages returned by save', async () => {
    const onSave = vi.fn(
      async (): Promise<SaveBarResult> => ({
        ok: false,
        kind: 'invalid',
        errors: ['missing base sha', 'item budi-7k2f is not append-only'],
      }),
    );
    render(<ReviewSaveBar unsavedCount={1} canPush={false} onSave={onSave} />);

    fireEvent.click(screen.getByTestId('save-bar-save'));

    const errors = await screen.findByTestId('save-bar-errors');
    expect(errors).toHaveTextContent('missing base sha');
    expect(errors).toHaveTextContent('item budi-7k2f is not append-only');
  });
});
