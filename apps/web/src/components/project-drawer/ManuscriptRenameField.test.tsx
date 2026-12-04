// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import type { Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ManuscriptRenameField } from './ManuscriptRenameField';
import type { ManuscriptRenameFieldProps } from './ManuscriptRenameField';

type RenameSpy = Mock<(name: string) => Promise<void>>;
type DoneSpy = Mock<() => void>;

interface RenderedField {
  onRename: RenameSpy;
  onDone: DoneSpy;
  input: HTMLInputElement;
}

/**
 * Create a promise whose resolution the test controls.
 *
 * @returns The pending promise and its resolve/reject callbacks.
 */
function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Render the field with spy handlers.
 *
 * @param overrides - Replace any prop with a known spy.
 * @returns The onRename and onDone spies plus the rendered input.
 */
function renderField(overrides: Partial<ManuscriptRenameFieldProps> = {}): RenderedField {
  const onRename = overrides.onRename
    ? vi.mocked(overrides.onRename)
    : vi.fn<(name: string) => Promise<void>>(async () => undefined);
  const onDone = overrides.onDone ? vi.mocked(overrides.onDone) : vi.fn<() => void>();
  render(
    <ManuscriptRenameField value="My Paper" onRename={onRename} onDone={onDone} />,
  );
  const input = screen.getByRole('textbox', { name: 'Manuscript name' }) as HTMLInputElement;
  return { onRename, onDone, input };
}

describe('manuscript rename field focus', () => {
  it('mounts focused with the whole text selected', () => {
    const { input } = renderField();
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('My Paper'.length);
  });

  it('uses a custom aria-label when a label is given', () => {
    render(
      <ManuscriptRenameField
        value="My Paper"
        label="Rename manuscript"
        onRename={vi.fn(async () => undefined)}
        onDone={vi.fn()}
      />,
    );
    expect(screen.getByRole('textbox', { name: 'Rename manuscript' })).toBeTruthy();
  });
});

describe('manuscript rename field commit', () => {
  it('renames with the trimmed value on Enter and then calls onDone', async () => {
    const { onRename, onDone, input } = renderField();
    fireEvent.change(input, { target: { value: '  New Title  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith('New Title');
    expect(onRename.mock.invocationCallOrder[0]).toBeLessThan(
      onDone.mock.invocationCallOrder[0],
    );
  });

  it('renames with the trimmed value on blur and then calls onDone', async () => {
    const { onRename, onDone, input } = renderField();
    fireEvent.change(input, { target: { value: 'Blurred Title' } });
    fireEvent.blur(input);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith('Blurred Title');
  });

  it('commits only once when Enter is followed by blur', async () => {
    const { promise, resolve } = deferred();
    const onRename = vi.fn(() => promise);
    const onDone = vi.fn();
    const { input } = renderField({ onRename, onDone });
    fireEvent.change(input, { target: { value: 'Once' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    resolve();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onRename).toHaveBeenCalledTimes(1);
  });
});

describe('manuscript rename field cancel and failure', () => {
  it('calls onDone without renaming when the name is unchanged', () => {
    const { onRename, onDone, input } = renderField();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onRename).not.toHaveBeenCalled();
  });

  it('calls onDone without renaming when the name is blank', () => {
    const { onRename, onDone, input } = renderField();
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onRename).not.toHaveBeenCalled();
  });

  it('cancels on Escape without renaming and stops the event', () => {
    const { onRename, onDone, input } = renderField();
    const documentKeyDown = vi.fn();
    document.addEventListener('keydown', documentKeyDown);
    fireEvent.change(input, { target: { value: 'Discarded' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    document.removeEventListener('keydown', documentKeyDown);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onRename).not.toHaveBeenCalled();
    expect(documentKeyDown).not.toHaveBeenCalled();
  });

  it('shows an alert and keeps the field when the rename is rejected', async () => {
    const onRename = vi.fn(async () => {
      throw new Error('nope');
    });
    const onDone = vi.fn();
    const { input } = renderField({ onRename, onDone });
    fireEvent.change(input, { target: { value: 'Rejected' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not rename.');
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Manuscript name' })).toBeTruthy();
  });
});
