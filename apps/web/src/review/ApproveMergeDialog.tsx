/**
 * Approve-and-merge dialog of a review round.
 *
 * The dialog picks the next version tag, merges the round's pull request at the
 * head sha the approver saw, then annotates the merge commit with that tag. A
 * failed tag keeps the merge sha so Retry tag can create the tag without
 * merging the pull request a second time.
 */

import { useState } from 'react';

import type { ReviewVerdict } from '@opendraft/review';

import { createTag, mergePull } from '../github/bff-review';
import { approvalTagMessage } from './approval-message';
import { HEAD_MOVED_MESSAGE, NOT_MERGEABLE_MESSAGE } from './MergeDialog';
import { loadProposalContext } from './proposal-review';
import { nextVersion } from './version-tag';
import type { VersionKind } from './version-tag';

/** Version bumps offered by the dialog, in display order. */
const VERSION_KINDS: readonly VersionKind[] = ['minor', 'major', 'patch'];

/** Props for {@link ApproveMergeDialog}. */
export interface ApproveMergeDialogProps {
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Pull request number of the round. */
  pull: number;
  /** One-based round number that is approved. */
  round: number;
  /** Existing tag names, used to compute the next version. */
  tags: readonly string[];
  /** Latest verdict per reviewer login or transcribed `from` name. */
  verdicts?: Readonly<Record<string, ReviewVerdict>>;
  /** Login of the person who transcribed each `from` name, when transcribed. */
  transcribers?: Readonly<Record<string, string>>;
  /** Fetch implementation; injectable for tests. */
  fetchFn?: typeof fetch;
  /** Called with the created tag name after a successful tag. */
  onTagged?: (tag: string) => void;
  /** Close the dialog after a successful tag or on Cancel. */
  onClose?: () => void;
}

const BACKDROP = 'fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4';
const PANEL = 'flex w-full max-w-md flex-col gap-4 rounded-lg bg-white p-5 shadow-xl';
const TITLE = 'text-base font-medium text-black';
const GROUP = 'flex flex-col gap-2 text-sm text-gray-900';
const ERROR = 'rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800';
const NOTICE =
  'rounded-md border border-amber-500 bg-amber-100 px-3 py-2 text-sm font-medium text-amber-800';
const ACTIONS = 'flex items-center justify-end gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

/**
 * Render the version choice of the dialog.
 *
 * @param kind - Selected version kind.
 * @param onChange - Called with the newly selected kind.
 * @param disabled - Whether the choices are locked while a request runs.
 * @returns The radio group of version kinds.
 */
function VersionChoice({
  kind,
  onChange,
  disabled,
}: {
  kind: VersionKind;
  onChange: (next: VersionKind) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className={GROUP}>
      <legend className="font-medium">Version</legend>
      {VERSION_KINDS.map((option) => (
        <label key={option} className="flex items-center gap-2">
          <input
            type="radio"
            name="approve-merge-version"
            value={option}
            checked={kind === option}
            disabled={disabled}
            data-testid={`approve-merge-version-${option}`}
            onChange={() => onChange(option)}
          />
          <span className="capitalize">{option}</span>
        </label>
      ))}
    </fieldset>
  );
}

function errorMessageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

async function createRoundTag(
  props: ApproveMergeDialogProps,
  sha: string,
  tag: string,
): Promise<void> {
  const message = approvalTagMessage({
    version: tag,
    roundIndex: props.round,
    pull: props.pull,
    verdicts: props.verdicts ?? {},
    transcribers: props.transcribers,
  });
  await createTag(props.owner, props.repo, { tag, sha, message }, props.fetchFn);
}

async function tagMergeSha(
  props: ApproveMergeDialogProps,
  sha: string,
  tag: string,
): Promise<string | null> {
  try {
    await createRoundTag(props, sha, tag);
    props.onTagged?.(tag);
    props.onClose?.();
    return null;
  } catch (cause) {
    return errorMessageOf(cause, 'Tag creation failed');
  }
}

async function mergeAtHead(
  props: ApproveMergeDialogProps,
  kind: VersionKind,
): Promise<{ sha: string; tag: string } | { error: string }> {
  try {
    const context = await loadProposalContext(
      { owner: props.owner, repo: props.repo, fetchFn: props.fetchFn },
      props.pull,
    );
    const result = await mergePull(
      props.owner,
      props.repo,
      props.pull,
      context.headSha,
      props.fetchFn,
    );
    if (result.kind !== 'merged') {
      return { error: result.kind === 'head-moved' ? HEAD_MOVED_MESSAGE : NOT_MERGEABLE_MESSAGE };
    }
    return { sha: result.sha, tag: nextVersion(props.tags, kind) };
  } catch (cause) {
    return { error: errorMessageOf(cause, 'Approve and merge failed') };
  }
}

function useApproveMerge(props: ApproveMergeDialogProps) {
  const [kind, setKind] = useState<VersionKind>('minor');
  const [mergeSha, setMergeSha] = useState<string | null>(null);
  const [tagName, setTagName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);

  const applyTag = async (sha: string, tag: string): Promise<void> => {
    setTagError(null);
    setTagError(await tagMergeSha(props, sha, tag));
    setBusy(false);
  };

  const approve = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setTagError(null);
    const result = await mergeAtHead(props, kind);
    if ('error' in result) {
      setError(result.error);
      setBusy(false);
      return;
    }
    setMergeSha(result.sha);
    setTagName(result.tag);
    await applyTag(result.sha, result.tag);
  };

  const retryTag = (): void => {
    if (mergeSha !== null && tagName !== null) void applyTag(mergeSha, tagName);
  };

  return { kind, setKind, mergeSha, busy, error, tagError, approve, retryTag };
}

interface ApproveMergeStatusProps {
  error: string | null;
  tagError: string | null;
}

function ApproveMergeStatus({ error, tagError }: ApproveMergeStatusProps) {
  return (
    <>
      {error !== null ? (
        <p data-testid="approve-merge-error" role="alert" className={ERROR}>
          {error}
        </p>
      ) : null}
      {tagError !== null ? (
        <p data-testid="approve-merge-tag-error" role="alert" className={NOTICE}>
          {`Merged, but the tag failed: ${tagError}`}
        </p>
      ) : null}
    </>
  );
}

interface ApproveMergeActionsProps {
  mergeSha: string | null;
  busy: boolean;
  onCancel?: () => void;
  onApprove: () => void;
  onRetryTag: () => void;
}

function ApproveMergeActions({
  mergeSha,
  busy,
  onCancel,
  onApprove,
  onRetryTag,
}: ApproveMergeActionsProps) {
  return (
    <div className={ACTIONS}>
      <button
        type="button"
        data-testid="approve-merge-cancel"
        className={SECONDARY_BUTTON}
        onClick={onCancel}
        disabled={busy}
      >
        Cancel
      </button>
      {mergeSha !== null ? (
        <button
          type="button"
          data-testid="approve-merge-retry-tag"
          className={PRIMARY_BUTTON}
          onClick={onRetryTag}
          disabled={busy}
        >
          Retry tag
        </button>
      ) : (
        <button
          type="button"
          data-testid="approve-merge-submit"
          className={PRIMARY_BUTTON}
          onClick={onApprove}
          disabled={busy}
        >
          Approve &amp; merge
        </button>
      )}
    </div>
  );
}

/**
 * Render the approve-and-merge dialog of a review round.
 *
 * @param props - Dialog inputs and callbacks.
 * @returns The dialog element.
 */
export function ApproveMergeDialog(props: ApproveMergeDialogProps) {
  const { kind, setKind, mergeSha, busy, error, tagError, approve, retryTag } =
    useApproveMerge(props);

  return (
    <div
      className={BACKDROP}
      role="dialog"
      aria-modal="true"
      aria-label="Approve and merge round"
    >
      <div className={PANEL}>
        <h2 data-testid="approve-merge-title" className={TITLE}>
          {`Round ${props.round} approved via PR #${props.pull}`}
        </h2>
        <VersionChoice kind={kind} onChange={setKind} disabled={busy} />
        <ApproveMergeStatus error={error} tagError={tagError} />
        <ApproveMergeActions
          mergeSha={mergeSha}
          busy={busy}
          onCancel={props.onClose}
          onApprove={() => void approve()}
          onRetryTag={retryTag}
        />
      </div>
    </div>
  );
}
