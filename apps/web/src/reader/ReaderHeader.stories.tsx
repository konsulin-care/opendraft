/**
 * Storybook catalog entries for {@link ReaderHeader}.
 *
 * The header always links back to the editor and shows the published
 * repository. The stories cover the signed-in reader with a manuscript
 * switcher and the anonymous reader of a repository without a manuscript
 * selection.
 */

import type { Meta, StoryObj } from '@storybook/react';

import type { BffSession } from '../github/bff-client';
import { ReaderHeader } from './ReaderHeader';
import type { ReaderHeaderProps } from './ReaderHeader';

/** Signed-in session of the maintainer persona. */
const SESSION: BffSession = {
  login: 'demo-maintainer',
  id: 1,
  name: 'Demo Maintainer',
  expiresAt: '2030-01-01T00:00:00Z',
};

/** Manuscripts offered by the inline switcher. */
const MANUSCRIPTS = [
  { id: 'intro', title: 'Introduction' },
  { id: 'methods', title: 'Methods' },
];

/** Handlers shared by the stories. */
const HANDLERS = {
  onLogout: () => undefined,
  onSelect: () => undefined,
  onSelectAll: () => undefined,
};

const meta = {
  title: 'Reader/ReaderHeader',
  component: ReaderHeader,
  parameters: { layout: 'fullscreen' },
  args: {
    session: SESSION,
    returnTo: '/demo-lab/citizen-science',
    title: 'Introduction',
    manuscripts: MANUSCRIPTS,
    selectedId: 'intro',
    ...HANDLERS,
  },
} satisfies Meta<typeof ReaderHeader>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A signed-in reader with the manuscript switcher next to the title. */
export const SignedIn: Story = {};

/** An anonymous reader of a repository without manuscripts. */
export const Anonymous: Story = {
  args: {
    session: null,
    title: undefined,
    manuscripts: [],
    selectedId: undefined,
  } satisfies Partial<ReaderHeaderProps>,
};
