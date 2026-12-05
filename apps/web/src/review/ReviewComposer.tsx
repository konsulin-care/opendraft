/**
 * Composer for a new review thread.
 *
 * The composer turns a captured anchor and a comment into a draft item. An
 * empty `exact` marks an insertion point. Without anchor fields the thread is
 * a manuscript-level comment, with only a file it is block-level. Adding
 * requires a non-blank comment.
 */

import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { CapturedAnchor } from '@opendraft/review';

import type { DraftItemInput } from './draft-store';

/** Anchor the composer attaches to the new thread; all parts optional. */
export interface ComposerAnchor extends Partial<CapturedAnchor> {
  /** Manuscript-relative file path; presence alone means block level. */
  file?: string;
  /** Per-item base commit override. */
  base?: string;
}

/** Props for {@link ReviewComposer}. */
export interface ReviewComposerProps {
  /** Captured anchor; omit entirely for a manuscript-level comment. */
  anchor?: ComposerAnchor;
  /** Called with the draft item input when Add is pressed. */
  onAdd: (input: DraftItemInput) => void;
  /** Called when the composer is dismissed, when provided. */
  onCancel?: () => void;
}

/** Form-level context needed by the presentational subcomponents. */
interface ComposerFormProps {
  anchor?: ComposerAnchor;
  comment: string;
  disabled: boolean;
  onCancel?: () => void;
  onChangeComment: (value: string) => void;
  onSubmit: () => void;
}

const FORM = 'flex flex-col gap-2 rounded-md border border-gray-300 p-3';
const QUOTE =
  'whitespace-pre-wrap break-words rounded-sm border-l border-gray-300 bg-gray-50 px-2 py-1 font-serif text-sm text-gray-700';
const QUOTE_CLAMPED = 'line-clamp-3';
const QUOTE_TOGGLE =
  'mt-1 self-start text-xs font-medium text-gray-600 hover:text-black focus:outline-none';
const LABEL = 'text-xs font-medium uppercase tracking-wide text-gray-500';
const COMMENT_INPUT =
  'min-h-20 w-full resize-y rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-800 focus:border-black focus:outline-none';
const ACTIONS = 'flex justify-end gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

/** Build the draft item input of the current composer content. */
function buildInput(anchor: ComposerAnchor | undefined, comment: string): DraftItemInput {
  const input: DraftItemInput = {};
  if (anchor !== undefined) {
    if (anchor.file !== undefined) input.file = anchor.file;
    if (anchor.start !== undefined && anchor.end !== undefined) {
      input.start = anchor.start;
      input.end = anchor.end;
      input.exact = anchor.exact ?? '';
      if (anchor.prefix !== undefined) input.prefix = anchor.prefix;
      if (anchor.suffix !== undefined) input.suffix = anchor.suffix;
    }
    if (anchor.base !== undefined) input.base = anchor.base;
  }
  if (comment !== '') input.comment = comment;
  return input;
}

/** Quote preview for a text anchor, clamped to three lines with a toggle. */
function ComposerQuote({ anchor }: { anchor?: ComposerAnchor }) {
  const [expanded, setExpanded] = useState(false);
  const exact = anchor?.exact ?? '';
  if (exact === '') return null;
  const long = exact.split('\n').length > 3 || exact.length > 240;
  const clamped = long && !expanded;
  return (
    <div className="flex flex-col">
      <blockquote
        data-testid="composer-quote"
        className={clamped ? `${QUOTE} ${QUOTE_CLAMPED}` : QUOTE}
      >
        {exact}
      </blockquote>
      {long ? (
        <button
          type="button"
          className={QUOTE_TOGGLE}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </div>
  );
}

/** Comment textarea of the composer. */
function ComposerFields({
  comment,
  onChangeComment,
}: Pick<ComposerFormProps, 'comment' | 'onChangeComment'>) {
  return (
    <>
      <label className={LABEL} htmlFor="review-comment">
        Comment
      </label>
      <textarea
        id="review-comment"
        data-testid="composer-comment"
        className={COMMENT_INPUT}
        placeholder="Leave a comment"
        value={comment}
        onChange={(event) => onChangeComment(event.target.value)}
      />
    </>
  );
}

/** Add and optional Cancel buttons of the composer. */
function ComposerActions({
  disabled,
  onCancel,
}: Pick<ComposerFormProps, 'disabled' | 'onCancel'>) {
  return (
    <div className={ACTIONS}>
      {onCancel !== undefined ? (
        <button type="button" className={SECONDARY_BUTTON} onClick={onCancel}>
          Cancel
        </button>
      ) : null}
      <button type="submit" data-testid="composer-add" className={PRIMARY_BUTTON} disabled={disabled}>
        Add
      </button>
    </div>
  );
}

/** The composer form wiring preview, fields and actions together. */
function ComposerForm(props: ComposerFormProps) {
  const { anchor, comment, disabled } = props;
  const handleKey = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      props.onSubmit();
    }
  };
  return (
    <form
      data-testid="review-composer"
      className={FORM}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
      onKeyDown={handleKey}
    >
      <ComposerQuote anchor={anchor} />
      <ComposerFields comment={comment} onChangeComment={props.onChangeComment} />
      <ComposerActions disabled={disabled} onCancel={props.onCancel} />
    </form>
  );
}

/**
 * Render the new-thread composer.
 *
 * @param props - See {@link ReviewComposerProps}.
 * @returns The quote preview, comment input and Add/Cancel actions.
 */
export function ReviewComposer({ anchor, onAdd, onCancel }: ReviewComposerProps) {
  const [comment, setComment] = useState('');
  const empty = comment.trim() === '';
  const submit = (): void => {
    if (empty) return;
    onAdd(buildInput(anchor, comment.trim()));
    setComment('');
  };
  return (
    <ComposerForm
      anchor={anchor}
      comment={comment}
      disabled={empty}
      onCancel={onCancel}
      onChangeComment={setComment}
      onSubmit={submit}
    />
  );
}

export default ReviewComposer;
