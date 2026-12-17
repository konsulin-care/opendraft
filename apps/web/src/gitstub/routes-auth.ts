/**
 * Gitstub auth, owner and permission routes.
 *
 * JSON shapes mirror the Go handlers in `apps/bff/internal/httpapi`
 * (`session_mw.go`, `logout.go`, `owners.go`, `repo_actions.go`) so the real
 * client functions in `apps/web/src/github/bff-client.ts` behave identically
 * against the fake upstream.
 */

import type { GitstubRequestContext, GitstubRoute } from './router';
import { errorResponse, jsonResponse } from './router';
import type { GitstubPersona, GitstubRole } from './state';
import { activePersona } from './state';

/** Organization that owns the scenario repositories. */
export const DEMO_LAB = 'demo-lab';

/** Session lifetime reported by the session endpoint, in milliseconds. */
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

/** Default branch reported for every gitstub repository. */
const DEFAULT_BRANCH = 'main';

/** Owner entry shape of `GET /@api/owners`. */
export interface OwnerJson {
  /** Login of the account. */
  login: string;
  /** Account type: `User` or `Organization`. */
  type: string;
  /** Avatar image URL. */
  avatarUrl: string;
  /** Whether the installation covers all repositories. */
  allRepos: boolean;
}

/** Permissions shape of `GET /@api/repos/{owner}/{repo}/permissions`. */
export interface PermissionsJson {
  /** Default branch of the repository. */
  defaultBranch: string;
  /** Whether the viewer may push. */
  push: boolean;
  /** Whether the GitHub App is installed. */
  installed: boolean;
  /** Whether the repository is private. */
  private: boolean;
  /** Whether the repository policy allows forking. */
  allowForking: boolean;
  /** Whether the app is installed for all viewer repositories. */
  viewerInstalledAll: boolean;
}

/** Session shape of `GET /@api/auth/session`. */
export interface SessionJson {
  /** GitHub login of the signed-in user. */
  login: string;
  /** Display name. */
  name: string;
  /** Absolute session expiry as an RFC 3339 timestamp. */
  expiresAt: string;
  /** Numeric account id. */
  id: number;
}

/**
 * Describe whether a role may push to scenario repositories.
 * @param role - Persona capability level.
 * @returns True for admin and write personas.
 */
function canPush(role: GitstubRole): boolean {
  return role === 'admin' || role === 'write';
}

/**
 * Build the session answer for a persona.
 * @param persona - Signed-in persona.
 * @param now - Current time.
 * @returns The session JSON body.
 */
export function sessionFor(persona: GitstubPersona, now = new Date()): SessionJson {
  return {
    login: persona.login,
    name: persona.name,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    id: persona.id,
  };
}

/**
 * Build the owners a persona can publish to.
 *
 * Admins may publish to the scenario organization and their own account;
 * everyone else can only publish to their own account.
 *
 * @param persona - Signed-in persona.
 * @returns Owner entries in stable order.
 */
export function ownersFor(persona: GitstubPersona): OwnerJson[] {
  const owners: OwnerJson[] = [];
  if (persona.role === 'admin') {
    owners.push({
      login: DEMO_LAB,
      type: 'Organization',
      avatarUrl: 'https://avatars.githubusercontent.com/u/4242?v=4',
      allRepos: true,
    });
  }
  owners.push({
    login: persona.login,
    type: 'User',
    avatarUrl: persona.avatarUrl,
    allRepos: persona.role === 'admin',
  });
  return owners;
}

/**
 * Build the permissions answer for a persona on a repository.
 *
 * Installation is a repository-level fact: the demo-lab repositories have the
 * app installed, so every persona sees it installed. Push stays role-derived.
 * @param persona - Signed-in persona.
 * @returns The permissions JSON body.
 */
export function permissionsFor(persona: GitstubPersona): PermissionsJson {
  return {
    defaultBranch: DEFAULT_BRANCH,
    push: canPush(persona.role),
    installed: true,
    private: false,
    allowForking: true,
    viewerInstalledAll: true,
  };
}

/**
 * Resolve the active persona or answer 401 `unauthenticated`.
 * @param context - Request context.
 * @returns The persona, or the 401 response to return.
 */
async function requirePersona(
  context: GitstubRequestContext,
): Promise<GitstubPersona | Response> {
  const state = await context.store.load();
  const persona = activePersona(state);
  if (!persona) return errorResponse(401, 'unauthenticated');
  return persona;
}

/** Handler for `GET /@api/auth/session`. */
async function handleSession(context: GitstubRequestContext): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  return jsonResponse(sessionFor(persona));
}

/** Handler for `POST /@api/auth/logout`. */
async function handleLogout(context: GitstubRequestContext): Promise<Response> {
  await context.store.update((state) => {
    state.activePersona = null;
  });
  return new Response(null, { status: 204 });
}

/** Handler for `GET /@api/owners`. */
async function handleOwners(context: GitstubRequestContext): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  return jsonResponse(ownersFor(persona));
}

/** Handler for `GET /@api/repos/{owner}/{repo}/permissions`. */
async function handlePermissions(context: GitstubRequestContext): Promise<Response> {
  const persona = await requirePersona(context);
  if (persona instanceof Response) return persona;
  const { owner, repo } = context.params;
  if (!owner || !repo) return errorResponse(400, 'invalid_request');
  return jsonResponse(permissionsFor(persona));
}

/**
 * Build the auth, owner and permission routes of the gitstub.
 * @returns Routes serving the fake auth and repository metadata endpoints.
 */
export function authRoutes(): GitstubRoute[] {
  return [
    { method: 'GET', pattern: '/@api/auth/session', handler: handleSession },
    { method: 'POST', pattern: '/@api/auth/logout', handler: handleLogout },
    { method: 'GET', pattern: '/@api/owners', handler: handleOwners },
    { method: 'GET', pattern: '/@api/repos/{owner}/{repo}/permissions', handler: handlePermissions },
  ];
}
