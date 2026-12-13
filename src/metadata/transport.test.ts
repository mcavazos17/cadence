import test from 'node:test';
import assert from 'node:assert/strict';
import { createMetadataTransport, type PublicFetch } from './transport';

test('superseded music searches abort in-flight work without cancelling shared metadata consumers', async () => {
  const calls: AbortSignal[] = [];
  let begin!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  const fetcher: PublicFetch = async (_url, init) => {
    const signal = init.signal!;
    calls.push(signal);
    if (calls.length === 1) {
      begin();
      await new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(Error('aborted')), { once: true }),
      );
    }
    return new Response('{"loaded":true}');
  };
  const get = createMetadataTransport(
      fetcher,
      () => 0,
      async () => {},
    ),
    controller = new AbortController();
  const url = 'https://musicbrainz.org/ws/2/artist?query=artist';
  const cancelled = get(url, controller.signal);
  const profile = get(url);
  await started;
  controller.abort();
  await assert.rejects(cancelled);
  assert.deepEqual(await profile, { loaded: true });
  assert.equal(calls.length, 2);
});
test('queued cancelled search returns without fetching its metadata', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const get = createMetadataTransport(async () => {
    calls++;
    return new Response('{}');
  });
  await assert.rejects(get('https://musicbrainz.org/ws/2/artist?query=a', controller.signal));
  assert.equal(calls, 0);
});
