import { validateReviewSession } from '@opendraft/schema';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

/** Fixed schema identifier written to every review session file. */
export const REVIEW_SCHEMA_ID = 'opendraft/review@1';

/** Every decision an item can apply to its thread, in schema order. */
export const REVIEW_DECISIONS = [
  'accepted',
  'rejected',
  'resolved',
  'reopened',
  'withdrawn',
  'addressed',
  'retracted',
] as const;

/** Decision an item can apply to its thread. */
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

/** Revision of the targeted item's text by its author. */
export interface ResponseRevision {
  /** Replacement markdown comment. */
  comment?: string;
  /** Replacement suggestion text. */
  replace?: string;
}

/** A review thread: an optional comment and/or a suggested replacement. */
export interface ThreadItem {
  /** Thread id, `<login>-<base36>`, unique per manuscript. */
  id: string;
  /** File path relative to the manuscript directory. */
  file?: string;
  /** Inclusive start offset in Unicode code points. */
  start?: number;
  /** Exclusive end offset; `start === end` is an insertion point. */
  end?: number;
  /** Text at `[start, end)` of the file at the base commit. */
  exact?: string;
  /** Up to 32 code points immediately before `start`. */
  prefix?: string;
  /** Up to 32 code points immediately after `end`. */
  suffix?: string;
  /** Optional markdown comment. */
  comment?: string;
  /** Optional replacement text; presence marks a suggestion. */
  replace?: string;
  /** Optional per-item base commit override. */
  base?: string;
  /** UTC timestamp of this item. */
  at: string;
}

/** Fields shared by every response variant. */
interface ResponseFields {
  /** Thread or reply id this item responds to. */
  re: string;
  /** Optional markdown reply. */
  comment?: string;
  /** Optional revision of the targeted item's text. */
  revise?: ResponseRevision;
  /** Optional decision applied to the thread. */
  decision?: ReviewDecision;
  /** Commit that applied an accepted suggestion. */
  commit?: string;
  /** UTC timestamp of this item. */
  at: string;
}

/**
 * A response to a thread: a reply and/or a decision.
 *
 * The union models the optional reply id: responses without an id have no `id`
 * property, so `'id' in item` narrows identified responses to a string id.
 */
export type ResponseItem = ResponseFields | (ResponseFields & { id: string });

/**
 * A single entry in a review session.
 *
 * Responses declare `base?: never` so `'id' in item`, the thread discriminator
 * used across the codebase, still settles the shared `base` accessor.
 */
export type ReviewItem = ThreadItem | (ResponseItem & { base?: never });

/** Overall verdict an author attaches to a review session. */
export type ReviewVerdict = 'approve' | 'changes-requested' | 'comment';

/** Request for reviews from named collaborators. */
export interface ReviewRequest {
  /** GitHub logins of requested reviewers. */
  reviewers?: string[];
  /** Optional due date in `YYYY-MM-DD` form. */
  due?: string;
  /** Optional message accompanying the request. */
  message?: string;
}

/** A review session file: one person's review of one manuscript. */
export interface ReviewSession {
  /** Fixed review schema identifier. */
  schema: typeof REVIEW_SCHEMA_ID;
  /** Default base commit SHA for items in this session. */
  base: string;
  /** Person whose transcribed feedback this session records, when not the author. */
  from?: string;
  /** Optional markdown summary of the whole session. */
  summary?: string;
  /** Optional overall verdict for this review round. */
  verdict?: ReviewVerdict;
  /** Optional review request with reviewers, due date and message. */
  request?: ReviewRequest;
  /** Ordered review items: threads and responses. */
  items: ReviewItem[];
}

/** A field-level parse or validation problem. */
export interface SessionParseError {
  /** Path to the offending value, e.g. `items.0.at`. */
  path: string;
  /** Human-readable description. */
  message: string;
}

/** Result of parsing a review session file. */
export type ParseSessionResult =
  | { ok: true; session: ReviewSession }
  | { ok: false; errors: SessionParseError[] };

/** Key order for serialized thread items. */
const THREAD_KEYS = [
  'id',
  'file',
  'start',
  'end',
  'exact',
  'prefix',
  'suffix',
  'comment',
  'replace',
  'base',
  'at',
] as const;

/** Key order for serialized response items. */
const RESPONSE_KEYS = ['re', 'id', 'comment', 'revise', 'decision', 'commit', 'at'] as const;

/**
 * Copy the declared keys of a value in a fixed order, dropping `undefined`.
 *
 * @param source - Object to pick from.
 * @param keys - Key order to emit.
 * @returns A new object with only the present keys.
 */
function pickKeys(
  source: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result;
}

/**
 * Normalize one item into its canonical key order for serialization.
 *
 * @param item - Thread or response item.
 * @returns Plain object ready for YAML stringify.
 */
function orderedItem(item: ReviewItem): Record<string, unknown> {
  const source = item as unknown as Record<string, unknown>;
  const isResponse = typeof source['re'] === 'string';
  return pickKeys(source, isResponse ? RESPONSE_KEYS : THREAD_KEYS);
}

/**
 * Turn an unknown thrown value into a readable message.
 *
 * @param error - Value caught from the YAML parser.
 * @returns Message text.
 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Serialize a review session to YAML with stable key order.
 *
 * Line width is disabled so long comments and summaries are never folded.
 *
 * @param session - Session to write.
 * @returns YAML text beginning with the schema identifier.
 */
export function serializeSession(session: ReviewSession): string {
  const document = {
    schema: session.schema,
    base: session.base,
    ...(session.from !== undefined ? { from: session.from } : {}),
    ...(session.summary !== undefined ? { summary: session.summary } : {}),
    ...(session.verdict !== undefined ? { verdict: session.verdict } : {}),
    ...(session.request !== undefined ? { request: session.request } : {}),
    items: session.items.map(orderedItem),
  };
  return stringifyYaml(document, { lineWidth: 0 });
}

/**
 * Parse and validate a review session file without throwing.
 *
 * @param text - Raw YAML file content.
 * @returns The session, or field-level errors for malformed or invalid input.
 */
export function parseSession(text: string): ParseSessionResult {
  let data: unknown;
  try {
    data = parseYaml(text);
  } catch (error) {
    return {
      ok: false,
      errors: [{ path: 'root', message: errorMessage(error) }],
    };
  }
  const result = validateReviewSession(data);
  if (!result.valid) {
    return { ok: false, errors: result.errors };
  }
  return { ok: true, session: data as ReviewSession };
}
