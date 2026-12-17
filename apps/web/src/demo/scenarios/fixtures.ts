/**
 * Shared manuscript fixtures for the suggest and review demo scenarios: the
 * repository identity, the base manuscript files and the base commit builder.
 */

import type { CommitSpec } from '@opendraft/git';

/** Owner of the demonstration repository. */
export const OWNER = 'demo-lab';
/** Name of the demonstration repository. */
export const REPO = 'paper';
/** Fully qualified key of the demonstration repository. */
export const REPO_KEY = `${OWNER}/${REPO}`;
/** Author of the base manuscript commit. */
export const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
/** Author of the contributor suggestion commits. */
export const CONTRIBUTOR = { name: 'Demo Contributor', email: 'demo-contributor@example.com' };
/** Timestamp of the base commit. */
export const BASE_TIMESTAMP = 1_700_000_000;
/** Timestamp of the suggestion and default-branch edits. */
export const EDIT_TIMESTAMP = 1_700_001_000;
/** Creation timestamp used for pre-arranged pull requests. */
export const PULL_CREATED_AT = '2023-11-14T22:20:00Z';
/** Path of the introduction block every scenario edits. */
export const BLOCK_PATH = 'manuscripts/paper/blocks/_001-introduction.qmd';

/** OpenDraft configuration file of the demonstration repository. */
export const CONFIG = `protocol:
  name: opendraft
  version: 1.0.0
manuscripts:
  - id: paper
    path: manuscripts/paper
`;

/** Article entry file of the demonstration manuscript. */
export const ARTICLE = `---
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

/** Frontmatter metadata file of the demonstration manuscript. */
export const FRONTMATTER = `title: "Coastal Resilience Under Rising Seas"
date: 2024-01-15
license: "CC BY 4.0"
`;

/** Author metadata file of the demonstration manuscript. */
export const AUTHORS = `authors:
  - name:
      given: Ada
      family: Lovelace
`;

/** Abstract metadata file of the demonstration manuscript. */
export const ABSTRACT =
  'abstract: "A demonstration manuscript about coastal resilience and sea-level rise."\n';

/** Bibliography file of the demonstration manuscript. */
export const REFERENCES = `@article{doe2024,
  title = {Example Article},
  author = {Doe, Jane},
  journal = {Journal of Examples},
  year = {2024},
}
`;

/** Introduction block of the base commit. */
export const BASE_INTRODUCTION =
  '# Introduction\n\nCoastal communities face rising seas and need evidence-based adaptation.\n';

/** Introduction block written on the default branch in the conflict scenarios. */
export const DEFAULT_INTRODUCTION =
  '# Introduction\n\nDefault branch: adaptation planning must start with regional risk assessments.\n';

/** Introduction block written in the suggestion in the conflict scenarios. */
export const SUGGESTION_INTRODUCTION =
  '# Introduction\n\nSuggestion: adaptation planning must centre affected households first.\n';

/** Base manuscript files keyed by repository-relative path. */
export const BASE_FILES: Record<string, string> = {
  'opendraft.yml': CONFIG,
  'manuscripts/references.bib': REFERENCES,
  'manuscripts/paper/article.qmd': ARTICLE,
  'manuscripts/paper/_frontmatter.yml': FRONTMATTER,
  'manuscripts/paper/_author.yml': AUTHORS,
  'manuscripts/paper/_abstract.yml': ABSTRACT,
  [BLOCK_PATH]: BASE_INTRODUCTION,
};

/**
 * Build the manuscript files with optional per-path overrides.
 * @param overrides - Files replacing or adding to the base file set.
 * @returns A fresh record of every manuscript file.
 */
export function manuscriptFiles(overrides: Record<string, string> = {}): Record<string, string> {
  return { ...BASE_FILES, ...overrides };
}

/**
 * Build the base commit every suggest and review scenario starts from.
 * @param files - Files included in the commit, defaults to the manuscript files.
 * @returns The base commit specification.
 */
export function baseCommit(files: Record<string, string> = manuscriptFiles()): CommitSpec {
  return {
    id: 'base',
    branch: 'main',
    message: 'Publish demonstration manuscript',
    author: AUTHOR,
    timestamp: BASE_TIMESTAMP,
    files,
  };
}
