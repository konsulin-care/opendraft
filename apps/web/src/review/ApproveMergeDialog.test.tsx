// @vitest-environment jsdom
/**
 * ApproveMergeDialog tests: merging at the head sha the approver saw, tagging
 * the returned merge sha with the chosen version, and retrying only the tag
 * after a failed tag.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { Proposal } from '../github/bff-review';
import { ApproveMergeDialog } from './ApproveMergeDialog';
import type { ApproveMergeDialogProps } from './ApproveMergeDialog';

const HEAD = 'a'.repeat(40);
const MERGE = 'b'.repeat(40);

const PROPOSAL: Proposal = {
  number: 12,
  title: 'Review session for intro',
  author: 'ada',
  headRef: 'od-ada/review-20260101-120000',
  headLabel: 'ada:od-ada/review-20260101-120000',
  headSha: HEAD,
  url: 'https://github.example/octocat/draft/pull/12',
};

/** Router options that make the fake BFF fail a request. */
interface RouterOptions {
  /** Fail the first tag request with a 500 answer. */
  failFirstTag?: boolean;
}

/** Build a minimal fetch Response double. */
function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** Route the BFF calls of the dialog and count merges and tags. */
function fetchRouter(options: RouterOptions = {}) {
  const calls: string[] = [];
  let tagCount = 0;
  const fetchFn = vi.fn(async (url: string) => {
    calls.push(url);
    if (url.endsWith('/proposals')) return response([PROPOSAL]);
    if (url.endsWith('/proposals/12/commits')) return response({ shas: [HEAD] });
    if (url.endsWith('/pulls/12/merge')) return response({ merged: true, sha: MERGE });
    if (url.endsWith('/tags')) {
      tagCount += 1;
      if (options.failFirstTag === true && tagCount === 1) {
        return response({ error: 'tag_failed' }, 500);
      }
      return response({ tag: 'v1.3.0' }, 201);
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

/** Render the dialog with sensible defaults. */
function renderDialog(
  routerOptions: RouterOptions = {},
  overrides: Partial<ApproveMergeDialogProps> = {},
) {
  const onClose = vi.fn();
  const onTagged = vi.fn();
  const router = fetchRouter(routerOptions);
  render(
    <ApproveMergeDialog
      owner="octocat"
      repo="draft"
      pull={12}
      round={3}
      tags={['v1.2.0']}
      fetchFn={router.fetchFn}
      onClose={onClose}
      onTagged={onTagged}
      {...overrides}
    />,
  );
  return { onClose, onTagged, ...router };
}

/** Read the recorded fetch calls of a mock fetch implementation. */
function recordedCalls(fetchFn: typeof fetch): [string, { body: string }][] {
  return (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls as [
    string,
    { body: string },
  ][];
}

/** Count the recorded calls whose URL ends with the given suffix. */
function countCalls(fetchFn: typeof fetch, suffix: string): number {
  return recordedCalls(fetchFn).filter(([url]) => String(url).endsWith(suffix)).length;
}

/** Read the JSON body of every tag request, in call order. */
function tagBodies(fetchFn: typeof fetch): { tag: string; sha: string; message: string }[] {
  return recordedCalls(fetchFn)
    .filter(([url]) => String(url).endsWith('/tags'))
    .map(([, init]) => JSON.parse(init.body) as { tag: string; sha: string; message: string });
}

describe('ApproveMergeDialog', () => {
  it('merges at the head sha then tags the merge sha with the chosen version', async () => {
    const { onClose, onTagged, fetchFn, calls } = renderDialog();

    fireEvent.click(screen.getByTestId('approve-merge-version-major'));
    fireEvent.click(screen.getByTestId('approve-merge-submit'));

    await waitFor(() => expect(onTagged).toHaveBeenCalledWith('v2.0.0'));
    expect(calls.indexOf('/@api/repos/octocat/draft/pulls/12/merge')).toBeLessThan(
      calls.indexOf('/@api/repos/octocat/draft/tags'),
    );
    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/pulls/12/merge', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha: HEAD }),
    });
    const [tagBody] = tagBodies(fetchFn);
    expect(tagBody.tag).toBe('v2.0.0');
    expect(tagBody.sha).toBe(MERGE);
    expect(tagBody.message).toContain('Round 3 approved via PR #12');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the merge sha and retries only the tag after a failed tag', async () => {
    const { onClose, onTagged, fetchFn } = renderDialog({ failFirstTag: true });

    fireEvent.click(screen.getByTestId('approve-merge-submit'));

    expect(await screen.findByTestId('approve-merge-tag-error')).toBeInTheDocument();
    expect(screen.getByTestId('approve-merge-retry-tag')).toBeInTheDocument();
    expect(screen.queryByTestId('approve-merge-submit')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('approve-merge-retry-tag'));

    await waitFor(() => expect(onTagged).toHaveBeenCalledWith('v1.3.0'));
    expect(countCalls(fetchFn, '/pulls/12/merge')).toBe(1);
    expect(countCalls(fetchFn, '/tags')).toBe(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
