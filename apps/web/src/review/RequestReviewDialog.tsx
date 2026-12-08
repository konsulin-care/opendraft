/**
 * Dialog asking named collaborators to review the manuscript.
 *
 * Reviewers are typed as a comma- or newline-separated list of `@login` tests
 * or plain display names. The dialog validates the entries and an optional due
 * date that must not be in the past, then hands the parsed request to its host.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

import type { ReviewRequest } from '@opendraft/review';

/** GitHub login pattern accepted by the review schema, including the `@`. */
const LOGIN = /^@[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Maximum length of a plain display-name reviewer entry. */
const MAX_NAME = 100;

/** Props for {@link RequestReviewDialog}. */
export interface RequestReviewDialogProps {
  /** Called with the parsed request when the form is valid. */
  onSubmit: (request: ReviewRequest) => void;
  /** Called after a successful submit or on Cancel. */
  onClose?: () => void;
  /** Current time, used to refuse a past due date; defaults to `new Date()`. */
  now?: () => Date;
  /** Builds the copy-able message shown after a valid submit. */
  handoff?: (request: ReviewRequest) => string;
}

const DIALOG = 'flex flex-col gap-3 rounded-lg border border-gray-300 bg-white p-4';
const TITLE = 'text-base font-semibold text-gray-900';
const LABEL = 'flex flex-col gap-1 text-sm font-medium text-gray-700';
const INPUT = 'rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900';
const ERROR = 'rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800';
const ACTIONS = 'flex items-center justify-end gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

/**
 * Split a reviewer list on commas and newlines, trim entries and drop
 * case-insensitive duplicates while keeping the first spelling.
 *
 * @param text - Raw reviewer input.
 * @returns The distinct reviewer entries in input order.
 */
function parseReviewers(text: string): string[] {
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const raw of text.split(/[\n,]+/)) {
    const entry = raw.trim();
    if (entry === '') continue;
    const key = entry.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  return entries;
}

/**
 * Check whether an `@login` entry matches the schema's GitHub login pattern.
 *
 * @param login - Candidate login including its leading `@`.
 * @returns True when the login is acceptable.
 */
function isLogin(login: string): boolean {
  return LOGIN.test(login);
}

/**
 * Validate one reviewer entry, an `@login` or a plain display name.
 *
 * @param entry - Trimmed reviewer entry.
 * @returns The error text, or `null` when the entry is acceptable.
 */
function entryError(entry: string): string | null {
  if (entry.startsWith('@')) {
    return isLogin(entry) ? null : `Invalid reviewer login: ${entry}`;
  }
  return entry.length <= MAX_NAME ? null : `Reviewer name too long: ${entry}`;
}

/**
 * Check whether a `YYYY-MM-DD` due date is before the current UTC day.
 *
 * @param due - Due date, or the empty string when omitted.
 * @param now - Current time.
 * @returns True when the date has already passed.
 */
function isPastDue(due: string, now: Date): boolean {
  if (due === '') return false;
  return due < now.toISOString().slice(0, 10);
}

/**
 * Validate the form and build the request it carries.
 *
 * @param reviewers - Raw reviewer input.
 * @param due - Due date, or the empty string when omitted.
 * @param message - Optional message.
 * @param now - Current time.
 * @returns The request, or the error text that blocks submitting.
 */
function buildRequest(
  reviewers: string,
  due: string,
  message: string,
  now: Date,
): { request: ReviewRequest } | { error: string } {
  const entries = parseReviewers(reviewers);
  if (entries.length === 0) return { error: 'Add at least one reviewer' };
  for (const entry of entries) {
    const error = entryError(entry);
    if (error !== null) return { error };
  }
  if (isPastDue(due, now)) return { error: 'Due date must not be in the past' };
  return {
    request: {
      reviewers: entries,
      ...(due === '' ? {} : { due }),
      ...(message === '' ? {} : { message }),
    },
  };
}

/** Value and change handler shared by the form fields. */
interface Field {
  value: string;
  onChange: (value: string) => void;
}

/** Props for {@link RequestReviewFields}. */
interface FieldsProps {
  reviewers: Field;
  due: Field;
  message: Field;
  error: string | null;
}

/**
 * Render the input fields and error text of the dialog.
 *
 * @param props - Field state and the current error.
 * @returns The form fields.
 */
function RequestReviewFields(props: FieldsProps): ReactNode {
  const { reviewers, due, message, error } = props;
  return (
    <>
      <label className={LABEL}>
        Reviewers
        <input
          className={INPUT}
          value={reviewers.value}
          onChange={(event) => reviewers.onChange(event.target.value)}
          placeholder="@sari, Dr. Sari Wulandari"
        />
      </label>
      <label className={LABEL}>
        Due date
        <input
          type="date"
          className={INPUT}
          value={due.value}
          onChange={(event) => due.onChange(event.target.value)}
        />
      </label>
      <label className={LABEL}>
        Message
        <textarea
          className={INPUT}
          rows={2}
          value={message.value}
          onChange={(event) => message.onChange(event.target.value)}
        />
      </label>
      {error !== null && (
        <p role="alert" className={ERROR}>
          {error}
        </p>
      )}
    </>
  );
}

/**
 * Render the cancel and submit buttons of the dialog.
 *
 * @param props - Close and submit callbacks.
 * @returns The action row.
 */
function DialogActions(props: { onClose?: () => void; onSubmit: () => void }): ReactNode {
  const { onClose, onSubmit } = props;
  return (
    <div className={ACTIONS}>
      {onClose !== undefined && (
        <button type="button" className={SECONDARY_BUTTON} onClick={onClose}>
          Cancel
        </button>
      )}
      <button type="button" className={PRIMARY_BUTTON} onClick={onSubmit}>
        Send request
      </button>
    </div>
  );
}

interface HandoffPreviewProps {
  message: string;
  onClose?: () => void;
}

/** Copy the handoff message to the clipboard. */
function copyMessage(message: string): void {
  void navigator.clipboard?.writeText(message);
}

/** Render the copy-able handoff message and its actions. */
function HandoffPreview({ message, onClose }: HandoffPreviewProps): ReactNode {
  return (
    <div className="flex flex-col gap-2">
      <pre
        data-testid="handoff-preview"
        className="whitespace-pre-wrap rounded-md border border-gray-300 bg-gray-50 p-3 text-sm text-gray-900"
      >
        {message}
      </pre>
      <div className={ACTIONS}>
        <button type="button" className={SECONDARY_BUTTON} onClick={() => copyMessage(message)}>
          Copy
        </button>
        {onClose !== undefined && (
          <button type="button" className={PRIMARY_BUTTON} onClick={onClose}>
            Done
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Review request dialog of the round bar.
 *
 * @param props - Submit and close callbacks plus the current time.
 * @returns The form asking for reviewers, an optional due date and a message.
 */
export function RequestReviewDialog({
  onSubmit,
  onClose,
  now = () => new Date(),
  handoff,
}: RequestReviewDialogProps): ReactNode {
  const [reviewers, setReviewers] = useState('');
  const [due, setDue] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const submit = (): void => {
    const outcome = buildRequest(reviewers, due, message, now());
    if ('error' in outcome) {
      setError(outcome.error);
      return;
    }
    setError(null);
    onSubmit(outcome.request);
    if (handoff !== undefined) {
      setPreview(handoff(outcome.request));
      return;
    }
    onClose?.();
  };

  return (
    <section data-testid="request-review-dialog" className={DIALOG}>
      <h2 className={TITLE}>Request review</h2>
      {preview === null ? (
        <>
          <RequestReviewFields
            reviewers={{ value: reviewers, onChange: setReviewers }}
            due={{ value: due, onChange: setDue }}
            message={{ value: message, onChange: setMessage }}
            error={error}
          />
          <DialogActions onClose={onClose} onSubmit={submit} />
        </>
      ) : (
        <HandoffPreview message={preview} onClose={onClose} />
      )}
    </section>
  );
}
