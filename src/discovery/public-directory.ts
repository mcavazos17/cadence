export type DirectoryFetch = (url: string, init: RequestInit) => Promise<Response>;

export async function readPublicDirectory(fetchDirectory: DirectoryFetch, url: URL, signal: AbortSignal | undefined, limitBytes: number): Promise<unknown> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);
  if (signal?.aborted) cancel();
  const timer = setTimeout(cancel, 10000);
  try {
    const response = await fetchDirectory(url.href, { method: 'GET', signal: controller.signal, redirect: 'error',
      credentials: 'omit', headers: { Accept: 'application/json' } });
    if (!response.ok || response.redirected || (response.url && new URL(response.url).origin !== url.origin)) {
      throw new Error('The directory is unavailable. Try again.');
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('The directory response was empty.');
    const decoder = new TextDecoder();
    let total = 0, json = '';
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > limitBytes) { await reader.cancel(); throw new Error('The directory result was too large.'); }
        json += decoder.decode(part.value, { stream: true });
      }
      json += decoder.decode();
    } finally { reader.releaseLock(); }
    return JSON.parse(json) as unknown;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    controller.abort();
  }
}
