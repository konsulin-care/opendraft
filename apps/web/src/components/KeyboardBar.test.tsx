import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { EditorView } from '@milkdown/kit/prose/view';
import { KeyboardBar } from './KeyboardBar';
import { EditorToolbars } from './EditorToolbars';
import { getActiveEditorView } from '../caret-mode-switch';
import { triggerComment } from '../review/comment-command';
import { INACTIVE_STATE } from '../editor-commands/types';
import { setEditorMode, useEditorMode } from '../review/editor-mode';
import type { ActiveState, EditorCommands } from '../editor-commands/types';

vi.mock('../caret-mode-switch', () => ({ getActiveEditorView: vi.fn() }));
vi.mock('../review/comment-command', () => ({ triggerComment: vi.fn() }));

/**
 * Build a fake {@link EditorCommands} with a spy per action.
 *
 * @param active - Active state reported at the selection.
 * @param canFormat - Whether formatting actions are available.
 * @returns A command set with vi.fn() spies.
 */
function fakeCommands(active: ActiveState = INACTIVE_STATE, canFormat = true): EditorCommands {
  return {
    canFormat,
    undo: vi.fn(),
    redo: vi.fn(),
    toggleBold: vi.fn(),
    toggleItalic: vi.fn(),
    toggleStrike: vi.fn(),
    toggleInlineCode: vi.fn(),
    toggleLink: vi.fn(),
    insertCitation: vi.fn(),
    inlineMath: vi.fn(),
    setHeading: vi.fn(),
    bulletList: vi.fn(),
    orderedList: vi.fn(),
    taskList: vi.fn(),
    blockquote: vi.fn(),
    codeBlock: vi.fn(),
    table: vi.fn(),
    hr: vi.fn(),
    image: vi.fn(),
    activeState: () => active,
  };
}

/** Accessible names of the keyboard bar buttons whenever the bar is open. */
const BAR_NAMES = ['Mode', 'Undo', 'Redo', 'Comment'];

beforeEach(() => {
  vi.clearAllMocks();
  setEditorMode('editing');
});

describe('KeyboardBar buttons', () => {
  it('renders exactly Mode, Undo, Redo and Comment in that order whenever it is open', () => {
    render(<KeyboardBar commands={fakeCommands()} open bottomOffset={0} />);
    const bar = screen.getByRole('toolbar', { name: 'Keyboard bar' });
    const names = within(bar)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(BAR_NAMES);
  });

  it('renders nothing when the keyboard is closed', () => {
    const { container } = render(
      <KeyboardBar commands={fakeCommands()} open={false} bottomOffset={250} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('is fixed at the bottom with style bottom equal to bottomOffset', () => {
    const { container } = render(
      <KeyboardBar commands={fakeCommands()} open bottomOffset={284} />,
    );
    const bar = container.querySelector('[role="toolbar"]')!;
    expect(bar).toHaveStyle({ position: 'fixed', bottom: '284px' });
  });

  it('prevents the default on pointerdown for its buttons', () => {
    render(<KeyboardBar commands={fakeCommands()} open bottomOffset={0} />);
    for (const name of BAR_NAMES) {
      // fireEvent returns false when preventDefault() was called.
      expect(fireEvent.pointerDown(screen.getByRole('button', { name })), name).toBe(false);
    }
  });
});

describe('KeyboardBar mode button', () => {
  it('toggles editing and suggesting in one tap and is pressed while suggesting', () => {
    render(<KeyboardBar commands={fakeCommands()} open bottomOffset={0} />);
    const mode = screen.getByRole('button', { name: 'Mode' });
    expect(mode).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(mode);
    expect(mode).toHaveAttribute('aria-pressed', 'true');
    expect(mode).toHaveClass('text-green-700');

    fireEvent.click(mode);
    expect(mode).toHaveAttribute('aria-pressed', 'false');
  });
});

/**
 * Render the shared mode as text so reader-mode transitions are observable.
 *
 * @returns The current mode inside a test id.
 */
function ModeProbe() {
  const { mode } = useEditorMode();
  return <span data-testid="mode-probe">{mode}</span>;
}

describe('KeyboardBar reader surface', () => {
  it('renders Mode and Comment only and toggles suggesting and commenting, never editing', () => {
    setEditorMode('suggesting');
    render(
      <>
        <KeyboardBar commands={fakeCommands()} open bottomOffset={0} surface="reader" />
        <ModeProbe />
      </>,
    );
    const bar = screen.getByRole('toolbar', { name: 'Keyboard bar' });
    const names = within(bar)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(['Mode', 'Comment']);

    const mode = screen.getByRole('button', { name: 'Mode' });
    expect(screen.getByTestId('mode-probe')).toHaveTextContent('suggesting');

    fireEvent.click(mode);
    expect(screen.getByTestId('mode-probe')).toHaveTextContent('commenting');

    fireEvent.click(mode);
    expect(screen.getByTestId('mode-probe')).toHaveTextContent('suggesting');
  });
});

describe('KeyboardBar command wiring', () => {
  it('runs Undo and Redo from its buttons', () => {
    const commands = fakeCommands();
    render(<KeyboardBar commands={commands} open bottomOffset={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(commands.undo).toHaveBeenCalledTimes(1);
    expect(commands.redo).toHaveBeenCalledTimes(1);
  });

  it('triggers the comment command for the active block editor', () => {
    const view = {} as EditorView;
    vi.mocked(getActiveEditorView).mockReturnValue(view);

    render(<KeyboardBar commands={fakeCommands()} open bottomOffset={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));

    expect(getActiveEditorView).toHaveBeenCalledTimes(1);
    expect(triggerComment).toHaveBeenCalledWith(view);
  });

  it('does nothing on Comment while no block editor is registered', () => {
    vi.mocked(getActiveEditorView).mockReturnValue(undefined);

    render(<KeyboardBar commands={fakeCommands()} open bottomOffset={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));

    expect(triggerComment).not.toHaveBeenCalled();
  });
});

describe('EditorToolbars while the keyboard is open', () => {
  it('does not render FormattingToolbar while open is true', () => {
    const { container } = render(
      <EditorToolbars commands={fakeCommands()} open bottomOffset={0} />,
    );
    expect(container.querySelector('[aria-label="Formatting"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bold' })).toBeNull();
    expect(container.querySelector('[aria-label="Keyboard bar"]')).not.toBeNull();
  });

  it('renders FormattingToolbar while open is false', () => {
    const { container } = render(
      <EditorToolbars commands={fakeCommands()} open={false} bottomOffset={0} />,
    );
    expect(container.querySelector('[aria-label="Formatting"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Keyboard bar"]')).toBeNull();
  });
});
