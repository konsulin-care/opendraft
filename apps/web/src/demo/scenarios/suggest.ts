/**
 * Suggestion scenarios: contributing a change, forking as an outsider, revising
 * after a request for changes and resolving a conflict with the default branch.
 * All four run against `demo-lab/paper` and are pre-arranged.
 */

import type { CommitSpec, RepoSpec } from '@opendraft/git';
import type { GitstubPull } from '../../gitstub/state';
import type { Scenario } from './types';

const OWNER = 'demo-lab';
const REPO = 'paper';
const REPO_KEY = `${OWNER}/${REPO}`;
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
const BASE_TIMESTAMP = 1_700_000_000;
const EDIT_TIMESTAMP = 1_700_001_000;
const PULL_CREATED_AT = '2023-11-14T22:20:00Z';
const SUGGESTION_BRANCH = 'suggestion';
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

function manuscriptFiles(overrides: Record<string, string> = {}): Record<string, string> {
  return { ...BASE_FILES, ...overrides };
}

function baseCommit(files: Record<string, string> = manuscriptFiles()): CommitSpec {
  return {
    id: 'base',
    branch: 'main',
    message: 'Publish demonstration manuscript',
    author: AUTHOR,
    timestamp: BASE_TIMESTAMP,
    files,
  };
}

/** Options of a pre-arranged suggestion pull request. */
interface SuggestionPullOptions {
  /** Author login of the pull request. */
  author: string;
  /** Pre-arranged review state, defaults to none. */
  reviewState?: 'changes_requested' | 'approved' | 'none';
}

function suggestionPull(
  number: number,
  head: string,
  title: string,
  options: SuggestionPullOptions,
): GitstubPull & { reviewState: 'changes_requested' | 'approved' | 'none' } {
  const reviewState = options.reviewState ?? 'none';
  return {
    number,
    owner: OWNER,
    repo: REPO,
    title,
    body: 'Prepared by the demo scenario. No live control panel is involved.',
    head,
    base: 'main',
    url: `https://github.com/${OWNER}/${REPO}/pull/${number}`,
    state: 'open',
    author: options.author,
    createdAt: PULL_CREATED_AT,
    reviewState,
  };
}

/** Build the repository specification of the contributor-submit scenario. */
function contributorSubmitRepo(): RepoSpec {
  return {
    defaultBranch: 'main',
    commits: [
      baseCommit(),
      {
        id: 'suggestion',
        branch: 'opendraft/demo-contributor/20231114-222000',
        parents: ['base'],
        message: 'Clarify the adaptation evidence',
        author: { name: 'Demo Contributor', email: 'demo-contributor@example.com' },
        timestamp: EDIT_TIMESTAMP,
        files: {
          [BLOCK_PATH]: '# Introduction\n\nCoastal communities face rising seas; adaptation evidence is strongest locally.\n',
        },
      },
    ],
  };
}

/** Contributor scenario: a signed-in contributor submits a prepared change. */
export const contributorSubmit: Scenario = {
  id: 'contributor-submit',
  title: 'Contributor: submit a change',
  description:
    'A contributor with write access submits a draft change to demo-lab/paper as a pull request.',
  group: 'suggest',
  goal: 'Submit a draft change as a pull request as a contributor with write access.',
  friction: 'happy',
  steps: [
    { target: 'reader-shell', note: 'You act as the contributor, who has write access to demo-lab/paper.' },
    {
      target: 'manuscript-view',
      note: 'Edit the introduction and suggest the change.',
      expect: 'The suggestion opens a pull request against main without forking first.',
    },
    { target: 'review-sidebar', note: 'The open suggestion stays listed here while you keep editing.' },
  ],
  persona: 'demo-contributor',
  startPath: `/${OWNER}/${REPO}`,
  repos: { [REPO_KEY]: contributorSubmitRepo() },
  pulls: [
    suggestionPull(1, 'opendraft/demo-contributor/20231114-222000', 'Clarify the adaptation evidence', {
      author: 'demo-contributor',
    }),
  ],
};

/** Outsider scenario: a read-only visitor has to fork before suggesting. */
export const outsiderFork: Scenario = {
  id: 'outsider-fork',
  title: 'Outsider: fork before suggesting',
  description:
    'A visitor without write access reads demo-lab/paper and must fork it before editing.',
  group: 'suggest',
  goal: 'Fork demo-lab/paper before suggesting an edit as a read-only visitor.',
  friction: 'happy',
  steps: [
    { target: 'reader-shell', note: 'You act as an outsider with no write access to demo-lab/paper.' },
    {
      target: 'manuscript-view',
      note: 'Try to edit a block.',
      expect: 'OpenDraft forks the repository into your own namespace before the edit lands.',
    },
  ],
  persona: 'demo-outsider',
  startPath: `/${OWNER}/${REPO}`,
  repos: { [REPO_KEY]: { defaultBranch: 'main', commits: [baseCommit()] } },
};

/** Revision scenario: the open pull request requests changes. */
export const revisionNeeded: Scenario = {
  id: 'revision-needed',
  title: 'Contributor: revision needed',
  description:
    'The contributor reopens their open pull request after a maintainer requested changes.',
  group: 'suggest',
  goal: 'Reopen your pull request after a maintainer requested changes.',
  friction: 'conflict',
  steps: [
    { target: 'review-sidebar', note: 'The open pull request carries a changes-requested review.' },
    {
      target: 'manuscript-view',
      note: 'Revise the block the maintainer commented on, then update the suggestion.',
      expect: 'Updating replaces the open pull request instead of opening a second one.',
    },
  ],
  persona: 'demo-contributor',
  startPath: `/${OWNER}/${REPO}`,
  repos: {
    [REPO_KEY]: {
      defaultBranch: 'main',
      commits: [
        baseCommit(),
        {
          id: 'suggestion',
          branch: 'opendraft/demo-contributor/20231114-222000',
          parents: ['base'],
          message: 'Add a first discussion of adaptation',
          author: { name: 'Demo Contributor', email: 'demo-contributor@example.com' },
          timestamp: EDIT_TIMESTAMP,
          files: {
            [BLOCK_PATH]:
              '# Introduction\n\nCoastal communities face rising seas and should adapt quickly.\n',
          },
        },
      ],
    },
  },
  pulls: [
    suggestionPull(2, 'opendraft/demo-contributor/20231114-222000', 'Add a first discussion of adaptation', {
      author: 'demo-contributor',
      reviewState: 'changes_requested',
    }),
  ],
};

/** Conflict scenario: default and suggestion edit the same block. */
export const updateConflict: Scenario = {
  id: 'update-conflict',
  title: 'Contributor: update conflict',
  description:
    'The default branch and the suggestion branch both rewrite the introduction after a common base, so updating the suggestion reports a conflict.',
  group: 'suggest',
  goal: 'Update your suggestion when main rewrote the same block.',
  friction: 'conflict',
  steps: [
    { target: 'freshness-banner', note: 'The default branch moved while your suggestion was open.' },
    {
      target: 'conflict-file-view',
      note: 'Update the suggestion to bring it up to date.',
      expect: 'The introduction reports a conflict and keeps both sides for resolving.',
    },
  ],
  persona: 'demo-contributor',
  startPath: `/${OWNER}/${REPO}`,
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
          author: { name: 'Demo Contributor', email: 'demo-contributor@example.com' },
          timestamp: EDIT_TIMESTAMP,
          files: { [BLOCK_PATH]: SUGGESTION_INTRODUCTION },
        },
      ],
      tags: { base: 'base' },
    },
  },
  pulls: [suggestionPull(3, SUGGESTION_BRANCH, 'Rewrite the introduction', { author: 'demo-contributor' })],
};

/** Every suggestion scenario, in list order. */
export const SUGGEST_SCENARIOS: Scenario[] = [contributorSubmit, outsiderFork, revisionNeeded, updateConflict];
