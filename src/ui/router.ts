import { useEffect, useState } from 'react';

export type Route =
  | { name: 'library'; view: 'all' }
  | { name: 'library'; view: 'pinned' }
  | { name: 'library'; view: 'recent' }
  | { name: 'library'; view: 'folder'; id: string }
  | { name: 'library'; view: 'tag'; tag: string }
  | { name: 'doc'; id: string }
  | { name: 'settings' }
  | { name: 'stats' };

export type LibraryRoute = Extract<Route, { name: 'library' }>;

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'pinned':
      return { name: 'library', view: 'pinned' };
    case 'recent':
      return { name: 'library', view: 'recent' };
    case 'folder':
      return parts[1] ? { name: 'library', view: 'folder', id: parts[1] } : { name: 'library', view: 'all' };
    case 'tag':
      return parts[1] ? { name: 'library', view: 'tag', tag: parts[1] } : { name: 'library', view: 'all' };
    case 'doc':
      return parts[1] ? { name: 'doc', id: parts[1] } : { name: 'library', view: 'all' };
    case 'settings':
      return { name: 'settings' };
    case 'stats':
      return { name: 'stats' };
    default:
      return { name: 'library', view: 'all' };
  }
}

export function href(r: Route): string {
  switch (r.name) {
    case 'doc':
      return `#/doc/${encodeURIComponent(r.id)}`;
    case 'settings':
      return '#/settings';
    case 'stats':
      return '#/stats';
    case 'library':
      if (r.view === 'folder') return `#/folder/${encodeURIComponent(r.id)}`;
      if (r.view === 'tag') return `#/tag/${encodeURIComponent(r.tag)}`;
      if (r.view === 'all') return '#/';
      return `#/${r.view}`;
  }
}

let lastLibrary: LibraryRoute = { name: 'library', view: 'all' };

export function navigate(r: Route | string, replace = false) {
  const h = typeof r === 'string' ? r : href(r);
  if (replace) history.replaceState(null, '', h);
  else location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Görüntüleyiciden dönülecek son kütüphane görünümü. */
export function backToLibrary() {
  navigate(lastLibrary);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    if (route.name === 'library') lastLibrary = route;
  }, [route]);
  return route;
}
