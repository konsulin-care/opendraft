/**
 * Reviewer identity for every review surface.
 *
 * A signed-in viewer is shown by their session display name and user-id
 * avatar; other authors are shown by login with a login-derived GitHub image.
 * The reserved local handle has neither: it reads as `Anonymous` and falls
 * back to an initials circle, as does any image that fails to load.
 */

import { useState } from 'react';

import type { BffSession } from '../github/bff-client';
import { LOCAL_HANDLE } from './review-identity';

/** Label shown for the reserved anonymous, local-only author. */
export const ANONYMOUS_LABEL = 'Anonymous';

/** Edge length in pixels of the avatar image and its initials fallback. */
export const DEFAULT_AVATAR_SIZE = 64;

/** Test id of the avatar wrapper. */
export const AUTHOR_AVATAR_TEST_ID = 'author-avatar';

/** Test id of the initials fallback circle. */
export const AVATAR_INITIALS_TEST_ID = 'avatar-initials';

/** Minimal session identity needed to resolve a reviewer. */
export type ReviewerSession = Pick<BffSession, 'login' | 'id' | 'name'>;

/** Display identity of one reviewer. */
export interface ReviewerProfile {
  /** GitHub login of the reviewer. */
  login: string;
  /** Display name, falling back to the login when the account has none. */
  name: string;
  /** Avatar image URL, or null when no image exists. */
  avatarUrl: string | null;
}

/**
 * Check whether two logins denote the same GitHub account.
 *
 * @param left - First login.
 * @param right - Second login.
 * @returns `true` when both logins match case-insensitively.
 */
function sameLogin(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * Strip whitespace and fall back to the login for an empty display name.
 *
 * @param session - Session whose display name is resolved.
 * @returns The trimmed display name, or the login.
 */
function displayNameOf(session: ReviewerSession): string {
  const name = session.name?.trim() ?? '';
  return name === '' ? session.login : name;
}

/**
 * Build the avatar URL of a GitHub user from their numeric id.
 *
 * @param id - Numeric GitHub user id.
 * @param size - Requested square edge length in pixels.
 * @returns The GitHub avatar URL.
 */
export function userAvatarUrl(id: number, size: number = DEFAULT_AVATAR_SIZE): string {
  return `https://avatars.githubusercontent.com/u/${id}?s=${size}`;
}

/**
 * Build the avatar URL of a GitHub account from its login.
 *
 * @param login - GitHub login.
 * @param size - Requested square edge length in pixels.
 * @returns The login-derived GitHub avatar URL.
 */
export function loginAvatarUrl(login: string, size: number = DEFAULT_AVATAR_SIZE): string {
  return `https://github.com/${login}.png?size=${size}`;
}

/**
 * Map a signed-in session to its reviewer profile.
 *
 * @param session - Session of the signed-in reviewer.
 * @returns The login, display name and user-id avatar URL.
 */
export function sessionToProfile(session: ReviewerSession): ReviewerProfile {
  return {
    login: session.login,
    name: displayNameOf(session),
    avatarUrl: userAvatarUrl(session.id),
  };
}

/**
 * Resolve the display label of a thread author.
 *
 * The viewer's own threads use the session display name, other authors keep
 * their login, and the local handle always reads as {@link ANONYMOUS_LABEL}.
 *
 * @param author - Login recorded on the thread.
 * @param session - Session of the signed-in viewer, or null when anonymous.
 * @returns The label shown next to the thread.
 */
export function authorLabel(author: string, session: ReviewerSession | null): string {
  if (author === LOCAL_HANDLE) return ANONYMOUS_LABEL;
  if (session !== null && sameLogin(author, session.login)) return displayNameOf(session);
  return author;
}

/**
 * Resolve the avatar URL of a thread author.
 *
 * The viewer's own threads use the session user id, other authors use a
 * login-derived GitHub image and the local handle has no image at all.
 *
 * @param author - Login recorded on the thread.
 * @param session - Session of the signed-in viewer, or null when anonymous.
 * @param size - Requested square edge length in pixels.
 * @returns The avatar URL, or null when the author has no image.
 */
export function authorAvatarUrl(
  author: string,
  session: ReviewerSession | null,
  size: number = DEFAULT_AVATAR_SIZE,
): string | null {
  if (author === LOCAL_HANDLE) return null;
  if (session !== null && sameLogin(author, session.login)) return userAvatarUrl(session.id, size);
  return loginAvatarUrl(author, size);
}

/**
 * Derive the initials shown in an avatar fallback circle.
 *
 * Multiple-word names use the first letter of the first and last word; a
 * single word uses its first letter. An empty name yields `?`.
 *
 * @param name - Display name to derive initials from.
 * @returns One or two uppercase letters, or `?` for an empty name.
 */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0].charAt(0).toUpperCase();
  if (words.length === 1) return first;
  const last = words[words.length - 1].charAt(0).toUpperCase();
  return `${first}${last}`;
}

/** Props for {@link AuthorAvatar}. */
export interface AuthorAvatarProps {
  /** Login recorded on the thread. */
  author: string;
  /** Session of the signed-in viewer, or null when anonymous. */
  session: ReviewerSession | null;
  /**
   * Transcribed source name. When set it is the label and no image URL is
   * derived, so a non-GitHub name never resolves to a GitHub avatar.
   */
  name?: string;
  /** Optional extra classes for the outer wrapper. */
  className?: string;
  /** Edge length of the avatar in pixels. */
  size?: number;
}

/**
 * Render a reviewer avatar, falling back to an initials circle.
 *
 * The image is dropped as soon as it fails to load, so a remote GitHub image
 * that is unavailable shows the derived initials instead of a broken icon.
 *
 * @param props - See {@link AuthorAvatarProps}.
 * @returns The avatar image or its initials fallback.
 */
export function AuthorAvatar({
  author,
  session,
  name,
  className,
  size = DEFAULT_AVATAR_SIZE,
}: AuthorAvatarProps) {
  const transcribed = name !== undefined && name.trim() !== '';
  const label = transcribed ? name : authorLabel(author, session);
  const url = transcribed ? null : authorAvatarUrl(author, session, size);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = url !== null && failedUrl !== url;
  const dimension = { width: size, height: size };

  return (
    <span
      data-testid={AUTHOR_AVATAR_TEST_ID}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className ?? ''}`}
      style={dimension}
    >
      {showImage ? (
        <img
          src={url}
          alt={label}
          style={dimension}
          className="object-cover"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <span
          data-testid={AVATAR_INITIALS_TEST_ID}
          aria-label={label}
          className="flex h-full w-full items-center justify-center rounded-full bg-gray-200 text-xs font-medium text-gray-700"
        >
          {initials(label)}
        </span>
      )}
    </span>
  );
}

export default AuthorAvatar;
