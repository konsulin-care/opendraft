// @vitest-environment jsdom
/**
 * Reviewer identity helpers: author labels, avatar URLs, session profiles,
 * initials and the avatar with its initials fallback.
 */
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { BffSession } from '../github/bff-client';
import {
  AUTHOR_AVATAR_TEST_ID,
  AVATAR_INITIALS_TEST_ID,
  AuthorAvatar,
  authorAvatarUrl,
  authorLabel,
  initials,
  sessionToProfile,
} from './author-avatar';
import { LOCAL_HANDLE } from './review-identity';

/** Signed-in session of the viewer. */
const SESSION: BffSession = {
  login: 'octocat',
  id: 583231,
  name: 'The Octocat',
  expiresAt: '2030-01-01T00:00:00Z',
};

describe('authorLabel', () => {
  it('shows the session display name for the signed-in reviewer', () => {
    expect(authorLabel('octocat', SESSION)).toBe('The Octocat');
  });

  it('falls back to the login when the session has no display name', () => {
    expect(authorLabel('octocat', { ...SESSION, name: null })).toBe('octocat');
  });

  it('shows the login of another author', () => {
    expect(authorLabel('sari', SESSION)).toBe('sari');
  });

  it('shows Anonymous for the local handle', () => {
    expect(authorLabel(LOCAL_HANDLE, SESSION)).toBe('Anonymous');
    expect(authorLabel(LOCAL_HANDLE, null)).toBe('Anonymous');
  });
});

describe('sessionToProfile', () => {
  it('maps the session to its display name and user-id avatar URL', () => {
    expect(sessionToProfile(SESSION)).toEqual({
      login: 'octocat',
      name: 'The Octocat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/583231?s=64',
    });
  });
});

describe('authorAvatarUrl', () => {
  it('uses the session user id for the signed-in reviewer', () => {
    expect(authorAvatarUrl('octocat', SESSION)).toBe(
      'https://avatars.githubusercontent.com/u/583231?s=64',
    );
  });

  it('uses a login-based GitHub image for another author', () => {
    expect(authorAvatarUrl('sari', SESSION)).toBe('https://github.com/sari.png?size=64');
  });

  it('has no image for the local handle', () => {
    expect(authorAvatarUrl(LOCAL_HANDLE, SESSION)).toBeNull();
    expect(authorAvatarUrl(LOCAL_HANDLE, null)).toBeNull();
  });
});

describe('initials', () => {
  it('derives initials from the display name', () => {
    expect(initials('The Octocat')).toBe('TO');
    expect(initials('Budi Santoso')).toBe('BS');
    expect(initials('Anonymous')).toBe('A');
    expect(initials('')).toBe('?');
  });
});

describe('AuthorAvatar', () => {
  it('renders the session avatar of the signed-in reviewer', () => {
    render(<AuthorAvatar author="octocat" session={SESSION} />);

    const image = screen.getByRole('img', { name: 'The Octocat' });
    expect(image).toHaveAttribute('src', 'https://avatars.githubusercontent.com/u/583231?s=64');
  });

  it('renders the login-based image of another author', () => {
    render(<AuthorAvatar author="sari" session={SESSION} />);

    const image = screen.getByRole('img', { name: 'sari' });
    expect(image).toHaveAttribute('src', 'https://github.com/sari.png?size=64');
  });

  it('renders an initials circle for the local handle', () => {
    render(<AuthorAvatar author={LOCAL_HANDLE} session={SESSION} />);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByTestId(AVATAR_INITIALS_TEST_ID)).toHaveTextContent('A');
  });

  it('renders transcribed initials without an image when a name is given', () => {
    render(<AuthorAvatar author={LOCAL_HANDLE} session={SESSION} name="Abua Kim" />);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByTestId(AVATAR_INITIALS_TEST_ID)).toHaveTextContent('AK');
  });

  it('falls back to an initials circle when the image fails to load', () => {
    render(<AuthorAvatar author="octocat" session={SESSION} />);

    fireEvent.error(screen.getByTestId(AUTHOR_AVATAR_TEST_ID).querySelector('img')!);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByTestId(AVATAR_INITIALS_TEST_ID)).toHaveTextContent('TO');
  });
});
