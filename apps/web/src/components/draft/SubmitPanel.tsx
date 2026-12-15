/**
 * Right-side submit panel (bottom sheet on small screens) listing changed
 * files and hosting the send/update form.
 */

import { SubmitForm } from '../publish/SubmitForm';
import type { SubmitFormProps } from '../publish/SubmitForm';

/** Form props forwarded to {@link SubmitForm}; the panel sets the rest. */
export type SubmitPanelFormProps = Omit<SubmitFormProps, 'variant' | 'submitLabel' | 'disabled' | 'onCancel'>;

/** Props for {@link SubmitPanel}. */
export interface SubmitPanelProps {
  /** Submit for review or send an update. */ mode: 'send' | 'update';
  /** Repo paths changed by the draft. */ changedPaths: string[];
  /** Whether change detection is still running. */ checking: boolean;
  /** Whether the draft has nothing to submit. */ noChanges: boolean;
  /** Opens a changed file. */ onOpenFile: (path: string) => void;
  /** Closes the panel. */ onCancel: () => void;
  /** Props forwarded to the form. */ form: SubmitPanelFormProps;
}

function ChangeSummary(p: Pick<SubmitPanelProps, 'changedPaths' | 'checking' | 'noChanges' | 'onOpenFile'>) {
  if (p.checking) return <p className="text-sm text-muted">Checking for changes…</p>;
  if (p.noChanges) return <p className="text-sm text-muted">No changes to submit</p>;
  return (
    <ul className="flex flex-col gap-1">
      {p.changedPaths.map((path) => (
        <li key={path}>
          <button type="button" onClick={() => p.onOpenFile(path)}
            className="w-full truncate rounded-md px-2 py-1 text-left text-sm text-black hover:bg-hover">
            {path}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Fixed submit panel under the header.
 * @param props - panel props
 * @returns the panel element
 */
export function SubmitPanel(props: SubmitPanelProps) {
  const label = props.mode === 'send' ? 'Submit for review' : 'Send update';
  return (
    <aside aria-label="Submit changes"
      className="fixed right-0 top-12 bottom-0 z-30 w-full overflow-y-auto border-l border-secondary bg-white p-4 shadow-lg sm:w-96">
      <h2 className="mb-2 text-sm font-medium text-black">Changes</h2>
      <div className="mb-4">
        <ChangeSummary changedPaths={props.changedPaths} checking={props.checking}
          noChanges={props.noChanges} onOpenFile={props.onOpenFile} />
      </div>
      <SubmitForm {...props.form} variant={props.mode} submitLabel={label}
        disabled={props.noChanges} onCancel={props.onCancel} />
    </aside>
  );
}
