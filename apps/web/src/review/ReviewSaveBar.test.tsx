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
