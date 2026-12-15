import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SubmitForm } from './SubmitForm';

const draft = { owner: 'o', repo: 'r', login: 'me', branch: 'suggest/me/untitled', pushed: false };
const ok = async () => ({ ok: true, errors: [], warnings: [] });
const free = async () => ({ kind: 'free' }) as never;

describe('SubmitForm', () => {
  it('SubmitForm in send variant calls onSubmit with the entered draft name, title and note', async () => {
    const onSubmit = vi.fn();
    render(<SubmitForm variant="send" draft={draft} runPreflight={ok} checkName={free} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText('What did you change?'), { target: { value: 'Fix intro' } });
    fireEvent.change(screen.getByLabelText('Anything reviewers should know? (optional)'), { target: { value: 'pls' } });
    fireEvent.change(screen.getByLabelText('Draft name'), { target: { value: 'intro-fix' } });
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Submit' });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ change: 'Fix intro', note: 'pls', draftName: 'intro-fix' }),
    );
  });

  it('SubmitForm blocks submission while preflight reports errors', async () => {
    const onSubmit = vi.fn();
    const bad = async () => ({
      ok: false,
      errors: [{ level: 'error' as const, location: 'x', path: 'x.qmd', message: 'broken' }],
      warnings: [],
    });
    render(<SubmitForm variant="send" draft={draft} runPreflight={bad} checkName={free} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText('What did you change?'), { target: { value: 'Fix' } });
    await screen.findByText(/broken/);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Submit' });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
