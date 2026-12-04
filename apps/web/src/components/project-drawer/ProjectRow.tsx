import { useState } from 'react';
import { ChevronDown, SquarePen, Trash2 } from 'lucide-react';
import { useOverflowMarquee } from '../../hooks/use-overflow-marquee';
import { ManuscriptRenameField } from './ManuscriptRenameField';

/** Props for {@link ProjectRow}. */
export interface ProjectRowProps {
  /** Name of the active project, shown in the trigger. */
  name: string;
  /** Whether the project dropdown is open. */
  open: boolean;
  /** Toggle the project dropdown. */
  onToggle: () => void;
  /** Rename the active project; resolves when the rename completed and rejects on failure. */
  onRename: (name: string) => void | Promise<void>;
  /** Request deletion of the active project; the delete action is hidden when omitted. */
  onDelete?: () => void;
}

/** Styling of a row action button. */
const ACTION_BUTTON =
  'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

/** Styling of the action group, revealed on hover or focus within the row. */
const ACTIONS =
  'flex shrink-0 items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100';

/** Styling of the row wrapper. */
const ROW = 'group flex min-w-0 flex-1 items-center gap-1 rounded-md pr-1 hover:bg-hover';

/** Styling of the dropdown trigger. */
const TRIGGER =
  'flex min-w-0 flex-1 items-center gap-1 px-2 py-1 text-left text-sm font-medium text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

/** Props for {@link ProjectRowActions}. */
interface ProjectRowActionsProps {
  /** Start inline renaming. */
  onStartRename: () => void;
  /** Request deletion of the active project. */
  onDelete?: () => void;
}

/**
 * Trailing row actions, revealed on hover or focus within the row.
 *
 * @param props - See {@link ProjectRowActionsProps}.
 */
function ProjectRowActions({ onStartRename, onDelete }: ProjectRowActionsProps) {
  return (
    <div className={ACTIONS}>
      <button
        type="button"
        aria-label="Rename project"
        onClick={onStartRename}
        className={ACTION_BUTTON}
      >
        <SquarePen className="h-4 w-4" aria-hidden="true" />
      </button>
      {onDelete && (
        <button type="button" aria-label="Delete project" onClick={onDelete} className={ACTION_BUTTON}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Props for {@link ProjectTrigger}. */
interface ProjectTriggerProps {
  /** Project name shown in the trigger. */
  name: string;
  /** Whether the project dropdown is open. */
  open: boolean;
  /** Toggle the project dropdown. */
  onToggle: () => void;
  /** Start inline renaming. */
  onStartRename: () => void;
}

/**
 * Dropdown trigger: a chevron plus the marquee-tracked project name.
 *
 * The name is tracked by the overflow-marquee hook: when it overflows and
 * the trigger is hovered or focused, the `marquee` class scrolls the name
 * right to left in a loop. The hook listens on the name element, so the
 * trigger's hover and focus transitions are relayed onto it.
 *
 * @param props - See {@link ProjectTriggerProps}.
 */
function ProjectTrigger({ name, open, onToggle, onStartRename }: ProjectTriggerProps) {
  const { ref, marquee } = useOverflowMarquee<HTMLSpanElement>();

  /** Relay a trigger hover/focus transition to the tracked name element. */
  const relay =
    (type: 'mouseenter' | 'mouseleave' | 'focus' | 'blur') => () => {
      ref.current?.dispatchEvent(new Event(type));
    };

  return (
    <button
      type="button"
      aria-haspopup="true"
      aria-expanded={open}
      onClick={onToggle}
      onDoubleClick={onStartRename}
      onMouseEnter={relay('mouseenter')}
      onMouseLeave={relay('mouseleave')}
      onFocus={relay('focus')}
      onBlur={relay('blur')}
      className={TRIGGER}
    >
      <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <span ref={ref} className={`min-w-0 truncate${marquee ? ' marquee' : ''}`} title={name}>
        {name}
      </span>
    </button>
  );
}

/**
 * Project selector row, styled like a manuscript row: the trigger toggles the
 * project dropdown, a rename action is revealed on hover or focus, and
 * rename mode swaps the row for an inline field. Double-clicking the name
 * renames too.
 *
 * @param props - See {@link ProjectRowProps}.
 */
export function ProjectRow({ name, open, onToggle, onRename, onDelete }: ProjectRowProps) {
  const [renaming, setRenaming] = useState(false);

  /** Commit the trimmed name through the rename action. */
  const commit = async (next: string): Promise<void> => {
    await onRename(next);
  };

  if (renaming) {
    return (
      <div className="min-w-0 flex-1 px-2 py-1">
        <ManuscriptRenameField
          value={name}
          label="Project name"
          onRename={commit}
          onDone={() => setRenaming(false)}
        />
      </div>
    );
  }

  return (
    <div className={ROW}>
      <ProjectTrigger
        name={name}
        open={open}
        onToggle={onToggle}
        onStartRename={() => setRenaming(true)}
      />
      <ProjectRowActions onStartRename={() => setRenaming(true)} onDelete={onDelete} />
    </div>
  );
}
