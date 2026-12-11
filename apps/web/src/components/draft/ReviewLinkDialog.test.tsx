// @vitest-environment jsdom
/**
 * ReviewLinkDialog tests: version tag selection, the composed compare link,
 * the upload-needed lock while a save is pending, and the untagged commit
 * fallback.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ReviewLinkDialog } from './ReviewLinkDialog';
import type { ReviewLinkDialogProps } from './ReviewLinkDialog';

const SHA_1 = '1'.repeat(40);
const SHA_2 = '2'.repeat(40);
const SHA_3 = '3'.repeat(40);

const TAGS = [
  { name: 'v1.0.0', sha: SHA_1 },
  { name: 'v1.2.0', sha: SHA_3 },
  { name: 'v1.1.0', sha: SHA_2 },
];

const STAT = {
  changed: 2,
  added: 1,
  removed: 0,
  addedLines: 12,
  removedLines: 4,
};

/** Render the dialog with sensible defaults. */
function renderDialog(overrides: Partial<ReviewLinkDialogProps> = {}) {
  const onClose = vi.fn();
  render(
    <ReviewLinkDialog
      origin="https://example.test"
      owner="octocat"
      repo="draft"
      manuscript="paper"
      round={3}
      stat={STAT}
      tags={TAGS}
      tag="v1.2.0"
      sha={SHA_3}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onClose };
}

/** Read the tag rows in the order the dialog renders them. */
function tagRows(): HTMLElement[] {
  return screen.getAllByRole('radio').map(
    (radio) => radio.closest('label') as HTMLElement,
  );
}

describe('ReviewLinkDialog tag list', () => {
  it('lists version tags with their short sha newest first and preselects the new tag', () => {
    renderDialog();

    expect(tagRows().map((row) => row.textContent)).toEqual([
      `v1.2.0 · ${SHA_3.slice(0, 7)}`,
      `v1.1.0 · ${SHA_2.slice(0, 7)}`,
      `v1.0.0 · ${SHA_1.slice(0, 7)}`,
    ]);
    expect(screen.getByLabelText(`v1.2.0 · ${SHA_3.slice(0, 7)}`)).toBeChecked();
  });

  it('shows the round number and the revision stat line', () => {
    renderDialog();

    expect(screen.getByText(/round 3/i)).toBeInTheDocument();
    expect(screen.getByText('3 files changed · +12 -4 lines')).toBeInTheDocument();
  });
});

describe('ReviewLinkDialog copy action', () => {
  it('copies the compare URL of the selected tag', () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderDialog();

    fireEvent.click(screen.getByLabelText(`v1.1.0 · ${SHA_2.slice(0, 7)}`));
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));

    expect(writeText).toHaveBeenCalledWith(
      `https://example.test/octocat/draft/compare/HEAD...${SHA_2}?manuscript=paper`,
    );
  });

  it('shows an upload-needed notice and disables copying while the save is pending', () => {
    renderDialog({ pending: true });

    expect(screen.getByText(/upload needed/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeDisabled();
  });
});

describe('ReviewLinkDialog untagged commit', () => {
  it('notes a commit that could not be tagged', () => {
    renderDialog({ tag: null, tags: [], untaggedSha: SHA_3 });

    expect(
      within(screen.getByTestId('review-link-untagged')).getByText(
        new RegExp(SHA_3.slice(0, 7)),
      ),
    ).toBeInTheDocument();
  });
});
