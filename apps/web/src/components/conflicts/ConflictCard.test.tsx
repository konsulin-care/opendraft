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
  it('renders your version and the remote version labelled with the author and relative time', () => {
    renderCard();

    expect(screen.getByText('Your version')).toBeInTheDocument();
    expect(screen.getByText(LOCAL)).toBeInTheDocument();
    expect(screen.getByText('@alice · 2 hours ago')).toBeInTheDocument();
    expect(screen.getByText(REMOTE)).toBeInTheDocument();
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
  it('reports a local resolution for Use yours', () => {
    const { onResolve } = renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Use yours' }));
    expect(onResolve).toHaveBeenCalledWith({ kind: 'local' });
  });

  it('reports a remote resolution for Use theirs', () => {
    const { onResolve } = renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Use theirs' }));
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

    fireEvent.click(screen.getByRole('button', { name: 'Combine' }));
    const editor = screen.getByLabelText('Combined text');
    expect(editor).toHaveValue(`${REMOTE}\n\n${LOCAL}`);

    fireEvent.change(editor, { target: { value: 'Merged by hand.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onResolve).toHaveBeenCalledWith({ kind: 'combined', text: 'Merged by hand.' });
    expect(screen.getByText('Merged by hand.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument();
  });
});
