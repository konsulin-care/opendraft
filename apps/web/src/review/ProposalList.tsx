/**
 * List of open review proposals.
 *
 * Each row names a proposal's title and author and offers a "Review changes"
 * action that opens the reader at the proposal's head sha with the review
 * query set, i.e. `/{owner}/{repo}/tree/{headSha}?review={number}`.
 */

import type { Proposal } from '../github/bff-review';
import { proposalReviewPath } from './proposal-review';

/** Props for {@link ProposalList}. */
export interface ProposalListProps {
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Open proposals, as returned by the BFF proposal listing. */
  proposals: readonly Proposal[];
  /**
   * Intercept the review navigation; receives the review path.
   * When omitted the row's link navigates normally.
   */
  onOpen?: (path: string) => void;
}

const LIST = 'flex flex-col divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white';
const ROW = 'flex items-center justify-between gap-3 px-4 py-3';
const TEXT = 'flex min-w-0 flex-col';
const TITLE = 'truncate text-sm font-medium text-gray-900';
const AUTHOR = 'truncate text-xs text-gray-600';
const ACTION =
  'shrink-0 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';
const EMPTY = 'px-4 py-3 text-sm text-gray-600';

/**
 * Render the open proposals of a repository.
 *
 * @param props - See {@link ProposalListProps}.
 * @returns The proposal list, or an empty notice when there are none.
 */
export function ProposalList({ owner, repo, proposals, onOpen }: ProposalListProps) {
  if (proposals.length === 0) {
    return (
      <p data-testid="proposal-list-empty" className={EMPTY}>
        No open proposals
      </p>
    );
  }

  return (
    <ul data-testid="proposal-list" className={LIST}>
      {proposals.map((proposal) => {
        const path = proposalReviewPath(owner, repo, proposal.headSha, proposal.number);
        return (
          <li
            key={proposal.number}
            data-testid="proposal-row"
            data-number={proposal.number}
            className={ROW}
          >
            <span className={TEXT}>
              <span data-testid="proposal-title" className={TITLE}>
                {proposal.title}
              </span>
              <span data-testid="proposal-author" className={AUTHOR}>
                {proposal.author}
              </span>
            </span>
            <a
              data-testid="proposal-review"
              href={path}
              className={ACTION}
              onClick={
                onOpen === undefined
                  ? undefined
                  : (event) => {
                      event.preventDefault();
                      onOpen(path);
                    }
              }
            >
              Review changes
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export default ProposalList;
