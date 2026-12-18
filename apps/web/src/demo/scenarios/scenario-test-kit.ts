/**
 * Shared helpers for scenario tests: gitstub setup, repository seeding
 * assertions, source test-id collection and conflict extraction.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { mergeTree } from '@opendraft/manuscript';
import { MemoryFS } from '@opendraft/git';
import { loadPublicSnapshot } from '../../reader/github-public';
import { createGitstub } from '../../gitstub';
import type { Scenario } from './types';

/** Collect every data-testid string declared in the app's .tsx sources. */
export function sourceTestIds(): Set<string> {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const ids = new Set<string>();
  for (const entry of readdirSync(root, { recursive: true })) {
    const path = String(entry);
    if (!path.endsWith('.tsx')) continue;
    for (const match of readFileSync(join(root, path), 'utf8').matchAll(/data-testid="([^"]+)"/g)) {
      ids.add(match[1]);
    }
  }
  return ids;
}

/**
 * Create a fresh gitstub over a memory filesystem.
 * @returns A new gitstub handle.
 */
export function makeGitstub(): ReturnType<typeof createGitstub> {
  return createGitstub({ fs: new MemoryFS() });
}

/**
 * Wrap a gitstub handle as a fetch implementation for the real BFF clients.
 * @param gitstub - The gitstub handle to route requests through.
 * @returns A fetch-compatible function backed by the gitstub.
 */
export function gitstubFetch(gitstub: ReturnType<typeof createGitstub>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(new URL(String(input), 'http://gitstub.local'), init);
    const response = await gitstub.handle(request);
    if (response === null) throw new Error(`unhandled gitstub request: ${String(input)}`);
    return response;
  }) as typeof fetch;
}

/**
 * Assert that a repository was seeded with manuscript files.
 * @param gitstub - The gitstub holding the seeded repository.
 * @param scenario - The scenario declaring the repository.
 * @param repository - Repository key as `owner/repo`.
 * @param defaultBranch - Branch expected to carry the seed.
 */
export async function expectManuscriptRepo(
  gitstub: ReturnType<typeof createGitstub>,
  scenario: Scenario,
  repository: string,
  defaultBranch: string,
): Promise<void> {
  const [owner, repo] = repository.split('/');
  expect(await gitstub.repos.has(owner, repo)).toBe(true);
  const branches = await gitstub.repos.listBranches(owner, repo);
  expect(branches.map((branch) => branch.name)).toContain(defaultBranch);
  const files = await readRefFiles(gitstub, repository, scenario.repos[repository].defaultBranch);
  expect(files.get('opendraft.yml')).toContain('manuscripts/paper');
  expect(files.has('manuscripts/paper/article.qmd')).toBe(true);
  expect(files.has('manuscripts/paper/_frontmatter.yml')).toBe(true);
  expect(files.has('manuscripts/references.bib')).toBe(true);
}

/**
 * Read every file of one ref through the real public reader client.
 * @param gitstub - The gitstub holding the repository.
 * @param repository - Repository key as `owner/repo`.
 * @param ref - Branch, tag or commit to read.
 * @returns All files reachable at the ref keyed by path.
 */
export async function readRefFiles(
  gitstub: ReturnType<typeof createGitstub>,
  repository: string,
  ref: string,
): Promise<Map<string, string>> {
  const [owner, repo] = repository.split('/');
  const snapshot = await loadPublicSnapshot(owner, repo, ref, gitstubFetch(gitstub));
  const files = new Map(snapshot.files);
  for (const entry of snapshot.tree ?? []) {
    if (!files.has(entry.path) && snapshot.fetchBlob) {
      files.set(entry.path, await snapshot.fetchBlob(entry.path, entry.sha));
    }
  }
  return files;
}

/**
 * Extract the conflict segments from a merge result.
 * @param merged - Result of `mergeTree`.
 * @returns Every conflict segment across all merged files.
 */
export function collectConflicts(merged: Awaited<ReturnType<typeof mergeTree>>) {
  return merged.files.flatMap((file) => file.segments.filter((s) => s.kind === 'conflict'));
}
