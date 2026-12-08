// @vitest-environment jsdom
/**
 * TranscribeControl tests: staging the transcribed source name, showing the
 * active transcription, and refusing switches or stops while the draft has
 * unsaved changes.
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { TranscribeControl } from './TranscribeControl';

/** Controlled wrapper mirroring the RoundBar wiring of the control. */
function Harness({
  initialFrom,
  unsavedCount = 0,
  onStage,
}: {
  initialFrom?: string;
  unsavedCount?: number;
  onStage?: (from: string | undefined) => void;
}): ReactElement {
  const [from, setFrom] = useState<string | undefined>(initialFrom);
  return (
    <TranscribeControl
      from={from}
      unsavedCount={unsavedCount}
      onStage={(next) => {
        onStage?.(next);
        setFrom(next);
      }}
    />
  );
}

describe('TranscribeControl staging', () => {
  it('stages the name and shows the active transcription', () => {
    const onStage = vi.fn();
    render(<Harness onStage={onStage} />);

    fireEvent.change(screen.getByLabelText('Transcribe from'), {
      target: { value: 'Dr. Sari Wulandari' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    expect(onStage).toHaveBeenCalledWith('Dr. Sari Wulandari');
    expect(
      screen.getByText('Transcribing feedback from Dr. Sari Wulandari'),
    ).toBeInTheDocument();
  });
});

describe('TranscribeControl unsaved guard', () => {
  it('refuses switching the source while the draft has unsaved changes', () => {
    const onStage = vi.fn();
    render(
      <Harness initialFrom="Dr. Sari Wulandari" unsavedCount={2} onStage={onStage} />,
    );

    fireEvent.change(screen.getByLabelText('Transcribe from'), {
      target: { value: 'Dr. Budi Santoso' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));

    expect(onStage).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Save your current review before switching',
    );
  });

  it('refuses clearing the source while the draft has unsaved changes', () => {
    const onStage = vi.fn();
    render(
      <Harness initialFrom="Dr. Sari Wulandari" unsavedCount={1} onStage={onStage} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    expect(onStage).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Save your current review before switching',
    );
  });

  it('clears the source when the draft has no unsaved changes', () => {
    const onStage = vi.fn();
    render(<Harness initialFrom="Dr. Sari Wulandari" onStage={onStage} />);

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    expect(onStage).toHaveBeenCalledWith(undefined);
    expect(screen.queryByText(/Transcribing feedback from/)).not.toBeInTheDocument();
  });
});
