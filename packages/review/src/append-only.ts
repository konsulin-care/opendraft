import type { ReviewItem, ReviewSession } from './session-io';

/**
 * Return a stable label for an item: the thread id or the response target.
 *
 * @param item - Thread or response item.
 * @returns Id or `re` value, or `unknown` when neither is present.
 */
function itemLabel(item: ReviewItem): string {
  const source = item as unknown as Record<string, unknown>;
  const id = source['id'];
  if (typeof id === 'string') {
    return id;
  }
  const re = source['re'];
  return typeof re === 'string' ? re : 'unknown';
}

/**
 * Compare two values structurally, ignoring object key order.
 *
 * @param a - First value.
 * @param b - Second value.
 * @returns `true` when both hold the same data.
 */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((value, index) => deepEqual(value, b[index]));
  }
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  ) {
    return false;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (keys.length !== rightKeys.length) {
    return false;
  }
  return keys.every(
    (key) => key in right && deepEqual(left[key], right[key]),
  );
}

/**
 * Validate that a session file was only appended to since it was sent.
 *
 * A sent session file is immutable except for new items: `schema`, `base`,
 * `summary` and the existing items must stay byte-for-byte equivalent, and
 * previous items must remain a prefix of the new item list.
 *
 * @param previous - Session content that was sent, or `null` for a new file.
 * @param next - Session content that is about to be written.
 * @returns Empty when the change is a pure append, otherwise one message per
 *   problem, naming the affected item by index and id/`re`.
 */
export function checkAppendOnly(
  previous: ReviewSession | null,
  next: ReviewSession,
): string[] {
  if (previous === null) {
    return [];
  }
  const errors: string[] = [];
  if (previous.schema !== next.schema) {
    errors.push(
      `schema changed from "${previous.schema}" to "${next.schema}"`,
    );
  }
  if (previous.base !== next.base) {
    errors.push(`base changed from ${previous.base} to ${next.base}`);
  }
  if ((previous.summary ?? '') !== (next.summary ?? '')) {
    errors.push('summary changed');
  }
  const previousItems = previous.items;
  previousItems.forEach((item, index) => {
    const label = `items[${index}] (${itemLabel(item)})`;
    if (index >= next.items.length) {
      errors.push(`${label}: removed`);
      return;
    }
    if (!deepEqual(item, next.items[index])) {
      errors.push(`${label}: edited`);
    }
  });
  return errors;
}
