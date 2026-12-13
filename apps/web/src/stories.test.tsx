// @vitest-environment jsdom
/**
 * Portable-stories smoke test for every `*.stories.tsx` module of the web app.
 *
 * The project preview imports the Tailwind stylesheet, which does not load in
 * the jsdom suite, so it is mocked with an empty annotation set. Storybook
 * composes each CSF module and every exported story is rendered once, which
 * fails the suite when a story throws or a discovered module exports nothing.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { composeStories, setProjectAnnotations } from '@storybook/react';
import * as previewAnnotations from '../.storybook/preview';
import * as ConflictCardStories from './components/conflicts/ConflictCard.stories';

vi.mock('../.storybook/preview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../.storybook/preview')>();
  return { ...actual, default: {} };
});

vi.mock('./components/SourceEditor', () => ({
  SourceEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label="Combined text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

/** Shape of a CSF module as returned by `import.meta.glob`. */
interface StoryModule {
  /** CSF default export describing the meta of the module. */
  default?: unknown;
  /** Story exports keyed by export name. */
  [key: string]: unknown;
}

const storyModules = import.meta.glob('./**/*.stories.tsx', {
  eager: true,
}) as Record<string, StoryModule>;

setProjectAnnotations([previewAnnotations.default]);

/**
 * Compose the stories of one CSF module, failing when it exports none.
 *
 * @param modulePath - Path of the discovered stories module, used in the error.
 * @param module - The imported CSF module.
 * @returns The composed story components keyed by export name.
 */
function composeModule(modulePath: string, module: StoryModule): Record<string, ComponentType> {
  const stories = composeStories(module as never) as Record<string, ComponentType>;
  if (Object.keys(stories).length === 0) {
    throw new Error(`Stories module ${modulePath} exports no story`);
  }
  return stories;
}

afterEach(cleanup);

describe('portable stories', () => {
  it('discovers at least one stories module', () => {
    expect(Object.keys(storyModules).length).toBeGreaterThan(0);
  });

  it('fails a module that exports no story', () => {
    expect(() => composeModule('./empty.stories.tsx', { default: { title: 'Empty' } })).toThrow(
      'exports no story',
    );
  });

  for (const [modulePath, module] of Object.entries(storyModules)) {
    describe(modulePath, () => {
      const stories = composeModule(modulePath, module);

      for (const [storyName, Story] of Object.entries(stories)) {
        it(`renders ${storyName}`, () => {
          render(<Story />);
        });
      }
    });
  }
});

describe('ConflictCard stories', () => {
  const { Unresolved, ResolvedLocal, ResolvedRemote } = composeStories(ConflictCardStories);

  it('renders both sides of an unresolved hunk', () => {
    render(<Unresolved />);

    expect(
      screen.getByText('OpenDraft keeps your manuscript in a Git repository you own.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('OpenDraft stores your manuscript in a repository you control.'),
    ).toBeInTheDocument();
  });

  it('renders the chosen local side of a resolved hunk', () => {
    render(<ResolvedLocal />);

    expect(
      screen.getByText('OpenDraft keeps your manuscript in a Git repository you own.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('OpenDraft stores your manuscript in a repository you control.'),
    ).not.toBeInTheDocument();
  });

  it('renders the chosen remote side of a resolved hunk', () => {
    render(<ResolvedRemote />);

    expect(
      screen.getByText('OpenDraft stores your manuscript in a repository you control.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('OpenDraft keeps your manuscript in a Git repository you own.'),
    ).not.toBeInTheDocument();
  });
});
