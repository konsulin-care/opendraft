/**
 * Storybook catalog entries for {@link CompareSummary}.
 *
 * The summary reads the GitHub compare API, so every story installs a fetch
 * stub that answers with a fixed compare payload while it is mounted. The
 * stories cover a feature that is ahead of its base, a base that is ahead of
 * the compared head and two identical refs.
 */

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import type { Meta, StoryObj } from '@storybook/react';

import { CompareSummary } from './CompareSummary';
import type { ReaderRoute } from './route';

/** Fixed compare payload of a story. */
interface CompareFixture {
  /** Number of commits in the compared range. */
  totalCommits: number;
  /** Changed files below `manuscripts/`. */
  manuscripts: string[];
  /** Changed files outside `manuscripts/`. */
  otherFiles?: string[];
}

/** Shared route of the stories. */
const ROUTE: ReaderRoute = {
  owner: 'demo-lab',
  repo: 'citizen-science',
  compare: { base: 'main', head: 'review/round-2' },
};

/**
 * Build a GitHub compare payload from a fixture.
 * @param fixture - Counts and paths the payload should report.
 * @returns The JSON body of the compare API.
 */
function compareBody(fixture: CompareFixture): unknown {
  const commitShas = Array.from({ length: fixture.totalCommits }, (_, index) =>
    String(index + 1).repeat(40).slice(0, 40),
  );
  const files = [
    ...fixture.manuscripts.map((path) => ({ filename: path, status: 'modified' })),
    ...(fixture.otherFiles ?? []).map((path) => ({ filename: path, status: 'modified' })),
  ];
  return {
    merge_base_commit: { sha: 'a'.repeat(40) },
    commits: commitShas.map((sha) => ({ sha })),
    total_commits: fixture.totalCommits,
    files,
  };
}

/**
 * Build a fetch stub that answers every request with the compare payload.
 * @param fixture - Counts and paths the payload should report.
 * @returns A fetch implementation serving the fixture as JSON.
 */
function compareFetch(fixture: CompareFixture): typeof fetch {
  return async () =>
    new Response(JSON.stringify(compareBody(fixture)), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
}

/**
 * Install a compare fetch stub for the lifetime of the wrapped stories.
 * @param props - Fixture to serve and the story to render.
 * @returns The wrapped story.
 */
function CompareApiMock({ fixture, children }: { fixture: CompareFixture; children: ReactNode }) {
  const previous = useRef(globalThis.fetch);
  globalThis.fetch = compareFetch(fixture);

  useEffect(() => {
    const original = previous.current;
    return () => {
      globalThis.fetch = original;
    };
  }, []);

  return <>{children}</>;
}

/**
 * Decorate a story with the compare fetch stub of a fixture.
 * @param fixture - Counts and paths the payload should report.
 * @returns A Storybook decorator installing the stub.
 */
function withCompareApi(fixture: CompareFixture) {
  return function CompareApiDecorator(Story: () => ReactNode) {
    return (
      <CompareApiMock fixture={fixture}>
        <Story />
      </CompareApiMock>
    );
  };
}

const meta = {
  title: 'Reader/CompareSummary',
  component: CompareSummary,
  parameters: { layout: 'padded' },
  args: { route: ROUTE },
} satisfies Meta<typeof CompareSummary>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The compared head is ahead of its base with commits and manuscript changes. */
export const Ahead: Story = {
  decorators: [
    withCompareApi({
      totalCommits: 3,
      manuscripts: ['manuscripts/intro.qmd', 'manuscripts/methods.qmd'],
      otherFiles: ['README.md'],
    }),
  ],
};

/** The base is ahead of the compared head. */
export const Behind: Story = {
  decorators: [
    withCompareApi({ totalCommits: 1, manuscripts: ['manuscripts/intro.qmd'] }),
  ],
};

/** Both refs point at the same commit. */
export const Identical: Story = {
  decorators: [withCompareApi({ totalCommits: 0, manuscripts: [] })],
};
