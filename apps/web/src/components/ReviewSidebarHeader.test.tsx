// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ReviewSidebarHeader } from './ReviewSidebarHeader';

describe('ReviewSidebarHeader', () => {
  it('reads "Review comments · 6 open" for count 6', () => {
    render(<ReviewSidebarHeader count={6} onClose={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Review comments' })).toBeInTheDocument();
    expect(screen.getByTestId('review-open-count')).toHaveTextContent('· 6 open');
    expect(screen.getByTestId('review-sidebar-header')).toHaveTextContent('Review comments · 6 open');
  });

  it('shows no open count for count 0 and still closes', () => {
    const onClose = vi.fn();
    render(<ReviewSidebarHeader count={0} onClose={onClose} />);

    expect(screen.queryByTestId('review-open-count')).not.toBeInTheDocument();
    expect(screen.getByTestId('review-sidebar-header')).toHaveTextContent(/^Review comments$/);
    fireEvent.click(screen.getByTestId('review-sidebar-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
