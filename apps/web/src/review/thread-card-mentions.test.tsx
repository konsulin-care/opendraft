// @vitest-environment jsdom
/**
 * ThreadCard tests: `@login` tokens in comments and replies render as
 * highlighted mention spans while other text stays unchanged.
 */
import type { Thread } from '@opendraft/review';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ThreadCard } from './ThreadCard';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Fields a fixture may override. */
interface ThreadSpec {
  comment?: string;
  replies?: Thread['replies'];
}

/** Build a view thread with defaults for the fields a test does not care about. */
function thread(spec: ThreadSpec = {}): ViewThread {
  const result: ViewThread = {
    id: 'budi-7k2f',
    author: 'budi',
    kind: 'comment',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: spec.replies ?? [],
  };
  if (spec.comment !== undefined) result.comment = spec.comment;
  return result;
}

describe('ThreadCard mentions', () => {
  it('renders @login tokens in the comment as highlighted spans', () => {
    render(
      <ThreadCard
        thread={thread({ comment: 'Hi @alice, please ask @bob about this.' })}
        viewer="budi"
        canPush
      />,
    );

    const mentions = screen.getAllByTestId('mention');
    expect(mentions.map((node) => node.textContent)).toEqual(['@alice', '@bob']);
  });

  it('renders @login tokens in replies as highlighted spans', () => {
    render(
      <ThreadCard
        thread={thread({
          replies: [
            { author: 'sari', comment: 'Thanks @carol', at: '2026-11-28T09:00:00Z', applied: false },
          ],
        })}
        viewer="budi"
        canPush
      />,
    );

    expect(screen.getByTestId('mention')).toHaveTextContent('@carol');
  });

  it('renders text without mentions exactly as before', () => {
    render(
      <ThreadCard
        thread={thread({ comment: 'No mentions in this comment.' })}
        viewer="budi"
        canPush
      />,
    );

    expect(screen.queryByTestId('mention')).not.toBeInTheDocument();
    expect(screen.getByText('No mentions in this comment.')).toBeInTheDocument();
  });
});
