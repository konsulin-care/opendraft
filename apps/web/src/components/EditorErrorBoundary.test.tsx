// @vitest-environment jsdom
/**
 * Editor error boundary tests: a failing editor region must degrade to a
 * notice with a retry instead of unmounting the whole app to a blank page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EditorErrorBoundary } from './EditorErrorBoundary';

/** Child that throws while `broken` is set. */
function Boom(props: { broken: boolean }) {
  if (props.broken) throw new Error('editor exploded');
  return <p>editor body</p>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** Silence and spy on the console error React logs for a caught error. */
function silenceError(): void {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

describe('EditorErrorBoundary', () => {
  it('renders the alert notice instead of propagating a child error', () => {
    silenceError();
    render(
      <EditorErrorBoundary resetKey="manuscripts/demo">
        <Boom broken />
      </EditorErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText('editor body')).toBeNull();
  });

  it('re-renders the child when Retry is clicked', () => {
    silenceError();
    const tree = (broken: boolean) => (
      <EditorErrorBoundary resetKey="manuscripts/demo">
        <Boom broken={broken} />
      </EditorErrorBoundary>
    );
    const { rerender } = render(tree(true));
    rerender(tree(false));

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(screen.getByText('editor body')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears a caught error when the reset key changes', () => {
    silenceError();
    const { rerender } = render(
      <EditorErrorBoundary resetKey="manuscripts/demo">
        <Boom broken />
      </EditorErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();

    rerender(
      <EditorErrorBoundary resetKey="manuscripts/other">
        <Boom broken={false} />
      </EditorErrorBoundary>,
    );

    expect(screen.getByText('editor body')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
