/**
 * Storybook catalog entries for {@link UserMenu}.
 *
 * Signed out the account button offers the GitHub sign-in link. Signed in it
 * shows the maintainer avatar and a menu with access management and sign-out.
 */

import type { Meta, StoryObj } from '@storybook/react';

import type { BffSession } from '../../github/bff-client';
import { UserMenu } from './UserMenu';

const SESSION: BffSession = {
  login: 'demo-maintainer',
  id: 1,
  name: 'Demo Maintainer',
  expiresAt: '2030-01-01T00:00:00Z',
};

const meta = {
  title: 'Editor/Header/UserMenu',
  component: UserMenu,
  parameters: { layout: 'centered' },
  args: {
    session: null,
    returnTo: '/demo-lab/citizen-science',
    onLogout: () => undefined,
    loginEnabled: true,
  },
} satisfies Meta<typeof UserMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

/** An anonymous visitor who can sign in with GitHub. */
export const SignedOut: Story = {};

/** A signed-in maintainer with access management and sign-out entries. */
export const SignedIn: Story = {
  args: { session: SESSION },
};
