/**
 * Reader scenarios: a published manuscript, a two-ref comparison and a
 * released tag. All three run against the same `demo-lab/paper` repository and
 * act as an anonymous reader, so they exercise the public GitHub path of the
 * demo without requiring a signed-in persona.
 */

import { stringify } from 'yaml';
import protocolManifest from '../../../../../protocol/protocol.manifest.json' with {
  type: 'json',
};
import type { Scenario } from './types';

/** Owner of every scenario repository. */
const OWNER = 'demo-lab';

/** Repository name of the reader scenarios. */
const REPO = 'paper';

/** Author identity of the seeded manuscript commits. */
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

/** Deterministic first commit timestamp (2023-11-14T22:13:20Z). */
const FIRST_TIMESTAMP = 1_700_000_000;

/** Deterministic second commit timestamp, about 17 minutes later. */
const SECOND_TIMESTAMP = 1_700_001_000;

/** `opendraft.yml` declaring the single demo manuscript. */
const CONFIG = stringify({
  protocol: protocolManifest.protocol,
  manuscripts: [{ id: 'paper', path: 'manuscripts/paper' }],
});

/** Container file of the demo manuscript. */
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

/** Container file for the compare feature branch, including its discussion block. */
const FEATURE_ARTICLE = `---
metadata-files:
- _author.yml
- _abstract.yml
- _frontmatter.yml
bibliography: ../references.bib
---

{{< include blocks/_001-introduction.qmd >}}
{{< include blocks/_002-discussion.qmd >}}

::: {#refs}
:::
`;

/** Base introduction block seeded on the initial commit. */
const BASE_INTRODUCTION = '# Introduction\n\nCoastal communities face rising seas.\n';

/** Expanded introduction block committed to main after the v1.0 release. */
const EXPANDED_INTRODUCTION =
  '# Introduction\n\nCoastal communities face rising seas and need evidence-based adaptation.\n';

/** Discussion block added by the compare feature branch. */
const DISCUSSION = '# Discussion\n\nAdaptation measures buy time.\n';

/** Frontmatter of the demo manuscript. */
const FRONTMATTER = `title: "Coastal Resilience Under Rising Seas"
date: 2024-01-15
keywords:
  - coastal resilience
  - sea level
license: "CC BY 4.0"
`;

/** Authors of the demo manuscript. */
const AUTHORS = `authors:
  - name:
      given: Ada
      family: Lovelace
affiliations:
  - id: demo-lab
    name: Demo Lab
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
  volume = {1},
  pages = {1--10}
}
`;

/** Files every reader scenario manuscripts starts from. */
const BASE_FILES: Record<string, string> = {
  'opendraft.yml': CONFIG,
  'manuscripts/references.bib': REFERENCES,
  'manuscripts/paper/article.qmd': ARTICLE,
  'manuscripts/paper/_frontmatter.yml': FRONTMATTER,
  'manuscripts/paper/_author.yml': AUTHORS,
  'manuscripts/paper/_abstract.yml': ABSTRACT,
  'manuscripts/paper/blocks/_001-introduction.qmd': BASE_INTRODUCTION,
};

/**
 * Build a complete file map from the base manuscript files plus overrides.
 * @param overrides - Files added to or replacing base files.
 * @returns Repository files for a seeded commit.
 */
function manuscriptFiles(overrides: Record<string, string> = {}): Record<string, string> {
  return { ...BASE_FILES, ...overrides };
}

/** Reader scenario: the published demo manuscript on its default branch. */
export const readerPublic: Scenario = {
  id: 'reader-public',
  title: 'Reader: published manuscript',
  description:
    'Reads the published demonstration manuscript in demo-lab/paper as an anonymous visitor.',
  group: 'read',
  goal: 'Read the published manuscript without signing in.',
  friction: 'read-only',
  steps: [
    {
      target: 'reader-shell',
      note: 'The reader opens the manuscript from a public repository, with no session involved.',
    },
    {
      target: 'manuscript-card-title',
      note: 'Title, authors and abstract all come from the manuscript metadata files.',
    },
    {
      target: 'reader-main',
      note: 'The body renders the manuscript blocks as published; nothing here edits anything.',
    },
  ],
  persona: 'demo-outsider',
  startPath: `/${OWNER}/${REPO}`,
  repos: {
    [`${OWNER}/${REPO}`]: {
      defaultBranch: 'main',
      commits: [
        {
          id: 'initial',
          branch: 'main',
          message: 'Publish demonstration manuscript',
          author: AUTHOR,
          timestamp: FIRST_TIMESTAMP,
          files: manuscriptFiles(),
        },
        {
          id: 'revision',
          branch: 'main',
          message: 'Expand the introduction',
          author: AUTHOR,
          timestamp: SECOND_TIMESTAMP,
          files: {
            'manuscripts/paper/blocks/_001-introduction.qmd': EXPANDED_INTRODUCTION,
          },
        },
      ],
      tags: { 'v1.0': 'initial' },
    },
  },
  flags: { published: true },
};

/** Reader scenario: compare the v1.0 tag against a feature branch. */
export const readerCompare: Scenario = {
  id: 'reader-compare',
  title: 'Reader: compare two refs',
  description:
    'Compares the released v1.0 tag with a feature branch that adds a discussion chapter.',
  group: 'read',
  goal: 'Compare the released v1.0 tag with the feature branch.',
  friction: 'read-only',
  steps: [
    {
      target: 'reader-shell',
      note: 'This route diffs two refs instead of opening one manuscript.',
    },
    {
      target: 'reader-main',
      note: 'The compare summary lists what the feature branch adds over v1.0.',
    },
  ],
  persona: 'demo-outsider',
  startPath: `/${OWNER}/${REPO}/compare/v1.0...feature`,
  repos: {
    [`${OWNER}/${REPO}`]: {
      defaultBranch: 'main',
      commits: [
        {
          id: 'initial',
          branch: 'main',
          message: 'Publish demonstration manuscript',
          author: AUTHOR,
          timestamp: FIRST_TIMESTAMP,
          files: manuscriptFiles(),
        },
        {
          id: 'feature',
          branch: 'feature',
          parents: ['initial'],
          message: 'Add a discussion chapter',
          author: AUTHOR,
          timestamp: SECOND_TIMESTAMP,
          files: {
            'manuscripts/paper/blocks/_002-discussion.qmd': DISCUSSION,
            'manuscripts/paper/article.qmd': FEATURE_ARTICLE,
          },
        },
      ],
      tags: { 'v1.0': 'initial' },
    },
  },
};

/** Reader scenario: open the manuscript at the v1.0 release tag. */
export const readerTag: Scenario = {
  id: 'reader-tag',
  title: 'Reader: released tag',
  description: 'Opens the manuscript at the immutable v1.0 tag while main has moved on.',
  group: 'read',
  goal: 'Read the manuscript pinned at the immutable v1.0 tag.',
  friction: 'read-only',
  steps: [
    {
      target: 'reader-shell',
      note: 'The tree route is pinned at the v1.0 tag rather than the default branch.',
    },
    {
      target: 'manuscript-card-title',
      note: 'Content matches the tag, so main can keep moving while this stays fixed.',
    },
  ],
  persona: 'demo-outsider',
  startPath: `/${OWNER}/${REPO}/tree/v1.0`,
  repos: {
    [`${OWNER}/${REPO}`]: {
      defaultBranch: 'main',
      commits: [
        {
          id: 'initial',
          branch: 'main',
          message: 'Publish demonstration manuscript',
          author: AUTHOR,
          timestamp: FIRST_TIMESTAMP,
          files: manuscriptFiles(),
        },
        {
          id: 'revision',
          branch: 'main',
          message: 'Expand the introduction',
          author: AUTHOR,
          timestamp: SECOND_TIMESTAMP,
          files: {
            'manuscripts/paper/blocks/_001-introduction.qmd': EXPANDED_INTRODUCTION,
          },
        },
      ],
      tags: { 'v1.0': 'initial' },
    },
  },
};

/** Every reader scenario, in list order. */
export const READER_SCENARIOS: Scenario[] = [readerPublic, readerCompare, readerTag];
