// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SidebarTabs, SIDEBAR_TAB_STORAGE_KEY } from './SidebarTabs';

describe('SidebarTabs', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to the Manuscripts tab selected and shows only the manuscripts panel', () => {
    render(<SidebarTabs manuscripts={<p>manuscripts panel</p>} files={<p>files panel</p>} />);

    const manuscriptsTab = screen.getByRole('tab', { name: 'Manuscripts' });
    expect(manuscriptsTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Files' }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getByText('manuscripts panel')).toBeTruthy();
    expect(screen.queryByText('files panel')).toBeNull();
  });

  it('clicking Files selects it, shows the files panel and stores files under opendraft:sidebar-tab', () => {
    render(<SidebarTabs manuscripts={<p>manuscripts panel</p>} files={<p>files panel</p>} />);

    fireEvent.click(screen.getByRole('tab', { name: 'Files' }));

    expect(screen.getByRole('tab', { name: 'Files' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Manuscripts' }).getAttribute('aria-selected')).toBe(
      'false',
    );
    expect(screen.getByText('files panel')).toBeTruthy();
    expect(screen.queryByText('manuscripts panel')).toBeNull();
    expect(localStorage.getItem('opendraft:sidebar-tab')).toBe('files');
  });

  it('restores the Files tab on mount when localStorage holds files', () => {
    localStorage.setItem(SIDEBAR_TAB_STORAGE_KEY, 'files');
    render(<SidebarTabs manuscripts={<p>manuscripts panel</p>} files={<p>files panel</p>} />);

    expect(screen.getByRole('tab', { name: 'Files' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('files panel')).toBeTruthy();
  });
});
