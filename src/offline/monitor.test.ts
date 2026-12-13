import assert from 'node:assert/strict';
import test from 'node:test';
import { DownloadMonitor } from './monitor';
import { emptyDownloads, type DownloadItem, type DownloadSnapshot } from './model';

function snapshot(state?: DownloadItem['state']): DownloadSnapshot {
  return { ...emptyDownloads, available: true, items: state ? [
    { id: 'job', trackId: 'track', assetId: 'asset', title: 'Example', downloadedBytes: 0, totalBytes: 10, state },
  ] : [] };
}

test('a returned mutation publishes immediately and supersedes an older pending poll', async () => {
  let complete!: (value: DownloadSnapshot) => void;
  const reads: DownloadSnapshot[] = [];
  const monitor = new DownloadMonitor(() => new Promise(done => { complete = done; }), row => reads.push(row), error => { throw error; });
  monitor.setVisible(true);
  const updated = snapshot('complete');
  monitor.acceptMutation(updated);
  complete(snapshot('queued'));
  await new Promise<void>(done => setImmediate(done));
  assert.deepEqual(reads, [updated]);
  monitor.setVisible(false);
});

test('visible idle reads discover native work, follow progress and slow down after completion', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let current = snapshot(), calls = 0;
  const published: DownloadSnapshot[] = [];
  const monitor = new DownloadMonitor(async () => { calls++; return current; }, value => published.push(value), error => { throw error; });
  const tick = async (ms: number) => { t.mock.timers.tick(ms); await new Promise<void>(resolve => setImmediate(resolve)); };
  monitor.setVisible(true);
  await tick(0);
  await tick(29_999);
  assert.equal(calls, 1);
  current = snapshot('queued');
  await tick(1);
  assert.equal(published.at(-1), current);
  current = snapshot('downloading');
  await tick(5_000);
  assert.equal(published.at(-1), current);
  current = snapshot('complete');
  await tick(1_000);
  assert.equal(published.at(-1), current);
  await tick(29_999);
  assert.equal(calls, 4);
  monitor.setVisible(false);
  await tick(600_000);
  assert.equal(calls, 4);
  monitor.setVisible(true);
  await tick(0);
  assert.equal(calls, 5);
  monitor.setVisible(false);
});

test('a refocus and an explicit refresh during a native read publish only the newest snapshot', async () => {
  let complete!: (value: DownloadSnapshot) => void;
  let calls = 0;
  const published: DownloadSnapshot[] = [];
  const monitor = new DownloadMonitor(() => { calls++; return new Promise(resolve => { complete = resolve; }); },
    value => published.push(value), error => { throw error; });
  monitor.setVisible(true);
  monitor.setVisible(false);
  monitor.setVisible(true);
  const refresh = monitor.refresh();
  assert.equal(calls, 1);
  complete(snapshot('queued'));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.deepEqual(published, []);
  const latest = snapshot('complete');
  complete(latest);
  await refresh;
  assert.deepEqual(published, [latest]);
  monitor.setVisible(false);
});

test('a transient store error retries while visible and an unavailable native module stops polling', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const errors: unknown[] = [], published: DownloadSnapshot[] = [];
  const monitor = new DownloadMonitor(async () => {
    if (++calls === 1) throw new Error('disk');
    return emptyDownloads;
  }, value => published.push(value), error => errors.push(error));
  monitor.setVisible(true);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(errors.length, 1);
  t.mock.timers.tick(5_000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(published, [emptyDownloads]);
  t.mock.timers.tick(600_000);
  assert.equal(calls, 2);
  monitor.setVisible(false);
});
