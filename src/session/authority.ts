import type { SavedSession, TokenEnvelope } from './client';

/** Android owns refresh rotation for both API calls and Media3 loader threads. */
export interface NativeSessionAuthority {
  read(): Promise<{ initialized: boolean; session: SavedSession | null }>;
  install(origin: string, envelope: TokenEnvelope): Promise<void>;
  importSaved(saved: SavedSession): Promise<void>;
  access(rejectedAccessToken?: string): Promise<TokenEnvelope>;
  /** Persist a tombstone before returning; optional recent access is for best-effort revocation. */
  clear(): Promise<TokenEnvelope | null>;
}
