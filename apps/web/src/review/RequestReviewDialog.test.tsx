// @vitest-environment jsdom
/**
 * RequestReviewDialog tests: parsing the reviewer logins, submitting the
 * request with its due date and message, refusing invalid input, and the
 * RoundBar staying invisible outside a ReviewProvider.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { RequestReviewDialog } from './RequestReviewDialog';
import { RoundBar } from './RoundBar';

const NOW = new Date('2026-11-27T10:15:00Z');

/** Render the dialog with deterministic time and spies. */
function renderDialog(handoff?: (request: { reviewers?: string[] }) => string) {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  render(
    <RequestReviewDialog
      onSubmit={onSubmit}
      onClose={onClose}
      now={() => NOW}
      {...(handoff === undefined ? {} : { handoff })}
    />,
  );
  return { onSubmit, onClose };
}

/** Fill the reviewer field and submit a valid request. */
function submitValid(): void {
  fireEvent.change(screen.getByLabelText('Reviewers'), {
    target: { value: '@sari' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
}

describe('RequestReviewDialog submit', () => {
  it('submits a request with the parsed reviewer logins, due date and message', () => {
    const { onSubmit, onClose } = renderDialog();

    fireEvent.change(screen.getByLabelText('Reviewers'), {
      target: { value: '@sari, Dr. Sari Wulandari' },
    });
    fireEvent.change(screen.getByLabelText('Due date'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Please review this round' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(onSubmit).toHaveBeenCalledWith({
      reviewers: ['@sari', 'Dr. Sari Wulandari'],
      due: '2026-12-01',
      message: 'Please review this round',
    });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('RequestReviewDialog handoff', () => {
  it('shows the handoff message instead of closing after a valid submit', () => {
    const handoff = vi.fn(() => 'Round 1 review request\nhttps://example.test/me/paper');
    const { onSubmit, onClose } = renderDialog(handoff);

    submitValid();

    expect(onSubmit).toHaveBeenCalledWith({ reviewers: ['@sari'] });
    expect(handoff).toHaveBeenCalledWith({ reviewers: ['@sari'] });
    expect(screen.getByTestId('handoff-preview')).toHaveTextContent(
      'Round 1 review request',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('writes the handoff message to the clipboard on Copy', () => {
    const message = 'Round 1 review request\nhttps://example.test/me/paper';
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const onClose = vi.fn();
    render(
      <RequestReviewDialog
        onSubmit={vi.fn()}
        onClose={onClose}
        now={() => NOW}
        handoff={() => message}
      />,
    );

    submitValid();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith(message);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('RequestReviewDialog handoff done', () => {
  it('closes from the Done button after showing the handoff', () => {
    const onClose = vi.fn();
    render(
      <RequestReviewDialog
        onSubmit={vi.fn()}
        onClose={onClose}
        now={() => NOW}
        handoff={() => 'message'}
      />,
    );

    submitValid();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(onClose).toHaveBeenCalled();
  });
});

describe('RequestReviewDialog validation', () => {
  it('blocks submit and shows an error for an invalid login', () => {
    const { onSubmit } = renderDialog();

    fireEvent.change(screen.getByLabelText('Reviewers'), {
      target: { value: '@bad login' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Invalid reviewer login: @bad login',
    );
  });

  it('blocks submit and shows an error for a past due date', () => {
    const { onSubmit } = renderDialog();

    fireEvent.change(screen.getByLabelText('Reviewers'), {
      target: { value: 'sari' },
    });
    fireEvent.change(screen.getByLabelText('Due date'), {
      target: { value: '2026-11-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Due date');
  });
});

describe('RoundBar host', () => {
  it('renders nothing outside a ReviewProvider', () => {
    const { container } = render(<RoundBar />);

    expect(container).toBeEmptyDOMElement();
  });
});
