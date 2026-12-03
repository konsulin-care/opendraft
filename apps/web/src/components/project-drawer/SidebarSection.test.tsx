// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SIDEBAR_SECTION_STORAGE_PREFIX, SidebarSection } from './SidebarSection';

describe('SidebarSection', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders expanded by default with its heading button and children visible', () => {
    render(
      <SidebarSection id="manuscripts" title="Manuscripts">
        <p>section body</p>
      </SidebarSection>,
    );

    const heading = screen.getByRole('button', { name: 'Manuscripts' });
    expect(heading.getAttribute('aria-expanded')).toBe('true');
    expect(heading.id).toBe('sidebar-section-manuscripts-heading');
    expect(heading.getAttribute('aria-controls')).toBe('sidebar-section-manuscripts');
    expect(screen.getByText('section body')).toBeTruthy();
    expect(document.getElementById('sidebar-section-manuscripts')).toBeTruthy();
  });

  it('collapses on heading click, hides children and stores collapsed', () => {
    render(
      <SidebarSection id="files" title="Files">
        <p>section body</p>
      </SidebarSection>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Files' }));

    expect(screen.getByRole('button', { name: 'Files' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(screen.queryByText('section body')).toBeNull();
    expect(localStorage.getItem(`${SIDEBAR_SECTION_STORAGE_PREFIX}files`)).toBe('collapsed');
  });

  it('mounts collapsed when localStorage holds collapsed', () => {
    localStorage.setItem(`${SIDEBAR_SECTION_STORAGE_PREFIX}files`, 'collapsed');

    render(
      <SidebarSection id="files" title="Files">
        <p>section body</p>
      </SidebarSection>,
    );

    const heading = screen.getByRole('button', { name: 'Files' });
    expect(heading.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('section body')).toBeNull();
  });
});
