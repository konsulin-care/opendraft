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
function renderDialog() {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  render(
    <RequestReviewDialog onSubmit={onSubmit} onClose={onClose} now={() => NOW} />,
  );
  return { onSubmit, onClose };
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
