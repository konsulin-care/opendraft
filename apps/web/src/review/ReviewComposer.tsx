/**
 * Composer for a new review thread.
 *
 * The composer turns a captured anchor, a comment and an optional replacement
 * into a draft item. Presence of a replacement marks the item a suggestion;
 * an empty `exact` marks an insertion point. Without anchor fields the thread
 * is a manuscript-level comment, with only a file it is block-level. Adding
 * requires at least one of comment or replacement.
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
  replace: string;
  disabled: boolean;
  onCancel?: () => void;
  onChangeComment: (value: string) => void;
  onChangeReplace: (value: string) => void;
  onSubmit: () => void;
}

const FORM = 'flex flex-col gap-2 rounded-md border border-outline p-3';
const QUOTE =
  'whitespace-pre-wrap break-words rounded-sm border-l-2 border-gray-300 bg-gray-50 px-2 py-1 font-serif text-sm text-gray-700';
const LABEL = 'text-xs font-medium uppercase tracking-wide text-gray-500';
const COMMENT_INPUT =
  'min-h-20 w-full resize-y rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-800 focus:border-black focus:outline-none';
const REPLACE_INPUT =
  'min-h-10 w-full resize-y rounded-md border border-gray-300 bg-white px-2 py-1.5 font-serif text-sm text-gray-800 focus:border-black focus:outline-none';
const ACTIONS = 'flex justify-end gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

/** Build the draft item input of the current composer content. */
function buildInput(
  anchor: ComposerAnchor | undefined,
  comment: string,
  replace: string,
): DraftItemInput {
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
  if (replace !== '') input.replace = replace;
  return input;
}

/** Quote preview for a text anchor, rendered only when `exact` is non-empty. */
function ComposerQuote({ anchor }: { anchor?: ComposerAnchor }) {
  const exact = anchor?.exact ?? '';
  if (exact === '') return null;
  return (
    <blockquote data-testid="composer-quote" className={QUOTE}>
      {exact}
    </blockquote>
  );
}

/** Comment and replacement textareas of the composer. */
function ComposerFields({
  comment,
  replace,
  onChangeComment,
  onChangeReplace,
}: Pick<
  ComposerFormProps,
  'comment' | 'replace' | 'onChangeComment' | 'onChangeReplace'
>) {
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

      <label className={LABEL} htmlFor="review-replace">
        Suggest replacement
      </label>
      <textarea
        id="review-replace"
        data-testid="composer-replace"
        className={REPLACE_INPUT}
        placeholder="Optional replacement text"
        value={replace}
        onChange={(event) => onChangeReplace(event.target.value)}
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
  const { anchor, comment, replace, disabled } = props;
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
      <ComposerFields
        comment={comment}
        replace={replace}
        onChangeComment={props.onChangeComment}
        onChangeReplace={props.onChangeReplace}
      />
      <ComposerActions disabled={disabled} onCancel={props.onCancel} />
    </form>
  );
}

/**
 * Render the new-thread composer.
 *
 * @param props - See {@link ReviewComposerProps}.
 * @returns The quote preview, comment and replacement inputs and Add/Cancel.
 */
export function ReviewComposer({ anchor, onAdd, onCancel }: ReviewComposerProps) {
  const [comment, setComment] = useState('');
  const [replace, setReplace] = useState('');
  const empty = comment.trim() === '' && replace.trim() === '';
  const submit = (): void => {
    if (empty) return;
    onAdd(buildInput(anchor, comment.trim(), replace.trim() === '' ? '' : replace));
    setComment('');
    setReplace('');
  };
  return (
    <ComposerForm
      anchor={anchor}
      comment={comment}
      replace={replace}
      disabled={empty}
      onCancel={onCancel}
      onChangeComment={setComment}
      onChangeReplace={setReplace}
      onSubmit={submit}
    />
  );
}

export default ReviewComposer;
