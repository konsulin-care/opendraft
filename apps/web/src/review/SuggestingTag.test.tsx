// @vitest-environment jsdom
/**
 * Suggesting mode indicator: the bottom-left tag renders only in Suggesting
 * mode, tapping it returns to Editing, and the manuscript surface carries the
 * `od-suggesting` marker that styles the green caret and column edge.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';

import { SuggestingTag } from './SuggestingTag';
import { setEditorMode } from './editor-mode';
import { ManuscriptView } from '../components/ManuscriptView';

vi.mock('../block-editor/BlockEditor', () => ({ BlockEditor: () => null }));
vi.mock('../components/metadata-panel/MetadataPanel', () => ({ MetadataPanel: () => null }));

describe('SuggestingTag', () => {
  beforeEach(() => {
    setEditorMode('editing');
  });

  it('renders in Suggesting mode and switches to Editing when tapped', () => {
    act(() => setEditorMode('suggesting'));
    render(<SuggestingTag />);

    const tag = screen.getByTestId('suggesting-tag');
    expect(tag).toHaveTextContent('Suggesting · Tap to stop');

    fireEvent.click(tag);

    expect(screen.queryByTestId('suggesting-tag')).not.toBeInTheDocument();
  });

  it('renders nothing in Editing mode', () => {
    render(<SuggestingTag />);

    expect(screen.queryByTestId('suggesting-tag')).not.toBeInTheDocument();
  });
});

describe('SuggestingTag in Transcribing mode', () => {
  beforeEach(() => {
    setEditorMode('editing');
  });

  it('renders the tag while transcribing and returns to editing when tapped', () => {
    act(() => setEditorMode('transcribing'));
    render(<SuggestingTag />);

    const tag = screen.getByTestId('suggesting-tag');
    expect(tag).toBeInTheDocument();

    fireEvent.click(tag);

    expect(screen.queryByTestId('suggesting-tag')).not.toBeInTheDocument();
  });
});

describe('ManuscriptView transcribing surface', () => {
  beforeEach(() => {
    setEditorMode('editing');
  });

  it('adds od-suggesting to the surface while transcribing', () => {
    const workspace = new MemoryWorkspace();
    render(<ManuscriptView workspace={workspace} dir="manuscripts/x" projectKey="proj" />);

    const surface = screen.getByTestId('manuscript-view');

    act(() => setEditorMode('transcribing'));

    expect(surface).toHaveClass('od-suggesting');
  });
});

describe('ManuscriptView suggesting surface', () => {
  beforeEach(() => {
    setEditorMode('editing');
  });

  it('adds od-suggesting to the surface and the tag only in Suggesting mode', () => {
    const workspace = new MemoryWorkspace();
    render(<ManuscriptView workspace={workspace} dir="manuscripts/x" projectKey="proj" />);

    const surface = screen.getByTestId('manuscript-view');
    expect(surface).not.toHaveClass('od-suggesting');
    expect(screen.queryByTestId('suggesting-tag')).not.toBeInTheDocument();

    act(() => setEditorMode('suggesting'));

    expect(surface).toHaveClass('od-suggesting');
    expect(screen.getByTestId('suggesting-tag')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('suggesting-tag'));

    expect(surface).not.toHaveClass('od-suggesting');
    expect(screen.queryByTestId('suggesting-tag')).not.toBeInTheDocument();
  });
});
