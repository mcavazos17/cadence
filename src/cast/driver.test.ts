import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaQueueItem } from '../contracts/playback';
import type { NativePlaybackDriver, NativePlaybackStatus } from '../playback/controller';
import { DEFAULT_CONTROLS } from '../playback/controls';
import { routePlayback, type CastBridge, type ReceiverTrack } from './driver';
import { castDownloadSources, type DownloadSources } from './download-sources';
import { emptyDownloads } from '../offline/model';

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const source: MediaQueueItem = { id: 'song', mediaKind: 'music', title: 'Fixture', artist: 'Artist',
  source: { uri: 'https://fixture.invalid/api/mobile/v1/tracks/one/stream', headers: { Authorization: 'Bearer phone-only' } } };
function harness(getDownloads?: () => Promise<DownloadSources>) {
  const calls: unknown[][] = [];
  const messages: string[] = [];
  let status!: (event: NativePlaybackStatus) => void;
  const handlers: Record<string, (event: any) => void> = {};
  const bridge = {
    async initialize() {}, async end() { calls.push(['end']); },
    async load(id: string, items: ReceiverTrack[], index: number, pos: number, playing: boolean) { calls.push(['load', id, items, index, pos, playing]); },
    async command(id: string, command: string, arg: number) { calls.push(['command', id, command, arg]); },
    addListener(event: string, callback: (event: any) => void) { handlers[event] = callback; },
  } as CastBridge;
  const local = { initialize: async () => {}, subscribe(cb: typeof status) { status = cb; return () => {}; },
    setQueue(_items: readonly MediaQueueItem[], index: number, pos: number) { calls.push(['localQueue',index,pos]); },
    stop() { calls.push(['localStop']); }, play() { calls.push(['localPlay']); }, pause() { calls.push(['localPause']); },
    seek: async () => {}, next() {}, previous() {}, skipTo() {}, skip() {}, setRate() {}, setRepeat() {}, setShuffle() {},
    setSkipIntervals() {}, setSleepTimer() {} } satisfies NativePlaybackDriver;
  const issuer = { async createCastQueue(_sources: readonly string[]) {
    return { id:'lease', items:[{url:'https://fixture.invalid/api/mobile/v1/cast/audio/capability',contentType:'audio/flac'}] };
  }, async stopCastQueue(id: string) { calls.push(['revoke',id]); } };
  const driver = routePlayback(local, bridge, issuer, msg => messages.push(msg), getDownloads);
  return { calls,messages,driver,issuer,bridge,handlers,status };
}

test('hands off the selected position, sends only asset URLs, and returns paused to the remote position', async () => {
  const h = harness();
  await h.driver.setQueue([source],0,16);
  h.status({ index:0,positionSeconds:17,durationSeconds:200,playing:true,loaded:true,buffering:false });
  h.handlers.route!({ connected:true });
  await tick();
  assert.deepEqual(h.calls.find(call=>call[0]==='load')?.slice(3),[0,17,false]);
  assert.doesNotMatch(JSON.stringify(h.calls),/phone-only|Authorization|tracks\/one/);
  assert.deepEqual(h.calls.at(-1),['command','lease','play',0]);
  await h.driver.seek(55);
  assert.deepEqual(h.calls.at(-1),['command','lease','seek',55]);
  h.handlers.playback!({ id:'lease',index:0,positionSeconds:58,durationSeconds:200,playing:true,buffering:false,loaded:true });
  h.handlers.route!({ connected:false });
  await tick();
  assert.deepEqual(h.calls.slice(-4),[['revoke','lease'],['localStop'],['localQueue',0,58],['localPause']]);
  h.handlers.route!({connected:false,resumeQueue:'another-grant'});
  assert.deepEqual(h.calls.at(-1),['localPause']);
  h.handlers.route!({connected:false,resumeQueue:'lease'});
  await tick();
  assert.deepEqual(h.calls.at(-1),['localPlay']);
});

test('casts a completed catalog download from the exact server asset with current device identity',async()=>{
  const account={origin:'https://fixture.invalid',principalId:'user',libraryId:'lib',serverId:'server',deviceSessionId:'device'};
  const id='a'.repeat(64), track='11111111-1111-1111-1111-111111111111', asset='22222222-2222-2222-2222-222222222222';
  const row={ id,trackId:track,assetId:asset,title:'Saved',state:'complete' as const,
    downloadedBytes:512,totalBytes:512,resourceKind:'track' as const };
  const read=()=>castDownloadSources(()=>account,async()=>account,async()=>({...emptyDownloads,items:[row]}));
  const h=harness(read);
  let issued:readonly string[]=[];
  const issue=h.issuer.createCastQueue;
  h.issuer.createCastQueue=async urls=>{ issued=urls; return issue(urls); };
  await h.driver.setQueue([{...source,id:track,source:{kind:'offline',uri:'content://com.cadence.mobile.offline/media/'+id,headers:{}}}],0);
  h.handlers.route!({connected:true});
  await tick();
  assert.deepEqual(issued,[account.origin+'/api/mobile/v1/tracks/'+track+'/stream?asset='+asset]);
  assert.doesNotMatch(JSON.stringify(h.calls),/content:\/\/|phone-only/);
  await assert.rejects(castDownloadSources(()=>account,async()=>({...account,deviceSessionId:'other'}),
    async()=>{throw Error('unreachable');}),/account unavailable/);
  const result=await read();
  account.deviceSessionId='switched';
  assert.equal(result.current(),false);
});

test('Cast carries the music queue mode across handoff and honors its first-item boundary', async () => {
  const h = harness();
  h.issuer.createCastQueue = async urls => ({ id: 'lease', items: urls.map((_, i) => ({
    url: 'https://fixture.invalid/api/mobile/v1/cast/audio/' + i, contentType: 'audio/flac' })) });
  const queue = [source, { ...source, id: 'second' }];
  await h.driver.setQueue(queue, 0);
  h.status({ index: 0, positionSeconds: 9, durationSeconds: 90, playing: false, loaded: true, buffering: false,
    controls: { ...DEFAULT_CONTROLS, shuffle: true } });
  h.handlers.route!({ connected: true });
  await tick();
  assert.ok(h.calls.some(call => call[2] === 'repeat' && call[3] === 3));
  const status = { id: 'lease', index: 0, positionSeconds: 9, durationSeconds: 90, playing: false, loaded: true, buffering: false };
  let observed: NativePlaybackStatus | undefined;
  h.driver.subscribe(value => { observed = value; });
  h.handlers.playback!(status);
  assert.equal(observed?.controls?.shuffle, true);
  assert.equal(observed?.controls?.repeat, 'all');
  await h.driver.setRepeat('one');
  assert.deepEqual(h.calls.at(-1), ['command', 'lease', 'repeat', 2]);
  assert.equal(observed?.controls?.shuffle, false);
  await h.driver.seek(0);
  h.driver.previous();
  assert.deepEqual(h.calls.at(-1), ['command', 'lease', 'seek', 0]);
  await h.driver.setRepeat('all');
  h.driver.previous();
  assert.deepEqual(h.calls.at(-1), ['command', 'lease', 'previous', 0]);
  assert.ok(!h.calls.some(call => call[2] === 'play'));
  await h.driver.setQueue(queue, 1);
  assert.deepEqual(h.calls.filter(call => call[2] === 'repeat').at(-1), ['command', 'lease', 'repeat', 1]);
  await h.driver.setRepeat('off');
  h.handlers.playback!({ ...status, index: 1 });
  h.driver.previous();
  assert.deepEqual(h.calls.at(-1), ['command', 'lease', 'previous', 0]);
});

test('logout during grant creation revokes a late result without loading it on the receiver', async () => {
  const h = harness();
  const original=h.issuer.createCastQueue;
  let resume!: () => void;
  h.issuer.createCastQueue=async items=>{ await new Promise<void>(resolve=>{resume=resolve;}); return original(items); };
  await h.driver.setQueue([source],0);
  h.handlers.route!({connected:true});
  await tick();
  h.driver.stop();
  resume();
  await tick();
  assert.ok(h.calls.some(call=>call[0]==='revoke'));
  assert.ok(!h.calls.some(call=>call[0]==='load'));
});

test('cold restore on an already connected speaker loads paused at the saved place and restores rate and repeat', async () => {
  const h = harness();
  h.handlers.route!({ connected: true });
  await h.driver.setQueue([source], 0, 21.625, { rate: 1.5, skipBackwardSeconds: 10, skipForwardSeconds: 45, repeat: 'one', shuffle: false });
  const load = h.calls.find(call => call[0] === 'load')!;
  assert.deepEqual(load.slice(3), [0, 21.625, false]);
  assert.deepEqual(h.calls.filter(call => call[0] === 'command'), [['command', 'lease', 'repeat', 2], ['command', 'lease', 'rate', 1.5]]);
});

test('keeps original transport positions when a mixed queue contains a phone-only file', async () => {
  const h=harness();
  const local={...source,source:{kind:'offline' as const,uri:'content://fixture.offline/media/123',headers:{}}};
  const statuses: number[]=[];
  h.driver.subscribe(event=>statuses.push(event.index));
  await h.driver.setQueue([local,source],1,4);
  h.status({index:1,positionSeconds:5,durationSeconds:8,playing:true,loaded:true,buffering:false});
  h.handlers.route!({connected:true});
  await tick();
  assert.equal(h.calls.find(call=>call[0]==='load')?.[3],0);
  h.handlers.playback!({id:'lease',index:0,positionSeconds:6,durationSeconds:8,playing:true,buffering:false,loaded:true});
  assert.equal(statuses.at(-1),1);
  await h.driver.skipTo(1);
  assert.deepEqual(h.calls.at(-1),['command','lease','index',0]);
});

test('a chapter seek waits for the receiver to confirm the part selection', async () => {
  const h = harness();
  await h.driver.setQueue([source], 0);
  h.handlers.route!({ connected: true });
  await tick();
  let confirm!: () => void;
  const pending = new Promise<void>(resolve => { confirm = resolve; });
  const send = h.bridge.command;
  h.bridge.command = async (id, command, argument) => {
    await send(id, command, argument);
    if (command === 'index') await pending;
  };
  const jump = Promise.resolve(h.driver.skipTo(0)).then(() => h.driver.seek(45));
  await tick();
  assert.deepEqual(h.calls.at(-1), ['command', 'lease', 'index', 0]);
  confirm(); await jump;
  assert.deepEqual(h.calls.at(-1), ['command', 'lease', 'seek', 45]);
  h.bridge.command = async () => { throw Error('Receiver did not select the part'); };
  await assert.rejects(Promise.resolve(h.driver.skipTo(0)), { code: 'invalid_control' });
});

test('a replaced queue never issues its grant after the new queue has loaded', async () => {
  const h=harness();
  let resolve!: () => void;
  const issued: string[]=[];
  h.issuer.createCastQueue=async sources=>{
    const name=sources[0]!.split('/').at(-2)!;
    issued.push(name);
    if(name==='one') await new Promise<void>(done=>{resolve=done;});
    return {id:name,items:[{url:'https://fixture.invalid/api/mobile/v1/cast/audio/'+name,contentType:'audio/flac'}]};
  };
  await h.driver.setQueue([source],0);
  h.handlers.route!({connected:true});
  await tick();
  h.driver.stop();
  const next=h.driver.setQueue([{...source,source:{...source.source,uri:source.source.uri.replace('/one/','/two/')}}],0);
  await tick();
  assert.deepEqual(issued,['one']);
  resolve();
  await next;
  assert.deepEqual(issued,['one','two']);
  assert.deepEqual(h.calls.filter(call=>call[0]==='load').map(call=>call[1]),['two']);
});

test('a failed receiver load revokes its exact-asset queue and resumes the original locally', async () => {
  const h=harness();
  h.bridge.load=async()=>{throw Error('receiver offline');};
  await h.driver.setQueue([source],0,2);
  h.status({index:0,positionSeconds:6,durationSeconds:20,playing:true,loaded:true,buffering:false});
  h.handlers.route!({connected:true});
  await tick();
  assert.deepEqual(h.calls.slice(-5),[['revoke','lease'],['end'],['localStop'],['localQueue',0,6],['localPlay']]);
  assert.equal(h.messages.length,1);
});
