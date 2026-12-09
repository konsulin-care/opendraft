/**
 * Review-link dialog of a published revision round.
 *
 * Lists the version tags of the push target with their short commit sha, lets
 * the author pick which revision to hand off, and copies an absolute compare
 * URL of the default-branch HEAD against that revision. A pending save disables
 * copying until the revision is uploaded, and a commit whose tag could not be
 * created is called out with its untagged sha.
 */

import { useMemo, useState } from 'react';

import type { TagRef } from '../../reader/github-tags';
import { reviewLinkUrl } from '../../suggest/review-link';
import type { DiffStat } from '../../suggest/diff-stat';

/** Props for {@link ReviewLinkDialog}. */
export interface ReviewLinkDialogProps {
  origin: string;
  owner: string;
  repo: string;
  manuscript?: string;
  round: number;
  stat?: DiffStat | null;
  tags: readonly TagRef[];
  tag?: string | null;
  selectedTag?: string;
  sha?: string;
  untaggedSha?: string | null;
  unchanged?: boolean;
  pending?: boolean;
  pendingSaves?: number;
  onClose?: () => void;
}

/** Length of the abbreviated sha shown in the tag rows. */
const SHORT_SHA_LENGTH = 7;

/** Strict version tag pattern; other tag names never reach the dialog. */
const VERSION_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

const BACKDROP = 'fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4';
const PANEL =
  'flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-lg bg-white p-5 shadow-xl';
const TITLE = 'text-base font-medium text-black';
const STAT = 'text-sm text-gray-600';
const LIST = 'flex flex-col gap-1 text-sm text-gray-900';
const ROW = 'flex min-h-11 items-center gap-2 rounded-md px-2 hover:bg-gray-50';
const NOTICE =
  'rounded-md border border-amber-500 bg-amber-100 px-3 py-2 text-sm font-medium text-amber-800';
const ERROR = 'rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800';
const LINK = 'break-all rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700';
const ACTIONS = 'flex items-center justify-end gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

/** Numeric parts of a parsed version tag. */
interface ParsedTag {
  ref: TagRef;
  major: number;
  minor: number;
  patch: number;
}

function versionTagsNewestFirst(tags: readonly TagRef[]): TagRef[] {
  const parsed: ParsedTag[] = [];
  for (const ref of tags) {
    const match = VERSION_TAG.exec(ref.name);
    if (!match) continue;
    parsed.push({
      ref,
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
    });
  }
  parsed.sort(
    (left, right) =>
      right.major - left.major ||
      right.minor - left.minor ||
      right.patch - left.patch,
  );
  return parsed.map((entry) => entry.ref);
}

function statLine(stat: DiffStat): string {
  const files = stat.changed + stat.added + stat.removed;
  const fileLabel = files === 1 ? '1 file changed' : `${files} files changed`;
  return `${fileLabel} · +${stat.addedLines} -${stat.removedLines} lines`;
}

function shortSha(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}

function copySha(selected: TagRef | undefined, sha: string | undefined): string {
  return selected?.sha ?? sha ?? '';
}

function initialSelection(
  props: ReviewLinkDialogProps,
  tags: readonly TagRef[],
): string | undefined {
  if (props.selectedTag !== undefined) return props.selectedTag;
  if (props.tag != null && tags.some((ref) => ref.name === props.tag)) {
    return props.tag;
  }
  return tags[0]?.name;
}

function useReviewLinkState(props: ReviewLinkDialogProps) {
  const tags = useMemo(() => versionTagsNewestFirst(props.tags), [props.tags]);
  const [selectedName, setSelectedName] = useState<string | undefined>(() =>
    initialSelection(props, tags),
  );
  const selected = tags.find((ref) => ref.name === selectedName) ?? tags[0];
  const pending = props.pending === true || (props.pendingSaves ?? 0) > 0;
  const inferredUntagged =
    props.sha !== undefined && props.tag == null && props.unchanged !== true
      ? props.sha
      : null;
  const untaggedSha = props.untaggedSha ?? inferredUntagged;
  const url = reviewLinkUrl({
    origin: props.origin,
    owner: props.owner,
    repo: props.repo,
    sha: copySha(selected, props.sha),
    manuscript: props.manuscript,
  });

  return {
    tags,
    selectedName: selected?.name,
    setSelectedName,
    pending,
    untaggedSha,
    url,
  };
}

function TagList({
  tags,
  selectedName,
  onSelect,
}: {
  /** Version tags sorted newest first. */
  tags: readonly TagRef[];
  /** Name of the currently selected tag. */
  selectedName: string | undefined;
  /** Select a tag by name. */
  onSelect: (name: string) => void;
}) {
  return (
    <fieldset className={LIST}>
      <legend className="mb-1 text-sm font-medium text-gray-900">Revision</legend>
      {tags.map((ref) => (
        <label key={ref.name} className={ROW}>
          <input
            type="radio"
            name="review-link-tag"
            value={ref.name}
            checked={selectedName === ref.name}
            onChange={() => onSelect(ref.name)}
          />
          <span>{`${ref.name} · ${shortSha(ref.sha)}`}</span>
        </label>
      ))}
    </fieldset>
  );
}

function RoundNotices({
  untaggedSha,
  pending,
}: {
  /** Sha of a commit whose tag could not be created. */
  untaggedSha: string | null;
  /** Whether the revision save still needs an upload. */
  pending: boolean;
}) {
  return (
    <>
      {untaggedSha !== null ? (
        <p data-testid="review-link-untagged" className={ERROR}>
          {`Commit ${shortSha(untaggedSha)} could not be tagged; the link points at the untagged commit.`}
        </p>
      ) : null}
      {pending ? (
        <p data-testid="review-link-pending" role="status" className={NOTICE}>
          Upload needed before copying the review link.
        </p>
      ) : null}
    </>
  );
}

function ReviewLinkActions({
  url,
  pending,
  onClose,
}: {
  /** Compare URL copied by the primary action. */
  url: string;
  /** Whether copying is locked while the save is pending. */
  pending: boolean;
  /** Close the dialog, when a dismiss action is desired. */
  onClose?: () => void;
}) {
  return (
    <div className={ACTIONS}>
      {onClose !== undefined ? (
        <button type="button" className={SECONDARY_BUTTON} onClick={onClose}>
          Close
        </button>
      ) : null}
      <button
        type="button"
        className={PRIMARY_BUTTON}
        onClick={() => void navigator.clipboard?.writeText(url)}
        disabled={pending}
      >
        Copy link
      </button>
    </div>
  );
}

function ReviewLinkView({
  round,
  stat,
  tags,
  selectedName,
  setSelectedName,
  pending,
  untaggedSha,
  url,
  onClose,
}: {
  round: number;
  stat: DiffStat | null | undefined;
  tags: readonly TagRef[];
  selectedName: string | undefined;
  setSelectedName: (name: string) => void;
  pending: boolean;
  untaggedSha: string | null;
  url: string;
  onClose?: () => void;
}) {
  return (
    <div className={PANEL}>
      <h2 data-testid="review-link-title" className={TITLE}>
        {`Round ${round} revision`}
      </h2>
      {stat != null ? (
        <p data-testid="review-link-stat" className={STAT}>
          {statLine(stat)}
        </p>
      ) : null}
      <TagList tags={tags} selectedName={selectedName} onSelect={setSelectedName} />
      <RoundNotices untaggedSha={untaggedSha} pending={pending} />
      <p data-testid="review-link-url" className={LINK}>
        {url}
      </p>
      <ReviewLinkActions url={url} pending={pending} onClose={onClose} />
    </div>
  );
}

/**
 * Render the review-link dialog of a published revision.
 *
 * @param props - See {@link ReviewLinkDialogProps}.
 * @returns The dialog element.
 */
export function ReviewLinkDialog(props: ReviewLinkDialogProps) {
  const state = useReviewLinkState(props);

  return (
    <div
      className={BACKDROP}
      role="dialog"
      aria-modal="true"
      aria-label="Copy review link"
    >
      <ReviewLinkView
        round={props.round}
        stat={props.stat}
        tags={state.tags}
        selectedName={state.selectedName}
        setSelectedName={state.setSelectedName}
        pending={state.pending}
        untaggedSha={state.untaggedSha}
        url={state.url}
        onClose={props.onClose}
      />
    </div>
  );
}
