// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import type { ConflictHunk, Resolution } from '@opendraft/manuscript';
import type { RemoteAuthor } from '../../conflicts/session-store';
import { ConflictCard } from './ConflictCard';

vi.mock('../SourceEditor', () => ({
  SourceEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label="Combined text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

afterEach(cleanup);

const LOCAL = 'The local paragraph.';
const REMOTE = 'The remote paragraph.';
const BASE = 'The original paragraph.';

const HUNK: ConflictHunk = {
  id: 'hunk-1',
  path: 'manuscripts/main.md',
  base: BASE,
  local: LOCAL,
  remote: REMOTE,
};

const AUTHOR: RemoteAuthor = {
  name: 'alice',
  timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
};

/**
 * Render an undecided card with a resolve spy.
 *
 * @returns The onResolve spy in use.
 */
function renderCard() {
  const onResolve = vi.fn();
  render(<ConflictCard hunk={HUNK} author={AUTHOR} decision={null} onResolve={onResolve} />);
  return { onResolve };
}

describe('ConflictCard panes', () => {
  it('renders Yours and Theirs panes tagged with their side', () => {
    const { container } = render(
      <ConflictCard hunk={HUNK} author={AUTHOR} decision={null} onResolve={vi.fn()} />,
    );

    const localPane = screen.getByText('Yours').closest('[data-side]');
    expect(localPane).toHaveAttribute('data-side', 'local');
    expect(localPane).toHaveClass('border-blue-500', 'bg-blue-50');
    expect(screen.getByText(LOCAL)).toBeInTheDocument();

    const remotePane = screen.getByText('Theirs · @alice').closest('[data-side]');
    expect(remotePane).toHaveAttribute('data-side', 'remote');
    expect(remotePane).toHaveClass('border-purple-500', 'bg-purple-50');
    expect(screen.getByText(REMOTE)).toBeInTheDocument();
    expect(container.querySelectorAll('[data-side="local"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-side="remote"]')).toHaveLength(1);
  });

  it('renders Theirs without an author when the author is unknown', () => {
    render(<ConflictCard hunk={HUNK} author={null} decision={null} onResolve={vi.fn()} />);

    expect(screen.getByText('Theirs')).toBeInTheDocument();
  });

  it('renders a null side as Deleted', () => {
    render(
      <ConflictCard
        hunk={{ ...HUNK, local: null, remote: REMOTE }}
        author={AUTHOR}
        decision={null}
        onResolve={vi.fn()}
      />,
    );

    expect(screen.getByText('Deleted')).toBeInTheDocument();
  });

  it('shows the original text behind the Show original toggle', () => {
    renderCard();

    expect(screen.queryByText(BASE)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show original' }));
    expect(screen.getByText(BASE)).toBeInTheDocument();
  });
});

describe('ConflictCard resolutions', () => {
  it('reports a local resolution for Keep yours', () => {
    const { onResolve } = renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Keep yours' }));
    expect(onResolve).toHaveBeenCalledWith({ kind: 'local' });
  });

  it('reports a remote resolution for Keep theirs', () => {
    const { onResolve } = renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Keep theirs' }));
    expect(onResolve).toHaveBeenCalledWith({ kind: 'remote' });
  });
});

/** Controlled card that collapses after a decision and reopens on Change. */
function ChangingCard({ onResolve }: { onResolve: (resolution: Resolution) => void }) {
  const [decision, setDecision] = useState<Resolution | null>(null);
  return (
    <ConflictCard
      hunk={HUNK}
      author={AUTHOR}
      decision={decision}
      onResolve={(resolution) => {
        onResolve(resolution);
        setDecision(resolution);
      }}
      onChange={() => setDecision(null)}
    />
  );
}

describe('ConflictCard combine', () => {
  it('prefills the editor with remote then local text and reports the edited resolution', () => {
    const onResolve = vi.fn();
    render(<ChangingCard onResolve={onResolve} />);

    fireEvent.click(screen.getByRole('button', { name: 'Keep both' }));
    const editor = screen.getByLabelText('Combined text');
    expect(editor).toHaveValue(`${REMOTE}\n\n${LOCAL}`);

    fireEvent.change(editor, { target: { value: 'Merged by hand.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onResolve).toHaveBeenCalledWith({ kind: 'combined', text: 'Merged by hand.' });
    expect(screen.getByText('Merged by hand.')).toBeInTheDocument();
    const resolved = screen.getByLabelText('Resolved conflict');
    expect(resolved).toHaveAttribute('data-side', 'combined');
    expect(resolved).toHaveClass('bg-gray-50');
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument();
  });
});

describe('ConflictCard resolved', () => {
  it.each([
    ['local', 'border-blue-500'],
    ['remote', 'border-purple-500'],
    ['combined', 'border-gray-300'],
  ] as const)('exposes data-side=%s and calls onChange from Change', (kind, borderClass) => {
    const onChange = vi.fn();
    const decision: Resolution = kind === 'combined' ? { kind, text: 'Combined.' } : { kind };
    render(
      <ConflictCard hunk={HUNK} author={AUTHOR} decision={decision} onResolve={vi.fn()} onChange={onChange} />,
    );

    const resolved = screen.getByLabelText('Resolved conflict');
    expect(resolved).toHaveAttribute('data-side', kind);
    expect(resolved).toHaveClass(borderClass);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
