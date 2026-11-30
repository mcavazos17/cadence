let revision = 0;
const listeners = new Set<() => void>();
export const subscribeVerifiedCovers = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const verifiedCoverRevision = () => revision;
export function changedVerifiedCovers() { ++revision; for (const listener of listeners) listener(); }
