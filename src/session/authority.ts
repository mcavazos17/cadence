import type { SavedSession, TokenEnvelope } from './client';
import type { ListeningScope } from '../listening/types';

/** Android owns refresh rotation for both API calls and Media3 loader threads. */
export interface NativeSessionAuthority {
  read(): Promise<{ initialized: boolean; session: SavedSession | null }>;
  /** Read the retained identity without reopening a pending refresh or returning credentials. */
  retainedScope?(): Promise<ListeningScope | undefined>;
  reapprove?(expected: ListeningScope, envelope: TokenEnvelope): Promise<void>;
  install(origin: string, envelope: TokenEnvelope): Promise<void>;
  importSaved(saved: SavedSession): Promise<void>;
  access(rejectedAccessToken?: string): Promise<TokenEnvelope>;
  /** Persist a tombstone before returning; optional recent access is for best-effort revocation. */
  clear(): Promise<TokenEnvelope | null>;
}
