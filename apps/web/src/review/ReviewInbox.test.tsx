// @vitest-environment jsdom
/**
 * Review inbox tests: rounds awaiting the viewer with their due date and
 * overdue badge, linked to the manuscript, and nothing for anonymous viewers.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { InboxEntry } from '@opendraft/review';
import { serializeSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';
import { ReviewInbox } from './ReviewInbox';
import type { ManuscriptEntry } from '../reader/load-repo';
import type { ReaderRoute } from '../reader/route';

/** Route used by the inbox links. */
const ROUTE: ReaderRoute = { owner: 'o', repo: 'r', ref: 'main' };

/** One overdue review round awaiting the viewer. */
const ENTRY: InboxEntry = {
  manuscriptId: 'paper',
  roundIndex: 2,
  kind: 'review',
  due: '2026-01-01',
  overdue: true,
  openPoints: 0,
};

/** Manuscripts declared for the fixture repository. */
const MANUSCRIPTS: ManuscriptEntry[] = [{ id: 'paper', path: 'manuscripts/paper' }];

/** Base commit shared by the fixture sessions. */
const BASE = 'a'.repeat(40);

/**
 * Write the fixture review sessions of the `paper` manuscript.
 *
 * @param workspace - Workspace to populate.
 * @returns A promise that resolves once both sessions are written.
 */
async function writeFixtureSessions(workspace: MemoryWorkspace): Promise<void> {
  await workspace.writeFile(
    'manuscripts/paper/_review/20260101-000000-budi.yml',
    serializeSession({
      schema: 'opendraft/review@1',
      base: BASE,
      request: { reviewers: ['@sari'] },
      items: [],
    }),
  );
  await workspace.writeFile(
    'manuscripts/paper/_review/20260102-000000-dodi.yml',
    serializeSession({
      schema: 'opendraft/review@1',
      base: BASE,
      request: { reviewers: ['@sari'], due: '2026-01-01' },
      items: [],
    }),
  );
}

describe('ReviewInbox entries', () => {
  it('lists the review round with its due date and overdue badge', () => {
    render(<ReviewInbox entries={[ENTRY]} route={ROUTE} />);

    expect(screen.getByText('Review round 2')).toBeInTheDocument();
    expect(screen.getByText('2026-01-01')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByTestId('review-inbox-entry')).toHaveAttribute(
      'href',
      '/o/r/tree/main?manuscript=paper',
    );
  });

  it('renders nothing without a signed-in login', () => {
    const { container } = render(
      <ReviewInbox workspace={new MemoryWorkspace()} manuscripts={MANUSCRIPTS} login="" />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('derives the latest round awaiting the viewer from review sessions', async () => {
    const workspace = new MemoryWorkspace();
    await writeFixtureSessions(workspace);

    render(
      <ReviewInbox
        workspace={workspace}
        manuscripts={MANUSCRIPTS}
        login="sari"
        route={ROUTE}
        now={() => new Date('2026-01-10T00:00:00Z')}
      />,
    );

    expect(await screen.findByText('Review round 2')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });
});
