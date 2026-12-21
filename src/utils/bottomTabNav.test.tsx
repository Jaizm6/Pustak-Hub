import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  BOTTOM_TAB_ORDER,
  BottomTabId,
  migrateLegacyBottomTabId,
  resolvePageForBottomTab,
  shouldRenderHomeView,
  WorkspacePage,
  WorkspaceViewport,
} from './bottomTabNav';

describe('bottomTabNav: order, legacy tab migration, and zero Home flash', () => {
  const nonHomeTabs: Array<{ tab: BottomTabId; page: Exclude<WorkspacePage, 'library'> }> = [
    { tab: 'vocab', page: 'vocab' },
    { tab: 'curated', page: 'curated' },
    { tab: 'genres', page: 'genres' },
  ];

  it('uses the new bottom bar order: Dashboard, Library, Cards, Curated, Genre', () => {
    expect(BOTTOM_TAB_ORDER).toEqual(['dashboard', 'library', 'vocab', 'curated', 'genres']);
  });

  it('migrates legacy tab IDs safely without resetting user settings', () => {
    expect(migrateLegacyBottomTabId('all')).toEqual({ tab: 'library' });
    expect(migrateLegacyBottomTabId('reading')).toEqual({ tab: 'library', filter: 'reading' });
    expect(migrateLegacyBottomTabId('dashboard')).toEqual({ tab: 'dashboard' });
    expect(migrateLegacyBottomTabId('library')).toEqual({ tab: 'library' });
    expect(migrateLegacyBottomTabId('vocab')).toEqual({ tab: 'vocab' });
    expect(migrateLegacyBottomTabId('curated')).toEqual({ tab: 'curated' });
    expect(migrateLegacyBottomTabId('genres')).toEqual({ tab: 'genres' });
    expect(migrateLegacyBottomTabId('unknown-legacy')).toEqual({ tab: 'library' });
  });

  it('maps each bottom tab (current and legacy) to the expected workspace page', () => {
    expect(resolvePageForBottomTab('dashboard')).toBe('library');
    expect(resolvePageForBottomTab('library')).toBe('library');
    expect(resolvePageForBottomTab('all')).toBe('library');
    expect(resolvePageForBottomTab('reading')).toBe('library');
    expect(resolvePageForBottomTab('vocab')).toBe('vocab');
    expect(resolvePageForBottomTab('curated')).toBe('curated');
    expect(resolvePageForBottomTab('genres')).toBe('genres');
  });

  it('never renders Home view when selecting any non-Home bottom tab', () => {
    for (const { tab, page } of nonHomeTabs) {
      const resolved = resolvePageForBottomTab(tab);
      expect(resolved).toBe(page);
      expect(shouldRenderHomeView(resolved)).toBe(false);

      const renderHome = vi.fn(() => <main data-home-view="true">Home Books</main>);
      const html = renderToStaticMarkup(
        <WorkspaceViewport
          activePage={resolved}
          renderHome={renderHome}
          renderWorkspace={(target) => <div data-workspace-page={target}>{target}</div>}
        />
      );

      expect(renderHome).not.toHaveBeenCalled();
      expect(html).not.toContain('data-home-view');
      expect(html).not.toContain('Home Books');
      expect(html).toContain(`data-workspace-page="${page}"`);
    }
  });

  it('shows the target tab skeleton instead of Home while switching across non-Home tabs', () => {
    const sequence: BottomTabId[] = ['vocab', 'curated', 'genres', 'curated', 'vocab'];
    const homeRenderEvents: BottomTabId[] = [];

    for (const tab of sequence) {
      const page = resolvePageForBottomTab(tab);
      const html = renderToStaticMarkup(
        <WorkspaceViewport
          activePage={page}
          renderHome={() => {
            homeRenderEvents.push(tab);
            return <main data-home-view="true">Home Books</main>;
          }}
          renderWorkspace={(target) => <section data-page={target}>Loaded {target}</section>}
        />
      );

      expect(html).not.toContain('data-home-view');
      expect(html).toContain(`data-page="${page}"`);
    }

    expect(homeRenderEvents).toEqual([]);
  });

  it('renders Home only for library tabs (dashboard / library)', () => {
    for (const tab of ['dashboard', 'library'] as BottomTabId[]) {
      const page = resolvePageForBottomTab(tab);
      const html = renderToStaticMarkup(
        <WorkspaceViewport
          activePage={page}
          renderHome={() => <main data-home-view="true">Home Books</main>}
          renderWorkspace={(target) => <div data-workspace-page={target}>{target}</div>}
        />
      );
      expect(html).toContain('data-home-view="true"');
      expect(html).not.toContain('data-workspace-page');
    }
  });
});
