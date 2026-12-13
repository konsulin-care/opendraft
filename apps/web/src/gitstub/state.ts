/**
 * Persistent gitstub state for the in-browser demo.
 *
 * The state lives as JSON at `/state.json` in the gitstub filesystem, which is
 * a LightningFS instance opened as `new LightningFS('gitstub')` by the demo
 * bootstrap. The storage namespace patch prefixes that database name per
 * scenario, so reloads keep pulls, personas and scenario flags.
 */

/** Capability level of a gitstub persona. */
export type GitstubRole = 'admin' | 'write' | 'read';

/** A fake GitHub account the demo can act as. */
export interface GitstubPersona {
  /** Login of the account. */
  login: string;
  /** Numeric account id. */
  id: number;
  /** Display name. */
  name: string;
  /** Capability level on scenario repositories. */
  role: GitstubRole;
  /** Avatar image URL. */
  avatarUrl: string;
}

/** A pull request tracked by the fake upstream. */
export interface GitstubPull {
  /** Pull request number. */
  number: number;
  /** Owner of the repository the pull request targets. */
  owner: string;
  /** Repository name the pull request targets. */
  repo: string;
  /** Pull request title. */
  title: string;
  /** Pull request body. */
  body: string;
  /** Head branch, optionally `owner:branch`. */
  head: string;
  /** Base branch. */
  base: string;
  /** HTML URL of the pull request. */
  url: string;
  /** Lifecycle state of the pull request. */
  state: 'open' | 'closed' | 'merged';
  /** Login of the author. */
  author: string;
  /** Creation timestamp as an ISO string. */
  createdAt: string;
}

/** Scenario switches that pre-arrange the fake upstream behaviour. */
export type GitstubScenarioFlags = Record<string, boolean>;

/** Full persisted gitstub state. */
export interface GitstubState {
  /** Login of the active persona, or null when signed out. */
  activePersona: string | null;
  /** Personas keyed by login. */
  personas: Record<string, GitstubPersona>;
  /** Pull requests known to the fake upstream. */
  pulls: GitstubPull[];
  /** Number assigned to the next created pull request. */
  nextPull: number;
  /** Scenario flags keyed by name. */
  flags: GitstubScenarioFlags;
}

/** Promise filesystem subset used to persist the state file. */
export interface GitstubFs {
  /** Read a file as UTF-8 text. */
  readFile(path: string, encoding: 'utf8'): Promise<string>;
  /** Write UTF-8 text to a file. */
  writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>;
}

/** Filesystem path of the persisted state document. */
export const STATE_PATH = '/state.json';

/** Personas shipped with every gitstub instance, keyed by login. */
export const DEFAULT_PERSONAS: Record<string, GitstubPersona> = {
  'demo-maintainer': {
    login: 'demo-maintainer',
    id: 1001,
    name: 'Demo Maintainer',
    role: 'admin',
    avatarUrl: 'https://avatars.githubusercontent.com/u/1001?v=4',
  },
  'demo-contributor': {
    login: 'demo-contributor',
    id: 1002,
    name: 'Demo Contributor',
    role: 'write',
    avatarUrl: 'https://avatars.githubusercontent.com/u/1002?v=4',
  },
  'demo-outsider': {
    login: 'demo-outsider',
    id: 1003,
    name: 'Demo Outsider',
    role: 'read',
    avatarUrl: 'https://avatars.githubusercontent.com/u/1003?v=4',
  },
};

/**
 * Build the state of a fresh gitstub instance.
 * @returns Default state with all personas and no active session.
 */
export function createDefaultState(): GitstubState {
  return {
    activePersona: null,
    personas: { ...DEFAULT_PERSONAS },
    pulls: [],
    nextPull: 1,
    flags: {},
  };
}

/**
 * Coerce a parsed JSON document into a complete {@link GitstubState}.
 * @param raw - Parsed value read from the state file.
 * @returns State with defaults filled in for missing fields.
 */
export function normalizeState(raw: unknown): GitstubState {
  const base = createDefaultState();
  if (typeof raw !== 'object' || raw === null) return base;
  const value = raw as Partial<GitstubState>;
  return {
    activePersona: typeof value.activePersona === 'string' ? value.activePersona : null,
    personas: { ...base.personas, ...(value.personas ?? {}) },
    pulls: Array.isArray(value.pulls) ? value.pulls : base.pulls,
    nextPull: typeof value.nextPull === 'number' ? value.nextPull : base.nextPull,
    flags: value.flags && typeof value.flags === 'object' ? value.flags : base.flags,
  };
}

/**
 * Resolve the active persona of a state document.
 * @param state - Current gitstub state.
 * @returns The active persona, or null when signed out or unknown.
 */
export function activePersona(state: GitstubState): GitstubPersona | null {
  if (!state.activePersona) return null;
  return state.personas[state.activePersona] ?? null;
}

/**
 * Read and write gitstub state as JSON in the gitstub filesystem.
 */
export class GitstubStateStore {
  private readonly fs: GitstubFs;
  private readonly path: string;

  /**
   * @param fs - Gitstub filesystem, normally `new LightningFS('gitstub')`.
   * @param path - State document path (default: `/state.json`).
   */
  constructor(fs: GitstubFs, path = STATE_PATH) {
    this.fs = fs;
    this.path = path;
  }

  /**
   * Load the persisted state, falling back to a fresh default state.
   * @returns The parsed state document.
   */
  async load(): Promise<GitstubState> {
    try {
      const raw = await this.fs.readFile(this.path, 'utf8');
      return normalizeState(JSON.parse(raw) as unknown);
    } catch {
      return createDefaultState();
    }
  }

  /**
   * Persist the state document as pretty-printed JSON.
   * @param state - State to write.
   */
  async save(state: GitstubState): Promise<void> {
    await this.fs.writeFile(this.path, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  }

  /**
   * Apply a mutation to the state and persist the result.
   * @param mutate - Mutation callback receiving the loaded state.
   * @returns The persisted state.
   */
  async update(mutate: (state: GitstubState) => void): Promise<GitstubState> {
    const state = await this.load();
    mutate(state);
    await this.save(state);
    return state;
  }
}
