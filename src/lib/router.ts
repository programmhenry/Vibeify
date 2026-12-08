import { useSyncExternalStore } from 'react';

// Kleiner Hash-Router: #/mix/gym?q=… → { path: ['mix','gym'], query }
export interface Route {
  path: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [p, q] = raw.split('?');
  return { path: p ? p.split('/').map(decodeURIComponent) : [], query: new URLSearchParams(q ?? '') };
}

let current = parse();
const subs = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = parse();
  subs.forEach((s) => s());
  window.scrollTo({ top: 0 });
});

export function useRoute(): Route {
  return useSyncExternalStore(
    (s) => {
      subs.add(s);
      return () => subs.delete(s);
    },
    () => current,
  );
}

export function go(path: string) {
  window.location.hash = path.startsWith('#') ? path : `#${path}`;
}

export const href = (path: string) => `#${path}`;
