import { requireOptionalNativeModule } from 'expo';
import type { CastBridge } from './driver';
import { castDownloadSources } from './download-sources';
import { session } from '../session/native';
import { readQueueScope } from '../offline/queue-journal';

export const castModule = requireOptionalNativeModule<CastBridge>('CadenceCast');
export function readCastDownloads() {
  return castDownloadSources(() => session.listeningIdentity, readQueueScope, async () => {
    const { downloads } = await import('../offline/native');
    return downloads.snapshot();
  });
}
