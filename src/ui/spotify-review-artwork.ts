// Spotify's public oEmbed metadata supplies the original release image even
// when a missing song has no Cadence asset or proposed YouTube video.
const images = new Map<string, { url?: string; expires: number }>();
const active = new Map<string, Promise<string | undefined>>();
const waiting: (() => void)[] = [];
let running = 0;

export function spotifyImageUrl(value: unknown) {
  return typeof value === 'string' &&
    /^https:\/\/i\.scdn\.co\/image\/[a-z0-9]{30,80}$/i.test(value)
    ? value
    : undefined;
}

export function originalReviewCover(id: string): Promise<string | undefined> {
  if (!/^[a-zA-Z0-9]{22}$/.test(id)) return Promise.resolve(undefined);
  const cached = images.get(id);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.url);
  const loading = active.get(id);
  if (loading) return loading;
  const task = (async () => {
    if (running >= 4)
      await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    let url: string | undefined;
    try {
      const target = 'https://open.spotify.com/track/' + id;
      const response = await fetch(
        'https://open.spotify.com/oembed?url=' + encodeURIComponent(target),
        { credentials: 'omit', signal: controller.signal },
      );
      if (response.ok)
        url = spotifyImageUrl((await response.json()).thumbnail_url);
    } catch {
      /* The existing artwork fallback remains available offline. */
    } finally {
      clearTimeout(timeout);
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
    if (images.size >= 256) images.delete(images.keys().next().value!);
    images.set(id, {
      url,
      expires: Date.now() + (url ? 24 * 3600_000 : 60_000),
    });
    return url;
  })();
  active.set(id, task);
  void task.finally(() => active.delete(id));
  return task;
}
