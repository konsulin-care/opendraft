/**
 * Save bar of the review reader: counts the staged work, delivers it with Save
 * and offers "Save & publish" when accepted suggestions are staged. A failed
 * save lists the conflicting suggestion ids or validation messages.
 */

import { useState } from 'react';

import { loginUrl } from '../github/bff-client';
import type { ReviewRequest } from '@opendraft/review';
import type { ReaderRoute } from '../reader/route';

/** Successful save; the caller has already delivered the changes. */
export interface SaveBarSuccess {
  /** Discriminant for a delivered save. */
  ok: true;
}

/** Save rejected before committing. */
export interface SaveBarInvalid {
  /** Discriminant for a rejected save. */
  ok: false;
  /** Why the save was rejected. */
  kind: 'invalid' | 'unavailable';
  /** One message per problem. */
  errors: readonly string[];
}

/** Save blocked by overlapping or outdated accepted suggestions. */
export interface SaveBarConflict {
  /** Discriminant for a blocked save. */
  ok: false;
  /** Why the save was blocked. */
  kind: 'conflict';
  /** Ids of accepted suggestions whose ranges overlap. */
  conflicts: readonly string[];
  /** Ids of accepted suggestions that no longer match the text. */
  outdated?: readonly string[];
}

/** Save rejected because the push did not succeed. */
export interface SaveBarPushFailure {
  /** Discriminant for a rejected save. */
  ok: false;
  /** Why the save was rejected. */
  kind: 'push-failed';
  /** Branch whose push failed. */
  branch: string;
  /** Push outcome reported by the remote. */
  outcome: string;
}

/** Outcome of a save, structurally compatible with `UseReviewSaveResult`. */
export type SaveBarResult =
  | SaveBarSuccess
  | SaveBarInvalid
  | SaveBarConflict
  | SaveBarPushFailure;

/** Props for {@link ReviewSaveBar}. */
export interface ReviewSaveBarProps {
  /** GitHub login of the viewer; an empty string renders the anonymous sign-in prompt. */
  login?: string;
  /** Number of staged decisions, replies and new items. */
  unsavedCount: number;
  /** Whether the viewer has push access to the repository. */
  canPush: boolean;
  /** Whether accepted suggestions are staged and must travel through the draft branch. */
  textChangesStaged?: boolean;
  /** True while an outer owner of the save is still working. */
  saving?: boolean;
  /** Unused round request kept for callers that still pass it; never announced. */
  request?: ReviewRequest;
  /** Unused reader route kept for callers that still pass it; never announced. */
  route?: ReaderRoute | null;
  /** Unused brief builder kept for callers that still pass it; never announced. */
  handoff?: (request: ReviewRequest) => string;
  /** Deliver the staged work. */
  onSave: () => Promise<SaveBarResult | void>;
  /** Deliver the staged work and merge the resulting pull request. */
  onSaveAndPublish?: () => Promise<SaveBarResult | void>;
}

const BAR = 'flex flex-col gap-2 border-t border-outline bg-white px-3 py-2';
const ROW = 'flex items-center justify-between gap-3';
const COUNT = 'text-sm font-medium text-gray-700';
const ACTIONS = 'flex items-center gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SIGN_IN_LINK =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50';
const ERRORS = 'flex flex-col gap-1 rounded-md border border-red-300 bg-red-50 px-3 py-2';
const ERROR_ITEM = 'text-xs text-red-800';

/** Return-to path of a sign-in started from the save bar. */
function currentPath(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}`;
}

/** Message of an unexpected rejection thrown by a save action. */
function rejectionMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Review save failed';
}

/**
 * Turn a failed save outcome into the messages the save bar displays.
 *
 * @param result - Failed save outcome.
 * @returns One message per conflict group or validation problem.
 */
export function describeSaveFailure(
  result: Exclude<SaveBarResult, SaveBarSuccess>,
): string[] {
  if (result.kind === 'conflict') {
    const messages: string[] = [];
    if (result.conflicts.length > 0) {
      messages.push(`Conflicting suggestions: ${result.conflicts.join(', ')}`);
    } else {
      messages.push('Some accepted suggestions conflict');
    }
    if (result.outdated !== undefined && result.outdated.length > 0) {
      messages.push(`Suggestions no longer match the text: ${result.outdated.join(', ')}`);
    }
    return messages;
  }
  if (result.kind === 'push-failed') {
    return [`Could not push changes to ${result.branch} (${result.outcome})`];
  }
  return [...result.errors];
}

/** Anonymous prompt linking to sign-in while keeping the staged draft. */
function SignInPrompt({ count }: { count: number }) {
  return (
    <div data-testid="review-save-bar" className={BAR}>
      <div className={ROW}>
        <SaveCount count={count} />
        <a data-testid="save-bar-sign-in" className={SIGN_IN_LINK} href={loginUrl(currentPath())}>
          Sign in to save
        </a>
      </div>
    </div>
  );
}

/** Count label of the staged work. */
function SaveCount({ count }: { count: number }) {
  return (
    <span data-testid="save-bar-count" className={COUNT}>
      {`${count} unsaved`}
    </span>
  );
}

/** Error list of the last failed save. */
function SaveErrors({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul data-testid="save-bar-errors" role="alert" className={ERRORS}>
      {errors.map((error) => (
        <li key={error} className={ERROR_ITEM}>
          {error}
        </li>
      ))}
    </ul>
  );
}

/** Props for {@link SaveActions}. */
interface SaveActionsProps {
  /** Publish action, or null when the viewer may not publish. */
  publish: (() => Promise<SaveBarResult | void>) | null;
  /** Whether both buttons are disabled. */
  disabled: boolean;
  /** Run a save action and record its outcome. */
  run: (action: () => Promise<SaveBarResult | void>) => void;
  /** Deliver the staged work. */
  onSave: () => Promise<SaveBarResult | void>;
}

/** Action row with the Save and Save & publish buttons. */
function SaveActions({ publish, disabled, run, onSave }: SaveActionsProps) {
  return (
    <div className={ACTIONS}>
      {publish !== null && (
        <button
          type="button"
          data-testid="save-bar-publish"
          className={SECONDARY_BUTTON}
          disabled={disabled}
          onClick={() => run(publish)}
        >
          Save &amp; publish
        </button>
      )}
      <button
        type="button"
        data-testid="save-bar-save"
        className={PRIMARY_BUTTON}
        disabled={disabled}
        onClick={() => run(onSave)}
      >
        Save
      </button>
    </div>
  );
}

/**
 * Review save bar with the unsaved counter, Save and Save & publish. For an
 * anonymous reader it becomes a sign-in prompt while work is unsaved and
 * disappears when nothing is staged. A save never announces a round.
 *
 * @param props - Viewer login, staged count, access, staged text changes and save actions.
 * @returns The save bar of the review reader, or null for an idle anonymous reader.
 */
export function ReviewSaveBar({
  login,
  unsavedCount,
  canPush,
  textChangesStaged = false,
  saving = false,
  onSave,
  onSaveAndPublish,
}: ReviewSaveBarProps) {
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);

  const run = (action: () => Promise<SaveBarResult | void>) => {
    setBusy(true);
    setErrors([]);
    void action()
      .then((result) => {
        if (result !== undefined && !result.ok) {
          setErrors(describeSaveFailure(result));
        }
      })
      .catch((error: unknown) => setErrors([rejectionMessage(error)]))
      .finally(() => setBusy(false));
  };

  if (login === '') {
    return unsavedCount === 0 ? null : <SignInPrompt count={unsavedCount} />;
  }
  const disabled = busy || saving || unsavedCount === 0;
  const publish = canPush && textChangesStaged ? (onSaveAndPublish ?? onSave) : null;

  return (
    <div data-testid="review-save-bar" className={BAR}>
      <div className={ROW}>
        <SaveCount count={unsavedCount} />
        <SaveActions publish={publish} disabled={disabled} run={run} onSave={onSave} />
      </div>
      <SaveErrors errors={errors} />
    </div>
  );
}
