import { useCallback } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { preflight } from '../../publish/preflight';
import type { PreflightResult } from '../../publish/preflight';
import type { DraftNameStatus } from '../../suggest/branches';
import { SubmitForm } from './SubmitForm';
import type { PublishDialogDraft, PublishDialogInput, PublishDialogVariant } from './SubmitForm';

export type { PublishDialogDraft, PublishDialogInput, PublishDialogVariant } from './SubmitForm';

/** Props for {@link PublishDialog}. */
export interface PublishDialogProps {
  /** Whether the dialog is shown; defaults to true. */ open?: boolean;
  /** Alias of {@link PublishDialogProps.open}. */ isOpen?: boolean;
  /** Send-for-review or send-update form. */ variant: PublishDialogVariant;
  /** Draft identity and push state. */ draft: PublishDialogDraft;
  /** Workspace validated on open when no injected runner is given. */ workspace?: WorkspaceAdapter;
  /** Injected preflight runner, primarily for tests. */ runPreflight?: () => Promise<PreflightResult>;
  /** Injected draft-name check, primarily for tests. */ checkName?: (name: string) => Promise<DraftNameStatus>;
  /** Called with the submitted values. */ onSubmit?: (input: PublishDialogInput) => Promise<void> | void;
  /** Called after a successful submit or from Cancel. */ onClose?: () => void;
  /** Called when a preflight finding is opened. */ onOpenFile?: (path: string) => void;
}

/** Modal form for sending a draft for review or posting an update. */
export function PublishDialog(props: PublishDialogProps) {
  const { variant, draft, onSubmit, onClose, onOpenFile, workspace } = props;
  const shown = props.isOpen ?? props.open ?? true;
  const fallback = useCallback(async (): Promise<PreflightResult> => {
    if (!workspace) return { ok: true, errors: [], warnings: [] };
    return preflight(workspace);
  }, [workspace]);
  if (!shown) return null;
  const label = variant === 'send' ? 'Submit' : 'Send update';
  const submit = async (input: PublishDialogInput): Promise<void> => {
    await onSubmit?.(input);
    onClose?.();
  };
  return (
    <div role="dialog" aria-label={label}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center">
      <div className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:max-w-lg sm:rounded-2xl">
        <h2 className="mb-3 text-base font-semibold text-gray-900">{label}</h2>
        <SubmitForm variant={variant} draft={draft} runPreflight={props.runPreflight ?? fallback}
          checkName={props.checkName} onSubmit={submit} onOpenFile={onOpenFile}
          onCancel={onClose ?? (() => undefined)} />
      </div>
    </div>
  );
}
