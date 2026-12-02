import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { SpokenPager } from '../session/spoken';

export function useSpokenShelf(kind: 'books' | 'shows' | 'feeds', enabled: boolean, request?: (path: string) => Promise<unknown>) {
  const pager = useMemo(() => new SpokenPager(path => request!(path), { kind }), [kind, request]);
  const state = useSyncExternalStore(pager.subscribe, pager.getSnapshot);
  useEffect(() => {
    if (enabled && request) void pager.select({ kind });
    return () => pager.clear();
  }, [pager, kind, enabled, request]);
  return { state, pager };
}
