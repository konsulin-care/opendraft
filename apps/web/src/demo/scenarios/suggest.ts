/**
 * Suggestion scenarios: contributing a change, forking as an outsider, revising
 * after a request for changes and resolving a conflict with the default branch.
 *
 * All four run against the same `demo-lab/paper` repository. Each scenario is
 * pre-arranged so the suggestion flow can be demonstrated without hand-editing
 * files, opening pull requests or forcing conflicts.
 */

import type { CommitSpec, RepoSpec } from '@opendraft/git';
import type { GitstubPull } from '../../gitstub/state';
import type { Scenario } from './types';

/** Owner of every scenario repository. */
const OWNER = 'demo-lab';

/** Repository name of the suggestion scenarios. */
const REPO = 'paper';

/** Repository key used by every scenario in this module. */
const REPO_KEY = `${OWNER}/${REPO}`;

/** Author identity of the seeded manuscript commits. */
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

/** Deterministic base commit timestamp (2023-11-14T22:13:20Z). */
const BASE_TIMESTAMP = 1_700_000_000;

/** Deterministic follow-up timestamp, about 17 minutes later. */
const EDIT_TIMESTAMP = 1_700_001_000;

/** Timestamp of the pre-arranged pull requests. */
const PULL_CREATED_AT = '2023-11-14T22:20:00Z';

/** Branch the update-conflict suggestion lives on. */
const SUGGESTION_BRANCH = 'suggestion';

/** Path of the manuscript block edited on both sides of the conflict. */
const BLOCK_PATH = 'manuscripts/paper/blocks/001-introduction.qmd';

/** `opendraft.yml` declaring the single demo manuscript. */
const CONFIG = `protocol:
  name: opendraft
  version: 1.0.0
manuscripts:
  - id: paper
    path: manuscripts/paper
`;

/** Container file of the demo manuscript. */
const ARTICLE = `---
metadata-files:
- _author.yml
- _abstract.yml
- _frontmatter.yml
bibliography: ../references.bib
---

::: {#refs}
:::
`;

/** Frontmatter of the demo manuscript. */
const FRONTMATTER = `title: "Coastal Resilience Under Rising Seas"
date: 2024-01-15
license: "CC BY 4.0"
`;

/** Authors of the demo manuscript. */
const AUTHORS = `authors:
  - name:
      given: Ada
      family: Lovelace
`;

/** Abstract of the demo manuscript. */
const ABSTRACT =
  'abstract: "A demonstration manuscript about coastal resilience and sea-level rise."\n';

/** Shared bibliography of the demo manuscript. */
const REFERENCES = `@article{doe2024,
  title = {Example Article},
  author = {Doe, Jane},
  journal = {Journal of Examples},
  year = {2024},
}
`;

/** Introduction block shared by every seeded branch before any edit. */
const BASE_INTRODUCTION =
  '# Introduction\n\nCoastal communities face rising seas and need evidence-based adaptation.\n';

/** Introduction after the default branch rewrote the paragraph. */
const DEFAULT_INTRODUCTION =
  '# Introduction\n\nDefault branch: adaptation planning must start with regional risk assessments.\n';

/** Introduction after the suggestion branch rewrote the same paragraph. */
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
          [BLOCK_PATH]:
            '# Introduction\n\nCoastal communities face rising seas; adaptation evidence is strongest locally.\n',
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
  persona: 'demo-contributor',
  startPath: `/${OWNER}/${REPO}`,
  repos: { [REPO_KEY]: contributorSubmitRepo() },
  pulls: [
    suggestionPull(
      1,
      'opendraft/demo-contributor/20231114-222000',
      'Clarify the adaptation evidence',
      { author: 'demo-contributor' },
    ),
  ],
};

/** Outsider scenario: a read-only visitor has to fork before suggesting. */
export const outsiderFork: Scenario = {
  id: 'outsider-fork',
  title: 'Outsider: fork before suggesting',
  description:
    'A visitor without write access reads demo-lab/paper and must fork it before editing.',
  persona: 'demo-outsider',
  startPath: `/${OWNER}/${REPO}`,
  repos: {
    [REPO_KEY]: {
      defaultBranch: 'main',
      commits: [baseCommit()],
    },
  },
};

/** Revision scenario: the open pull request requests changes. */
export const revisionNeeded: Scenario = {
  id: 'revision-needed',
  title: 'Contributor: revision needed',
  description:
    'The contributor reopens their open pull request after a maintainer requested changes.',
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
    suggestionPull(
      2,
      'opendraft/demo-contributor/20231114-222000',
      'Add a first discussion of adaptation',
      { author: 'demo-contributor', reviewState: 'changes_requested' },
    ),
  ],
};

/** Conflict scenario: default and suggestion edit the same block. */
export const updateConflict: Scenario = {
  id: 'update-conflict',
  title: 'Contributor: update conflict',
  description:
    'The default branch and the suggestion branch both rewrite the introduction after a common base, so updating the suggestion reports a conflict.',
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
  pulls: [
    suggestionPull(3, SUGGESTION_BRANCH, 'Rewrite the introduction', {
      author: 'demo-contributor',
    }),
  ],
};

/** Every suggestion scenario, in list order. */
export const SUGGEST_SCENARIOS: Scenario[] = [
  contributorSubmit,
  outsiderFork,
  revisionNeeded,
  updateConflict,
];
