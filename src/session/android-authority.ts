import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { NativeSessionAuthority } from './authority';
import { SessionError } from './client';

interface AudioSessionBridge {
  cadenceSessionVersion?: () => number;
  cadenceSessionRead(): Promise<string>;
  cadenceSessionInstall(origin: string, envelope: string): Promise<string>;
  cadenceSessionImport(saved: string): Promise<string>;
  cadenceSessionAccess(rejected: string | null): Promise<string>;
  cadenceSessionClear(): Promise<string>;
}
const audio = Platform.OS === 'android' ? requireNativeModule<AudioSessionBridge>('ExpoAudio') : undefined;

async function value<T>(request: Promise<string>): Promise<T> {
  let response: { ok?: boolean; value?: T; code?: string };
  try {
    const raw = await request;
    if (raw.length > 32_768) throw 0;
    response = JSON.parse(raw) as typeof response;
  } catch { throw new SessionError('storage'); }
  if (response.ok !== true) throw new SessionError(response.code ?? 'storage');
  return response.value as T;
}

/** Old development clients retain their existing fail-closed expiry behavior until rebuilt. */
export const nativeSessionAuthority: NativeSessionAuthority | undefined = audio?.cadenceSessionVersion?.() === 1 ? {
  read: () => value(audio.cadenceSessionRead()),
  install: (origin, envelope) => value(audio.cadenceSessionInstall(origin, JSON.stringify(envelope))),
  importSaved: saved => value(audio.cadenceSessionImport(JSON.stringify(saved))),
  access: rejected => value(audio.cadenceSessionAccess(rejected ?? null)),
  clear: () => value(audio.cadenceSessionClear()),
} : undefined;
