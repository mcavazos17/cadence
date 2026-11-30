import type { QueueItem } from '../contracts/playback';

export function sourceFacts(source: NonNullable<QueueItem['catalogSource']>, value: unknown): string[] {
  const track = value as { id?: string; assets?: { id?: string; available?: boolean; format?: string; bitDepth?: number; sampleRateHz?: number; bitrateKbps?: number }[] } | null;
  if (!track || track.id !== source.trackId || !Array.isArray(track.assets)) return [];
  const assets = track.assets.filter(asset => asset?.available && (!source.assetId || asset.id === source.assetId));
  if (assets.length !== 1) return [];
  const { format, bitDepth, sampleRateHz, bitrateKbps } = assets[0]!;
  return [typeof format === 'string' && /^[a-z0-9]{1,12}$/i.test(format) ? format.toUpperCase() : '',
    Number.isInteger(bitDepth) && bitDepth! > 0 && bitDepth! <= 64 ? bitDepth + '-bit' : '',
    Number.isInteger(sampleRateHz) && sampleRateHz! > 0 && sampleRateHz! <= 1536000 ? (sampleRateHz! / 1000) + ' kHz' : '',
    typeof bitrateKbps === 'number' && Number.isSafeInteger(bitrateKbps) && bitrateKbps > 0 ? '≈' + bitrateKbps + ' kbps' : ''].filter(Boolean);
}
