import { parseSpoken, spokenPath, parsePodcastDetail, type SpokenSelection, type SpokenScope } from '../session/spoken';
import { uuid } from '../session/collection-wire';
import type { CarRow } from './library';

type Read = (path: string) => Promise<unknown>;
export async function spokenRows(read: Read, key: string, cursor: string): Promise<CarRow[] | undefined> {
  const [kind,id] = key.split('/');
  let scope: SpokenScope;
  if (kind === 'books' || kind === 'feeds' || kind === 'shows') scope = {kind};
  else if (kind === 'feed' && uuid(id)) scope = {kind:'episodes',id};
  else if (kind === 'show' && uuid(id)) scope = {kind:'show',id};
  else return;
  const page = parseSpoken(await read(spokenPath(scope, scope.kind === 'show' ? '' : cursor)), scope);
  // An imported show returns all episodes in its detail, so window those locally.
  const start = scope.kind === 'show' && /^\d{1,5}$/.test(cursor) ? Number(cursor) : 0;
  const entries = scope.kind === 'show' ? page.items.slice(start,start+40) : page.items;
  const rows: CarRow[] = entries.filter(x=>x.trackId !== null).map(x => {
    if (kind === 'books') return {id:'book/'+x.id,title:x.title,subtitle:x.author,icon:'books',style:'grid',covers:[{kind:'books',id:x.id}]};
    if (kind === 'shows' || kind === 'feeds') return {id:(kind==='shows'?'show/':'feed/')+x.id,title:x.title,subtitle:x.author,browse:true,
      icon:'podcasts',style:'grid',childrenStyle:'list',covers:[{kind:kind==='shows'?'imported-show':'podcast-feeds',id:x.id}]};
    const covers = kind === 'show' ? (x.trackId ? [{kind:'tracks' as const,id:x.trackId}] : [])
      : [...(x.artworkRef ? [x.artworkRef] : []), {kind:'podcast-feeds' as const,id:id!}];
    return {id:(kind==='show'?'episode/':'rss/')+id+'/'+x.id,title:x.title,subtitle:x.author ?? page.title,
      icon:'podcasts',style:'list',covers};
  });
  const next = scope.kind === 'show' && start+40 < page.items.length ? String(start+40) : page.next;
  if (next) rows.push({id:key+'?'+encodeURIComponent(next),title:'More',browse:true,icon:'next'});
  return rows;
}
export async function carSpokenSelection(read: Read, mediaId: string): Promise<SpokenSelection> {
  const [kind,id,part] = mediaId.split('/');
  if (!uuid(id) || (kind !== 'book' && !uuid(part))) throw new Error('Unknown spoken item.');
  if (kind === 'rss') {
    const entry=parsePodcastDetail(await read('/podcasts/episodes/'+part),part!,id);
    return {entry,entity:{kind:'rss',id:entry.id},resume:true,mediaKind:'podcast',collectionTitle:entry.author || entry.title,startSeconds:0};
  }
  if (kind !== 'book' && kind !== 'episode') throw new Error('Unknown spoken item.');
  const scope: SpokenScope = {kind:kind==='book'?'book':'show',id};
  const page = parseSpoken(await read(spokenPath(scope)),scope);
  const book = kind === 'book';
  const entry = book ? page.items[0] : page.items.find(x=>x.id===part);
  if (!entry) throw new Error('No playable part.');
  return {entry,parts:book?page.items.slice(0,100):undefined,allParts:book?page.items:undefined,
    entity:{kind:book?'books':'episodes',id:book?id:entry.id}, resume:true, completeBook:book,
    mediaKind:book?'audiobook':'podcast', collectionTitle:page.title || entry.title,
    collectionAuthor:page.author,collectionNarrator:page.narrator,startSeconds:0};
}
