/**
 * Save bar of the review reader: counts the staged work, delivers it with Save
 * and offers "Save & publish" when accepted suggestions are staged. A failed
 * save lists the conflicting suggestion ids or validation messages. A
 * successful save on a pull route announces the staged round and reports a
 * failed announcement without blocking the save.
 */

import { loginUrl } from '../github/bff-client';
import type { ReviewRequest } from '@opendraft/review';
import type { ReaderRoute } from '../reader/route';
import { useRoundSave } from './announce-round';
import type { SaveBarResult } from './announce-round';

export type {
  SaveBarConflict,
  SaveBarInvalid,
  SaveBarPushFailure,
  SaveBarResult,
  SaveBarSuccess,
} from './announce-round';
export { describeSaveFailure } from './announce-round';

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
  /** Review request staged for the round, announced after a pull-route save. */
  request?: ReviewRequest;
  /** Current reader route; only a pull route announces GitHub reviewers. */
  route?: ReaderRoute | null;
  /** Builds the review brief announced with the round. */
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
const NOTICE = 'text-xs text-gray-600';

/** Return-to path of a sign-in started from the save bar. */
function currentPath(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}`;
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
 * disappears when nothing is staged. A successful save on a pull route
 * announces the staged round to its GitHub reviewers.
 *
 * @param props - Viewer login, staged count, access, staged text changes, round request and save actions.
 * @returns The save bar of the review reader, or null for an idle anonymous reader.
 */
export function ReviewSaveBar({
  login,
  unsavedCount,
  canPush,
  textChangesStaged = false,
  saving = false,
  request,
  route,
  handoff,
  onSave,
  onSaveAndPublish,
}: ReviewSaveBarProps) {
  const { errors, notice, busy, run } = useRoundSave({ request, route, handoff });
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
      {notice !== null && (
        <p data-testid="save-bar-announce-notice" role="status" className={NOTICE}>
          {notice}
        </p>
      )}
    </div>
  );
}
