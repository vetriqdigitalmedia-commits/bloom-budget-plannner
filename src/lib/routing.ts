import { useCallback, useEffect, useState } from 'react';
import type { PageId } from '../types';
import { NAV_ITEMS } from './constants';

export interface Route {
  page: PageId;
  section?: string;
}

const PAGE_IDS = new Set<string>(Object.keys(NAV_ITEMS));

/** Parses `#/page?section=...` into a route, defaulting to the dashboard. */
export function parseHash(hash: string): Route {
  const raw = (hash || '').replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const pagePart = pathPart.replace(/\/+$/, '').toLowerCase();
  const page = (PAGE_IDS.has(pagePart) ? pagePart : 'dashboard') as PageId;
  const params = new URLSearchParams(queryPart);
  const section = params.get('section') || undefined;
  return section ? { page, section } : { page };
}

export function buildHash(page: PageId, section?: string): string {
  return section ? `#/${page}?section=${encodeURIComponent(section)}` : `#/${page}`;
}

export function navigate(page: PageId, section?: string): void {
  const target = buildHash(page, section);
  if (window.location.hash === target) {
    // Re-dispatch so components can react to repeated navigation (e.g. "Back to policies").
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    if (!window.location.hash || window.location.hash === '#' || window.location.hash === '#/') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/dashboard`);
      setRoute({ page: 'dashboard' });
    }
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return route;
}

/** Stable callback form for navigation in components. */
export function useNavigate(): (page: PageId, section?: string) => void {
  return useCallback((page: PageId, section?: string) => navigate(page, section), []);
}
