/**
 * Local, mutable review session draft, persisted as JSON under one storage key.
 * Draft items may be edited or removed while local; a sent session is append-only.
 */

import { newItemId } from '@opendraft/review';
import type { ReviewDecision, ReviewSession, ThreadItem } from '@opendraft/review';
import {
  buildSession,
  clampAt,
  emptyState,
  formatAt,
  restoreState,
  toPersisted,
} from './draft-store-codec';
import type { DraftDecision, DraftReply, DraftState } from './draft-store-codec';

export type { DraftDecision, DraftReply } from './draft-store-codec';

/** Minimal asynchronous key-value storage used by the draft. */
export interface DraftStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Configuration needed to build and identify a draft. */
export interface ReviewDraftOptions {
  /** GitHub login of the draft author; prefixes generated item ids. */
  login: string;
  /** Default base commit SHA for items in this draft. */
  base: string;
  now?: () => Date;
  random?: () => number;
  /** Ids already used in the manuscript; new ids avoid them. */
  taken?: ReadonlySet<string>;
  /** Latest timestamp already recorded on a thread, used to keep new entries causal. */
  latestAt?: (threadId: string) => string | undefined;
}

/** Anchor and comment fields accepted when creating a draft thread. */
export interface DraftItemInput {
  file?: string;
  start?: number;
  end?: number;
  exact?: string;
  prefix?: string;
  suffix?: string;
  comment?: string;
  /** Presence of `replace` marks the item as a suggestion. */
  replace?: string;
  base?: string;
}

/**
 * Public API of a review draft store.
 *
 * Items, replies and decisions are the unsaved work; `toSession()` turns them
 * into the session file a save would write.
 */
export interface ReviewDraftStore {
  load(): Promise<ReviewDraftStore>;
  addItem(input: DraftItemInput): ThreadItem;
  updateItem(id: string, patch: Partial<DraftItemInput>): ThreadItem;
  removeItem(id: string): boolean;
  /** Revert the last item mutation; returns false when history is empty. */
  undo(): boolean;
  reply(threadId: string, comment: string): DraftReply;
  stageDecision(threadId: string, decision: ReviewDecision | null): void;
  decisionFor(threadId: string): ReviewDecision | undefined;
  items(): ThreadItem[];
  replies(): DraftReply[];
  decisions(): DraftDecision[];
  unsavedCount(): number;
  toSession(): ReviewSession;
  flush(): Promise<void>;
  clear(): Promise<void>;
}

interface DraftWriter {
  persist(state: DraftState): void;
  flush(): Promise<void>;
  clear(): Promise<void>;
}

/** Create a writer that serializes writes and never rejects. */
const createWriter = (storage: DraftStorage, key: string): DraftWriter => {
  let written: Promise<void> = Promise.resolve();
  const enqueue = (action: () => Promise<void>): void => {
    written = written.then(action).catch(() => undefined);
  };
  return {
    persist: (state) => enqueue(() => storage.set(key, JSON.stringify(toPersisted(state)))),
    flush: () => written,
    clear: () => {
      enqueue(() => storage.delete(key));
      return written;
    },
  };
};

/** Mutable draft store; see {@link ReviewDraftStore}. */
class DraftStore implements ReviewDraftStore {
  private state = emptyState();
  private history: ThreadItem[][] = [];
  private readonly writer: DraftWriter;
  private readonly now: () => Date;
  private readonly random: () => number;

  constructor(
    private readonly storage: DraftStorage,
    private readonly key: string,
    private readonly options: ReviewDraftOptions,
  ) {
    this.writer = createWriter(storage, key);
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
  }
  async load(): Promise<ReviewDraftStore> {
    this.state = restoreState(await this.storage.get(this.key));
    this.history = [];
    return this;
  }
  addItem(input: DraftItemInput): ThreadItem {
    const known = [...this.state.items.map((item) => item.id), ...(this.options.taken ?? [])];
    const item: ThreadItem = {
      id: newItemId(this.options.login, this.random, new Set(known)),
      ...input,
      at: formatAt(this.now()),
    };
    this.rememberItems();
    this.commit({ ...this.state, items: [...this.state.items, item] });
    return item;
  }
  updateItem(id: string, patch: Partial<DraftItemInput>): ThreadItem {
    const current = this.state.items.find((item) => item.id === id);
    if (current === undefined) {
      throw new Error(`Cannot update unknown draft item: ${id}`);
    }
    const next: ThreadItem = { ...current, ...patch };
    const items = this.state.items.map((item) => (item.id === id ? next : item));
    this.rememberItems();
    this.commit({ ...this.state, items });
    return next;
  }
  removeItem(id: string): boolean {
    if (!this.state.items.some((item) => item.id === id)) {
      return false;
    }
    this.rememberItems();
    this.commit({ ...this.state, items: this.state.items.filter((item) => item.id !== id) });
    return true;
  }
  undo(): boolean {
    const previous = this.history.pop();
    if (previous === undefined) {
      return false;
    }
    this.commit({ ...this.state, items: previous });
    return true;
  }
  reply(threadId: string, comment: string): DraftReply {
    const entry: DraftReply = { re: threadId, comment, at: this.atFor(threadId) };
    this.commit({ ...this.state, replies: [...this.state.replies, entry] });
    return entry;
  }
  stageDecision(threadId: string, decision: ReviewDecision | null): void {
    const rest = this.state.decisions.filter((entry) => entry.threadId !== threadId);
    const decisions =
      decision === null ? rest : [...rest, { threadId, decision, at: this.atFor(threadId) }];
    this.commit({ ...this.state, decisions });
  }
  decisionFor(threadId: string): ReviewDecision | undefined {
    return this.state.decisions.find((entry) => entry.threadId === threadId)?.decision;
  }
  items = (): ThreadItem[] => [...this.state.items];
  replies = (): DraftReply[] => [...this.state.replies];
  decisions = (): DraftDecision[] => [...this.state.decisions];
  unsavedCount(): number {
    const { items, replies, decisions } = this.state;
    return items.length + replies.length + decisions.length;
  }
  toSession(): ReviewSession {
    return buildSession(this.state, this.options.base);
  }
  flush(): Promise<void> {
    return this.writer.flush();
  }
  async clear(): Promise<void> {
    this.state = emptyState();
    this.history = [];
    await this.writer.clear();
  }
  private atFor(threadId: string): string {
    return clampAt(this.now(), this.options.latestAt?.(threadId));
  }
  private rememberItems(): void {
    this.history.push([...this.state.items]);
  }
  private commit(state: DraftState): void {
    this.state = state;
    this.writer.persist(state);
  }
}

/**
 * Build the storage key for one repository and manuscript.
 *
 * @param repo - Repository in `owner/name` form.
 * @param manuscript - Manuscript id or directory.
 * @returns A stable key for the draft.
 */
export function reviewDraftStorageKey(repo: string, manuscript: string): string {
  return `review-draft:${repo}:${manuscript}`;
}

/**
 * Create an empty in-memory draft storage.
 *
 * @returns Storage backed by a `Map`.
 */
export function createMemoryDraftStorage(): DraftStorage {
  const entries = new Map<string, string>();
  return {
    async get(key) {
      return entries.get(key) ?? null;
    },
    async set(key, value) {
      entries.set(key, value);
    },
    async delete(key) {
      entries.delete(key);
    },
  };
}

/**
 * Create a review draft store backed by a {@link DraftStorage}.
 *
 * @param storage - Storage adapter the draft persists to.
 * @param key - Storage key, usually from {@link reviewDraftStorageKey}.
 * @param options - Author login, default base SHA and injectable clock.
 * @returns A mutable draft store; call `load()` to restore persisted state.
 */
export function createReviewDraftStore(
  storage: DraftStorage,
  key: string,
  options: ReviewDraftOptions,
): ReviewDraftStore {
  return new DraftStore(storage, key, options);
}
