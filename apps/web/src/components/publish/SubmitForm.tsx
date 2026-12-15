import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { listSuggestionBranches } from '../../github/bff-suggest';
import type { PreflightResult } from '../../publish/preflight';
import { PLACEHOLDER, draftBranch, type DraftNameStatus } from '../../suggest/branches';
import { checkDraftName } from '../../suggest/name-draft';
import { PublishChecks } from './PublishChecks';

/** Which form is presented. */
export type PublishDialogVariant = 'send' | 'update';

/** Draft identity needed by the form. */
export interface PublishDialogDraft {
  /** Repository owner receiving the branch. */ owner: string;
  /** Repository name receiving the branch. */ repo: string;
  /** GitHub login of the draft author. */ login: string;
  /** Current local draft branch. */ branch: string;
  /** Whether the draft branch already exists on GitHub. */ pushed: boolean;
}

/** Values submitted by the form. */
export interface PublishDialogInput {
  /** Required change summary for send, empty for update. */ change: string;
  /** Reviewer note or update summary. */ note: string;
  /** Chosen draft name while the draft is unpushed. */ draftName: string;
}

/** Props for {@link SubmitForm}. */
export interface SubmitFormProps {
  /** Send-for-review or send-update form. */ variant: PublishDialogVariant;
  /** Draft identity and push state. */ draft: PublishDialogDraft;
  /** Preflight runner; when absent preflight passes. */ runPreflight?: () => Promise<PreflightResult>;
  /** Draft-name check; defaults to the BFF lookup. */ checkName?: (name: string) => Promise<DraftNameStatus>;
  /** Called with the submitted values. */ onSubmit: (input: PublishDialogInput) => Promise<void> | void;
  /** Called when a preflight finding is opened. */ onOpenFile?: (path: string) => void;
  /** Submit button label override. */ submitLabel?: string;
  /** Forces the submit button disabled. */ disabled?: boolean;
  /** Optional Cancel handler; renders a Cancel button when set. */ onCancel?: () => void;
}

const FIELD_CLASS =
  'mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';
const BUTTON_CLASS =
  'min-h-11 rounded-md px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50';
const PASS = async (): Promise<PreflightResult> => ({ ok: true, errors: [], warnings: [] });

function initialName(branch: string): string {
  const segment = branch.slice(branch.lastIndexOf('/') + 1);
  return segment === PLACEHOLDER ? '' : segment;
}

function usePreflight(run: () => Promise<PreflightResult>) {
  const [running, setRunning] = useState(true);
  const [result, setResult] = useState<PreflightResult | null>(null);
  useEffect(() => {
    let active = true;
    setRunning(true);
    setResult(null);
    run()
      .then((next) => active && setResult(next))
      .catch((thrown: unknown) => {
        if (!active) return;
        const message = thrown instanceof Error ? thrown.message : String(thrown);
        setResult({
          ok: false,
          errors: [{ level: 'error', location: 'preflight', path: 'preflight', message }],
          warnings: [],
        });
      })
      .finally(() => active && setRunning(false));
    return () => {
      active = false;
    };
  }, [run]);
  return { running, result };
}

function useNameCheck(
  draft: PublishDialogDraft,
  name: string,
  injected: ((name: string) => Promise<DraftNameStatus>) | undefined,
) {
  const [status, setStatus] = useState<DraftNameStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const fallback = useCallback(
    (value: string) =>
      checkDraftName(
        { owner: draft.owner, repo: draft.repo, login: draft.login, name: value },
        { listRefs: listSuggestionBranches },
      ),
    [draft.owner, draft.repo, draft.login],
  );
  const check = injected ?? fallback;
  const trimmed = name.trim();
  useEffect(() => {
    if (draft.pushed || trimmed === '') {
      setStatus(null);
      setChecking(false);
      return;
    }
    let active = true;
    setChecking(true);
    setStatus(null);
    check(trimmed)
      .then((next) => active && setStatus(next))
      .catch(() => active && setStatus(null))
      .finally(() => active && setChecking(false));
    return () => {
      active = false;
    };
  }, [draft.pushed, trimmed, check]);
  return { status, checking };
}

function Fields(p: {
  variant: PublishDialogVariant;
  change: string;
  note: string;
  onChange: (value: string) => void;
  onNote: (value: string) => void;
}) {
  if (p.variant === 'update') {
    return (
      <label className="mb-2 block text-sm text-gray-700">
        What's new? (optional)
        <textarea aria-label="What's new? (optional)" rows={3} value={p.note}
          className={FIELD_CLASS} onChange={(event) => p.onNote(event.target.value)} />
      </label>
    );
  }
  return (
    <>
      <label className="mb-2 block text-sm text-gray-700">
        What did you change?
        <textarea aria-label="What did you change?" required rows={3} value={p.change}
          className={FIELD_CLASS} onChange={(event) => p.onChange(event.target.value)} />
      </label>
      <label className="mb-2 block text-sm text-gray-700">
        Anything reviewers should know? (optional)
        <textarea aria-label="Anything reviewers should know? (optional)" rows={2}
          value={p.note} className={FIELD_CLASS} onChange={(event) => p.onNote(event.target.value)} />
      </label>
    </>
  );
}

function NameFields(p: {
  draft: PublishDialogDraft;
  name: string;
  status: DraftNameStatus | null;
  onName: (value: string) => void;
}) {
  if (p.draft.pushed) return null;
  const branch = draftBranch(p.draft.login, p.name.trim() || PLACEHOLDER);
  return (
    <div className="mb-2">
      <label className="block text-sm text-gray-700">
        Draft name
        <input type="text" aria-label="Draft name" value={p.name} className={FIELD_CLASS}
          onChange={(event) => p.onName(event.target.value)} />
      </label>
      <p className="mt-1 text-xs text-gray-600">Saved on GitHub as {branch}</p>
      {p.status?.kind === 'taken' ? (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {`A draft with this name already exists. Try "${p.status.alternative}".`}
        </p>
      ) : null}
      {p.status?.kind === 'blocked' ? (
        <p role="alert" className="mt-1 text-xs text-red-700">This draft name is not available.</p>
      ) : null}
    </div>
  );
}

function isNameBlocked(pushed: boolean, status: DraftNameStatus | null): boolean {
  return !pushed && (status?.kind === 'taken' || status?.kind === 'blocked');
}

function useFormSubmit(canSubmit: boolean, run: () => Promise<void> | void) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await run();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    } finally {
      setSubmitting(false);
    }
  };
  return { submitting, error, submit };
}

function FormActions(p: {
  label: string; canSubmit: boolean; submitting: boolean; error: string | null; onCancel?: () => void;
}) {
  return (
    <div className="mt-3 flex flex-col gap-2">
      {p.error !== null ? <p role="alert" className="text-xs text-red-700">{p.error}</p> : null}
      <div className="flex justify-end gap-2">
        {p.onCancel ? (
          <button type="button" onClick={p.onCancel}
            className={`${BUTTON_CLASS} text-gray-600 hover:bg-gray-100`}>Cancel</button>
        ) : null}
        <button type="submit" disabled={!p.canSubmit}
          className={`${BUTTON_CLASS} bg-black px-4 text-white hover:bg-gray-900`}>
          {p.submitting ? 'Sending…' : p.label}
        </button>
      </div>
    </div>
  );
}

/** Send/update form body: fields, name check, preflight list and submit button. */
export function SubmitForm(props: SubmitFormProps) {
  const { variant, draft, onSubmit, onOpenFile, onCancel } = props;
  const [change, setChange] = useState('');
  const [note, setNote] = useState('');
  const [name, setName] = useState(() => initialName(draft.branch));
  const [nameTouched, setNameTouched] = useState(false);
  const { running, result } = usePreflight(props.runPreflight ?? PASS);
  const { status, checking } = useNameCheck(draft, name, props.checkName);
  const label = props.submitLabel ?? (variant === 'send' ? 'Submit' : 'Send update');
  const ready = !props.disabled && !running && !checking && result?.ok === true;
  const canSubmit = ready && !isNameBlocked(draft.pushed, status) &&
    (variant !== 'send' || change.trim() !== '');
  const { submitting, error, submit } = useFormSubmit(canSubmit, () =>
    onSubmit({ change: change.trim(), note: note.trim(), draftName: name.trim() || draft.branch }));
  const handleChange = (value: string): void => {
    setChange(value);
    if (!nameTouched && !draft.pushed) setName(value);
  };
  return (
    <form onSubmit={submit}>
      <Fields variant={variant} change={change} note={note} onChange={handleChange} onNote={setNote} />
      <NameFields draft={draft} name={name} status={status}
        onName={(value) => { setNameTouched(true); setName(value); }} />
      <PublishChecks running={running} result={result} onOpenFile={onOpenFile ?? (() => undefined)} />
      <FormActions label={label} canSubmit={canSubmit} submitting={submitting}
        error={error} onCancel={onCancel} />
    </form>
  );
}
