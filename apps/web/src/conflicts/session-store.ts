/**
 * Pending conflict session and user decisions, persisted as one JSON document.
 *
 * A session describes the three-way merge that produced the current conflict
 * hunks. Decisions live next to it, keyed by hunk id, so an abort can drop the
 * session while a later merge still reuses earlier choices. Decisions expire
 * after 30 days.
 */

import type {
  ConflictHunk,
  Decisions,
  Resolution,
  TreeMerge,
} from '@opendraft/manuscript';

/** Storage key holding the whole conflict document. */
export const CONFLICT_SESSION_KEY = 'conflict-session';

/** Alias of {@link ConflictStorage} for callers that spell it session-first. */
export type SessionStorage = ConflictStorage;

/** Alias of {@link ConflictSessionStore} for callers that spell it session-first. */
export type SessionStore = ConflictSessionStore;

/** Decisions older than this are dropped when the document is loaded. */
const DECISION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Minimal key/value storage the session store is built on. */
export interface ConflictStorage {
  /** Read one value, or null when it does not exist. */
  get(key: string): Promise<string | null>;
  /** Write one value. */
  set(key: string, value: string): Promise<void>;
  /** Delete one value. */
  delete(key: string): Promise<void>;
}

/** Author of a remote commit that touched a path. */
export interface RemoteAuthor {
  /** Git author name or GitHub login. */
  name: string;
  /** ISO timestamp of the commit. */
  timestamp: string;
}

/** The merge session waiting for the user's decisions. */
export interface ConflictSession {
  /** Which flow produced the session. */
  kind: 'save' | 'restart' | 'update';
  /** Common ancestor commit of the merge. */
  baseSha: string;
  /** Pre-merge HEAD, kept as the abort backup. */
  localSha: string;
  /** Remote commit that was merged in. */
  remoteSha: string;
  /** Local branch receiving the merge. */
  branch: string;
  /** The tree merge with every clean segment and conflict hunk. */
  merge: TreeMerge;
  /** Remote authors per repository-relative path. */
  authors: Record<string, RemoteAuthor[]>;
  /** ISO timestamp of when the session was created. */
  createdAt: string;
}

/** A decision together with the time it was made. */
export interface StoredDecision {
  /** The user's resolution. */
  resolution: Resolution;
  /** ISO timestamp of the decision. */
  at: string;
}

/** Persisted document holding the session and the decisions. */
export interface ConflictDocument {
  /** Document format version. */
  version: 1;
  /** Pending session, or null after an abort. */
  session: ConflictSession | null;
  /** Decisions keyed by hunk id. */
  decisions: Record<string, StoredDecision>;
}

/** Options accepted by the session store. */
export interface ConflictSessionStoreOptions {
  /** Clock used for decision timestamps and expiry; defaults to `Date`. */
  now?: () => Date;
}

/** Public API of the conflict session store. */
export interface ConflictSessionStore {
  /** Load the pending session, dropping expired decisions first. */
  loadSession(): Promise<ConflictSession | null>;
  /** Persist a session, keeping the existing decisions. */
  saveSession(session: ConflictSession): Promise<void>;
  /** Record the resolution of one hunk id. */
  setDecision(hunkId: string, resolution: Resolution): Promise<void>;
  /** Decisions that belong to the hunks of this merge, keyed by hunk id. */
  decisionsFor(merge: TreeMerge): Promise<Decisions>;
  /** Drop the session but keep the decisions for a later merge. */
  abortSession(): Promise<void>;
  /** Drop the session and the decisions. */
  purgeSession(): Promise<void>;
}

function emptyDocument(): ConflictDocument {
  return { version: 1, session: null, decisions: {} };
}

function parseDocument(raw: string | null): ConflictDocument {
  if (raw === null) return emptyDocument();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return emptyDocument();
    const candidate = parsed as Partial<ConflictDocument>;
    return {
      version: 1,
      session: candidate.session ?? null,
      decisions:
        typeof candidate.decisions === 'object' && candidate.decisions !== null
          ? candidate.decisions
          : {},
    };
  } catch {
    return emptyDocument();
  }
}

function conflictHunks(merge: TreeMerge): ConflictHunk[] {
  const hunks: ConflictHunk[] = [];
  for (const file of merge.files) {
    for (const segment of file.segments) {
      if (segment.kind === 'conflict') hunks.push(segment.hunk);
    }
  }
  return hunks;
}

function freshDecisions(
  decisions: Record<string, StoredDecision>,
  now: Date,
): Record<string, StoredDecision> {
  const kept: Record<string, StoredDecision> = {};
  for (const [id, decision] of Object.entries(decisions)) {
    const at = Date.parse(decision.at);
    if (Number.isNaN(at) || now.getTime() - at <= DECISION_TTL_MS) {
      kept[id] = decision;
    }
  }
  return kept;
}

interface DocumentState {
  ensureLoaded(): Promise<ConflictDocument>;
  persist(next: ConflictDocument): Promise<void>;
  reset(): void;
}

function createDocumentState(
  storage: ConflictStorage,
  now: () => Date,
): DocumentState {
  let document: ConflictDocument | null = null;
  return {
    async ensureLoaded(): Promise<ConflictDocument> {
      if (document !== null) return document;
      const loaded = parseDocument(await storage.get(CONFLICT_SESSION_KEY));
      const decisions = freshDecisions(loaded.decisions, now());
      document = { ...loaded, decisions };
      const dropped =
        Object.keys(decisions).length !== Object.keys(loaded.decisions).length;
      if (dropped) {
        await storage.set(CONFLICT_SESSION_KEY, JSON.stringify(document));
      }
      return document;
    },
    async persist(next: ConflictDocument): Promise<void> {
      document = next;
      await storage.set(CONFLICT_SESSION_KEY, JSON.stringify(next));
    },
    reset(): void {
      document = null;
    },
  };
}

async function decisionsForMerge(
  state: DocumentState,
  merge: TreeMerge,
): Promise<Decisions> {
  const current = await state.ensureLoaded();
  const decisions: Record<string, Resolution> = {};
  for (const hunk of conflictHunks(merge)) {
    const stored = current.decisions[hunk.id];
    if (stored !== undefined) decisions[hunk.id] = stored.resolution;
  }
  return decisions;
}

/**
 * Create a conflict session store over the given storage.
 *
 * @param storage Key/value storage that persists the document.
 * @param options Optional clock used for decision timestamps and expiry.
 * @returns The session store.
 */
export function createConflictSessionStore(
  storage: ConflictStorage,
  options: ConflictSessionStoreOptions = {},
): ConflictSessionStore {
  const now = options.now ?? (() => new Date());
  const state = createDocumentState(storage, now);
  return {
    async loadSession(): Promise<ConflictSession | null> {
      return (await state.ensureLoaded()).session;
    },
    async saveSession(session: ConflictSession): Promise<void> {
      const current = await state.ensureLoaded();
      await state.persist({ ...current, session });
    },
    async setDecision(
      hunkId: string,
      resolution: Resolution,
    ): Promise<void> {
      const current = await state.ensureLoaded();
      await state.persist({
        ...current,
        decisions: {
          ...current.decisions,
          [hunkId]: { resolution, at: now().toISOString() },
        },
      });
    },
    decisionsFor: (merge) => decisionsForMerge(state, merge),
    async abortSession(): Promise<void> {
      const current = await state.ensureLoaded();
      await state.persist({ ...current, session: null });
    },
    async purgeSession(): Promise<void> {
      state.reset();
      await storage.delete(CONFLICT_SESSION_KEY);
    },
  };
}

/**
 * Create a conflict session store; same as
 * {@link createConflictSessionStore}.
 *
 * @param storage Key/value storage that persists the document.
 * @param options Optional clock used for decision timestamps and expiry.
 * @returns The session store.
 */
export function createSessionStore(
  storage: ConflictStorage,
  options: ConflictSessionStoreOptions = {},
): ConflictSessionStore {
  return createConflictSessionStore(storage, options);
}

/**
 * Create an in-memory conflict storage, mainly for tests.
 *
 * @returns Storage backed by a `Map`.
 */
export function createMemoryConflictStorage(): ConflictStorage {
  const entries = new Map<string, string>();
  return {
    async get(key): Promise<string | null> {
      return entries.get(key) ?? null;
    },
    async set(key, value): Promise<void> {
      entries.set(key, value);
    },
    async delete(key): Promise<void> {
      entries.delete(key);
    },
  };
}
