import { readPublicDirectory, type DirectoryFetch } from './public-directory';
export type { DirectoryFetch } from './public-directory';
// Public catalog requests use their own transport, separate from the paired Cadence session.
export async function readAppleDirectory(fetchDirectory: DirectoryFetch, url: URL, signal?: AbortSignal, limitBytes = 384 * 1024): Promise<unknown> {
  if (!Number.isSafeInteger(limitBytes) || limitBytes < 1 || limitBytes > 1024 * 1024) throw new Error('Unsupported directory response size.');
  if (url.origin !== 'https://itunes.apple.com' || url.username || url.password || !['/search', '/lookup'].includes(url.pathname)) {
    throw new Error('Unsupported directory address.');
  }
  return readPublicDirectory(fetchDirectory, url, signal, limitBytes);
}
