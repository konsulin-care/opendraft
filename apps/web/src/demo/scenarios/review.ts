/**
 * Review scenarios: a maintainer reviewing a round, approving and merging a
 * ready change, a merge whose head moved under the approver, a conflicting
 * merge and tagging a released version. All five run against the same
 * `demo-lab/paper` repository and act as the maintainer persona.
 */

import type { CommitSpec, RepoSpec } from '@opendraft/git';
import type { GitstubPull } from '../../gitstub/state';
import type { Scenario } from './types';

const OWNER = 'demo-lab';
const REPO = 'paper';
const REPO_KEY = `${OWNER}/${REPO}`;
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
const CONTRIBUTOR = { name: 'Demo Contributor', email: 'demo-contributor@example.com' };
const BASE_TIMESTAMP = 1_700_000_000;
const EDIT_TIMESTAMP = 1_700_001_000;
const PULL_CREATED_AT = '2023-11-14T22:20:00Z';
const SUGGESTION_BRANCH = 'od-contributor/20231114-222000';
const BLOCK_PATH = 'manuscripts/paper/blocks/_001-introduction.qmd';

const CONFIG = `protocol:
  name: opendraft
  version: 1.0.0
manuscripts:
  - id: paper
    path: manuscripts/paper
`;

const ARTICLE = `---
metadata-files:
- _author.yml
- _abstract.yml
- _frontmatter.yml
bibliography: ../references.bib
---

{{< include blocks/_001-introduction.qmd >}}

::: {#refs}
:::
`;

const FRONTMATTER = `title: "Coastal Resilience Under Rising Seas"
date: 2024-01-15
license: "CC BY 4.0"
`;

const AUTHORS = `authors:
  - name:
      given: Ada
      family: Lovelace
`;

const ABSTRACT =
  'abstract: "A demonstration manuscript about coastal resilience and sea-level rise."\n';

const REFERENCES = `@article{doe2024,
  title = {Example Article},
  author = {Doe, Jane},
  journal = {Journal of Examples},
  year = {2024},
}
`;

const BASE_INTRODUCTION =
  '# Introduction\n\nCoastal communities face rising seas and need evidence-based adaptation.\n';
const DEFAULT_INTRODUCTION =
  '# Introduction\n\nDefault branch: adaptation planning must start with regional risk assessments.\n';
const SUGGESTION_INTRODUCTION =
  '# Introduction\n\nSuggestion: adaptation planning must centre affected households first.\n';

const BASE_FILES: Record<string, string> = {
  'opendraft.yml': CONFIG,
  'manuscripts/references.bib': REFERENCES,
  'manuscripts/paper/article.qmd': ARTICLE,
  'manuscripts/paper/_frontmatter.yml': FRONTMATTER,
  'manuscripts/paper/_author.yml': AUTHORS,
  'manuscripts/paper/_abstract.yml': ABSTRACT,
  [BLOCK_PATH]: BASE_INTRODUCTION,
};

/** Options of a pre-arranged review pull request. */
interface ReviewPullOptions {
  author?: string;
  reviewState?: 'changes_requested' | 'approved' | 'none';
  state?: 'open' | 'closed' | 'merged';
}

/**
 * Build a pre-arranged pull request of a review scenario.
 * @param number - Pull request number.
 * @param title - Pull request title.
 * @param options - Author, review state and lifecycle state.
 * @returns The pull request stored in the gitstub state.
 */
function reviewPull(
  number: number,
  title: string,
  options: ReviewPullOptions = {},
): GitstubPull & { reviewState: 'changes_requested' | 'approved' | 'none' } {
  return {
    number,
    owner: OWNER,
    repo: REPO,
    title,
    body: 'Prepared by the demo scenario. No live control panel is involved.',
    head: SUGGESTION_BRANCH,
    base: 'main',
    url: `https://github.com/${OWNER}/${REPO}/pull/${number}`,
    state: options.state ?? 'open',
    author: options.author ?? 'demo-contributor',
    createdAt: PULL_CREATED_AT,
    reviewState: options.reviewState ?? 'none',
  };
}

/** Base commit every review scenario repository starts from. */
function baseCommit(files: Record<string, string> = BASE_FILES): CommitSpec {
  return {
    id: 'base',
    branch: 'main',
    message: 'Publish demonstration manuscript',
    author: AUTHOR,
    timestamp: BASE_TIMESTAMP,
    files,
  };
}

/** Suggestion commit carrying the contributor's rewrite. */
function suggestionCommit(): CommitSpec {
  return {
    id: 'suggestion',
    branch: SUGGESTION_BRANCH,
    parents: ['base'],
    message: 'Clarify the adaptation evidence',
    author: CONTRIBUTOR,
    timestamp: EDIT_TIMESTAMP,
    files: {
      [BLOCK_PATH]:
        '# Introduction\n\nCoastal communities face rising seas; adaptation evidence is strongest locally.\n',
    },
  };
}

/** Repository with a base commit and a clean suggestion branch. */
function cleanRepo(): RepoSpec {
  return { defaultBranch: 'main', commits: [baseCommit(), suggestionCommit()] };
}

/** Maintainer scenario: an approved round waits for the merge decision. */
export const maintainerRound: Scenario = {
  id: 'maintainer-round',
  title: 'Maintainer: review a round',
  description:
    'The maintainer reviews the latest round of a prepared pull request and reaches the approve-and-merge action.',
  group: 'review',
  goal: 'Review the latest round of a prepared pull request and reach approve-and-merge.',
  friction: 'happy',
  steps: [
    { target: 'review-inbox', note: 'The maintainer inbox lists the prepared round for pull request 4.' },
    { target: 'proposal-review', note: 'Open the round to read the proposal and its threads before deciding.' },
  ],
  persona: 'demo-maintainer',
  startPath: `/${OWNER}/${REPO}/pull/4`,
  repos: { [REPO_KEY]: cleanRepo() },
  pulls: [reviewPull(4, 'Clarify the adaptation evidence', { reviewState: 'approved' })],
};

/** Approve scenario: a ready pull can be merged and tagged. */
export const approveMerge: Scenario = {
  id: 'approve-merge',
  title: 'Maintainer: approve and merge',
  description:
    'The maintainer approves the round, merges the pull request at the head sha they reviewed and tags the merge as the next version.',
  group: 'review',
  goal: 'Approve the round, merge at the reviewed head sha and tag the next version.',
  friction: 'happy',
  steps: [
    { target: 'proposal-review', note: 'Pull request 5 is open with an approved round and main tagged v1.0.0.' },
    { target: 'review-save-bar', note: 'Submit the approve decision from the save bar.' },
    {
      target: 'approve-merge-submit',
      note: 'The approve dialog merges at the head sha you reviewed and tags the merge.',
      expect: 'The merge lands and the new tag continues the released version.',
    },
  ],
  persona: 'demo-maintainer',
  startPath: `/${OWNER}/${REPO}/pull/5`,
  repos: { [REPO_KEY]: { defaultBranch: 'main', commits: [baseCommit(), suggestionCommit()], tags: { 'v1.0.0': 'base' } } },
  pulls: [reviewPull(5, 'Clarify the adaptation evidence', { reviewState: 'approved' })],
};

/** Head-moved scenario: the pull head advances during the merge. */
export const mergeHeadMoved: Scenario = {
  id: 'merge-head-moved',
  title: 'Maintainer: head moved',
  description:
    'The pull head advances while the approver is deciding, so merging at the head sha they saw reports that the head moved.',
  group: 'review',
  goal: 'See what happens when the pull head advances before the merge lands.',
  friction: 'stale',
  steps: [
    { target: 'proposal-review', note: 'Pull request 6 looks approved and ready to merge.' },
    {
      target: 'approve-merge-submit',
      note: 'Confirm the merge from the approve dialog.',
      expect: 'The merge reports that the head moved, so the approval must be redone at the new head.',
    },
  ],
  persona: 'demo-maintainer',
  startPath: `/${OWNER}/${REPO}/pull/6`,
  repos: { [REPO_KEY]: cleanRepo() },
  pulls: [reviewPull(6, 'Clarify the adaptation evidence', { reviewState: 'approved' })],
  flags: { moveHeadBeforeMerge: true },
};

/** Not-mergeable scenario: the pull conflicts with the default branch. */
export const mergeNotMergeable: Scenario = {
  id: 'merge-not-mergeable',
  title: 'Maintainer: not mergeable',
  description:
    'The default branch and the suggestion branch rewrite the same block after a common base, so merging the pull request reports a conflict.',
  group: 'review',
  goal: 'Merge a pull request whose branch conflicts with the default branch.',
  friction: 'conflict',
  steps: [
    { target: 'proposal-review', note: 'Pull request 7 rewrites the same introduction block as main.' },
    {
      target: 'merge-bar',
      note: 'Open the merge dialog for the pull request.',
      expect: 'Merging reports a conflict instead of creating a merge commit.',
    },
  ],
  persona: 'demo-maintainer',
  startPath: `/${OWNER}/${REPO}/pull/7`,
  repos: {
    [REPO_KEY]: {
      defaultBranch: 'main',
      commits: [
        baseCommit(),
        {
          id: 'default-edit',
          branch: 'main',
          message: 'Rewrite the introduction for the default branch',
          author: AUTHOR,
          timestamp: EDIT_TIMESTAMP,
          files: { [BLOCK_PATH]: DEFAULT_INTRODUCTION },
        },
        {
          id: 'suggestion-edit',
          branch: SUGGESTION_BRANCH,
          parents: ['base'],
          message: 'Rewrite the introduction in the suggestion',
          author: CONTRIBUTOR,
          timestamp: EDIT_TIMESTAMP,
          files: { [BLOCK_PATH]: SUGGESTION_INTRODUCTION },
        },
      ],
    },
  },
  pulls: [reviewPull(7, 'Rewrite the introduction', { reviewState: 'approved' })],
};

/** Version-tag scenario: the next version starts from the released tags. */
export const versionTag: Scenario = {
  id: 'version-tag',
  title: 'Maintainer: version tag',
  description:
    'The maintainer tags the merge commit of an approved round as the next semantic version, starting from the already released tags.',
  group: 'review',
  goal: 'Tag the merge of an approved round as the next semantic version.',
  friction: 'happy',
  steps: [
    {
      target: 'proposal-review',
      note: 'Pull request 8 is approved and the repository already carries v1.0.0 and v1.1.0.',
    },
    {
      target: 'approve-merge-submit',
      note: 'Approve the round and open the tag field.',
      expect: 'The next tag continues from the highest released tag.',
    },
  ],
  persona: 'demo-maintainer',
  startPath: `/${OWNER}/${REPO}/pull/8`,
  repos: { [REPO_KEY]: { defaultBranch: 'main', commits: [baseCommit(), suggestionCommit()], tags: { 'v1.0.0': 'base', 'v1.1.0': 'suggestion' } } },
  pulls: [reviewPull(8, 'Clarify the adaptation evidence', { reviewState: 'approved' })],
};

/** Every review scenario, in list order. */
export const REVIEW_SCENARIOS: Scenario[] = [
  maintainerRound,
  approveMerge,
  mergeHeadMoved,
  mergeNotMergeable,
  versionTag,
];
