import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as sharedProfiles from '../metadata/shared-profiles';
import { biographyLead } from '../metadata/provider';
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function nodes(node:any):any[] { return !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(nodes) : [node,...nodes(node.props?.children)]; }
function fixture(name:'ArtistProfile'|'AlbumProfile'|'ArtistHero'|'ArtistFacts', metadata:Record<string,any>, artwork?:()=>Promise<string|undefined>) {
  let pendingCheck: (() => Promise<boolean>) | undefined;
  metadata.sharedAlbumProfile ??= async () => undefined;
  metadata.sharedArtistProfile ??= async () => undefined;
  metadata.musicMetadataGeneration ??= () => 0;
  const slots:any[]=[],effects:(()=>void)[]=[];let cursor=0,scope='scope-A';
  const hooks={useState(initial:any){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],(v:any)=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},useRef(initial:any){const i=cursor++;if(!(i in slots))slots[i]={current:initial};return slots[i];},useEffect(fn:()=>any,deps:any[]){const i=cursor++,previous=slots[i];if(!previous||deps.some((v,index)=>!Object.is(v,previous.deps?.[index]))){slots[i]={deps,cleanup:previous?.cleanup};effects.push(()=>{slots[i].cleanup?.();slots[i].cleanup=fn();});}}};
  const jsx=(type:unknown,props:unknown)=>({type,props});
  const imports:Record<string,any>={'./LoadingSkeleton':{SkeletonBlock:'SkeletonBlock',SkeletonGroup:'SkeletonGroup'},'../metadata/shared-profiles':sharedProfiles,'./MetadataCredits':{MetadataCredits:'MetadataCredits'},react:hooks,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{ActivityIndicator:'Spinner',Image:'Image',Pressable:'Pressable',View:'View',Linking:{openURL:async()=>{}},StyleSheet:{create:(v:any)=>v}},'../artwork/retry':{watchForArtwork:(_:unknown,check:()=>Promise<boolean>)=>{pendingCheck=check;return()=>{pendingCheck=undefined;};}},'../artwork/cache':{cachedAlbumCredit:()=>({label:'Test collection'}),artworkScope:()=>scope,fetchArtwork:artwork||(async()=>undefined)},'../metadata/native':metadata,'../metadata/provider':{biographyLead},'./components':Object.fromEntries(['ActionButton','Artwork','Label','Notice','SectionHeading'].map(x=>[x,x])),'./theme':{useCadenceTheme:()=>({colors:{}})}};
  const module={exports:{} as Record<string,(props:any)=>any>};
  imports['react-native'].useWindowDimensions = () => ({ width: 400, fontScale: 1 });
  const source=ts.transpileModule(readFileSync(new URL('./ArtistProfile.tsx',import.meta.url),'utf8') + '\nexport { ArtistHero, ArtistFacts };',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  runInNewContext(source,{module,exports:module.exports,require:(id:string)=>{assert.ok(id in imports,id);return imports[id];}});
  return {checkAgain:()=>pendingCheck?.(),render:(props:any)=>{cursor=0;const tree=module.exports[name]!(props);effects.splice(0).forEach(f=>f());return tree;},switchScope:()=>{scope='scope-B';},unmount:()=>{for(const slot of slots)slot?.cleanup?.();}};
}
const candidate={id:'11111111-1111-4111-8111-111111111111',name:'Atlas',detail:'Band'}, profile={id:candidate.id,title:'Atlas',source:{label:'MusicBrainz',url:'https://musicbrainz.org/artist/'+candidate.id}};
test('hero shows the exact credit after native decoding and retries only the credited source after failure', async () => {
  const image = { url: 'https://upload.wikimedia.org/artist.jpg', credit: { label: 'Photographer', url: 'https://commons.wikimedia.org/wiki/File:Artist.jpg', license: 'CC BY 2.0' } };
  const props = { name: 'Atlas', artistId: 'library-id', profile: { ...profile, image }, library: { counts: '4 tracks' } };
  const requested: unknown[] = [];
  const hero = fixture('ArtistHero', { profileImage: async (_: string, source: unknown) => { requested.push(source); return 'file:///provider.jpg'; } }, async () => 'file:///protected.cover');
  const render = () => nodes(hero.render(props));
  render(); await tick();
  const protectedImage = render().find(node => node.type === 'Image');
  assert.equal(protectedImage.props.source.uri, 'file:///protected.cover');
  assert.equal(render().some(node => node.props?.credit), false);
  protectedImage.props.onError(); render(); await tick();
  const providerImage = render().find(node => node.type === 'Image');
  assert.equal(providerImage.props.source.uri, 'file:///provider.jpg');
  assert.deepEqual(requested, [image]);
  assert.equal(render().some(node => node.props?.credit), false);
  providerImage.props.onLoad();
  assert.equal(render().find(node => node.props?.credit).props.credit, image.credit);
  providerImage.props.onError(); render(); await tick();
  const failed = render();
  assert.ok(failed.some(node => node.type === 'Artwork'));
  assert.equal(failed.some(node => node.props?.credit), false);
  assert.equal(requested.length, 1);
  hero.unmount();
});
test('ambiguous artist opens no biography until an explicit candidate selection',async()=>{
  let loads=0,saved=0;const f=fixture('ArtistProfile',{artistMatch:async()=>({candidates:[candidate]}),artistProfile:async()=>{loads++;return profile;},rememberArtist:()=>{saved++;}});
  const props={artistId:'local',name:'Atlas'};f.render(props);await tick();const tree=f.render(props);assert.equal(loads,0);
  nodes(tree).find(x=>x.props?.accessibilityLabel?.startsWith('Choose Atlas')).props.onPress();await tick();
  assert.equal(loads,1);assert.equal(saved,1);assert.ok(nodes(f.render(props)).some(x=>x.props?.profile?.id===candidate.id));
});
test('late automatic match cannot populate another account or unmounted artist',async()=>{
  let resolve!:(v:any)=>void,loads=0;const pending=new Promise(r=>{resolve=r;});
  const f=fixture('ArtistProfile',{artistMatch:()=>pending,artistProfile:async()=>{loads++;return profile;}});
  const props={artistId:'local',name:'Atlas'};f.render(props);f.switchScope();resolve({candidates:[candidate],selected:candidate});await tick();assert.equal(loads,0);f.unmount();
});
test('album detail preserves existing protected art and does not download a public replacement',async()=>{
  let images=0;const f=fixture('AlbumProfile',{artistMatch:async()=>({selected:candidate}),releaseProfile:async()=>({...profile,image:{url:'https://example.invalid/unused'}}),rememberReleaseCover:async()=>{images++;return'file:///public';}},async()=>'file:///embedded');
  const props={albumId:'local',title:'Blue',artist:'Atlas'};f.render(props);await tick();const tree=f.render(props);
  assert.equal(nodes(tree).find(x=>x.type==='Artwork').props.uri,'file:///embedded');assert.equal(images,0);
});
test('navigating to another artist never paints the previous biography under its name',async()=>{
  const f=fixture('ArtistProfile',{artistMatch:async()=>({selected:candidate,candidates:[]}),artistProfile:async()=>profile});
  const first={artistId:'one',name:'Atlas'};f.render(first);await tick();assert.ok(nodes(f.render(first)).some(x=>x.props?.profile?.id===candidate.id));
  const second=f.render({artistId:'two',name:'Different artist'});assert.equal(nodes(second).some(x=>x.props?.profile?.id===candidate.id),false);
});

test('a shared artist biography opens without repeating public provider lookups', async () => {
  let publicLookups = 0;
  const view = fixture('ArtistProfile', {
    sharedArtistProfile: async () => profile,
    artistMatch: async () => { publicLookups++; return { candidates: [] }; },
  });
  const props = { artistId: 'library-artist', name: 'Atlas' };
  const initial = nodes(view.render(props));
  assert.ok(initial.some(node => node.type === 'SkeletonGroup' && node.props?.label === 'Loading artist information'));
  assert.equal(initial.some(node => node.props?.children === 'No reliable artist match is available yet.'), false);
  await tick();
  assert.equal(publicLookups, 0);
  assert.ok(nodes(view.render(props)).some(node => node.props?.profile?.id === profile.id && node.props?.artistId === props.artistId));
});

test('an open artist page adopts the newly enriched photo and credit without a new public lookup', async () => {
  const image = { url: 'https://example.org/photo.jpg', credit: { label: 'Test photographer', url: 'https://example.org/credit' } };
  let enriched = false;
  const view = fixture('ArtistProfile', { sharedArtistProfile: async () => enriched ? { ...profile, image } : profile });
  const props = { artistId: 'local', name: 'Atlas' };
  view.render(props); await tick();
  assert.equal(nodes(view.render(props)).find(node => node.props?.profile)?.props.profile.image, undefined);
  enriched = true;
  assert.equal(await view.checkAgain(), true);
  assert.deepEqual(nodes(view.render(props)).find(node => node.props?.profile)?.props.profile.image, image);
  view.unmount();
});

test('opening About on a legacy server enriches only the known identity and keeps the shared biography', async () => {
  const calls: string[] = [];
  const details = [{ label: 'Origin', value: 'Port Alder' }];
  const view = fixture('ArtistProfile', {
    sharedArtistProfile: async () => ({ ...profile, description: 'Existing library biography.' }),
    artistProfile: async (id:string) => { calls.push(id); return { ...profile, artistDetails: details }; },
  });
  const props = { artistId: 'library-artist', name: 'Atlas', library: { tab: 'Tracks' } };
  view.render(props); await tick(); view.render(props); assert.deepEqual(calls, []);
  props.library.tab = 'About';
  view.render(props); await tick();
  const body = nodes(view.render(props)).find(node => node.props?.details);
  assert.deepEqual(calls, [profile.id]); assert.deepEqual(body.props.details, details);
  assert.equal(body.props.profile.description, 'Existing library biography.');
  view.unmount();
});

test('an open album adopts its protected cover with the matching cached credit after an initial miss', async () => {
  let cover: string | undefined;
  const view = fixture('AlbumProfile', { artistMatch: async () => ({ candidates: [] }) }, async () => cover);
  const props = { albumId: 'local', artist: 'Atlas', title: 'Blue' };
  view.render(props); await tick();
  assert.equal(nodes(view.render(props)).find(node => node.type === 'Artwork').props.uri, undefined);
  cover = 'file:///protected';
  assert.equal(await view.checkAgain(), true);
  const tree = nodes(view.render(props));
  assert.equal(tree.find(node => node.type === 'Artwork').props.uri, cover);
  assert.equal(tree.find(node => node.props?.credit)?.props.credit.label, 'Test collection');
  view.unmount();
});
test('artist header keeps Albums selected until Tracks or About is chosen', () => {
  const hero = fixture('ArtistHero', {});
  let tab = 'Tracks';
  function tabs() {
    const library = { counts: '6 albums', tab, selectTab: (value: string) => { tab = value; } };
    return nodes(hero.render({name:'Atlas', library})).filter(node => node.props?.accessibilityRole === 'tab');
  }
  tabs()[1]!.props.onPress();
  assert.equal(tab, 'Albums'); assert.deepEqual(tabs().map(node => node.props.accessibilityState.selected), [false, true, false]);
  tabs()[2]!.props.onPress(); assert.equal(tab, 'About');
  tabs()[0]!.props.onPress(); assert.equal(tab, 'Tracks');
  hero.unmount();
});
test('the album’s stored profile opens without an extra public artist or release lookup', async () => {
  let lookups = 0;
  const stored = { ...profile, title: 'Blue', facts: '2020 · Rock' };
  const view = fixture('AlbumProfile', {
    sharedAlbumProfile: async (id: string) => { assert.equal(id, 'album-id'); return stored; },
    artistMatch: async () => { lookups++; return { candidates: [] }; },
  });
  const props = {albumId:'album-id', artist:'Atlas', title:'Blue'};
  view.render(props);
  await tick();
  assert.equal(nodes(view.render(props)).find(n => n.props?.profile)?.props.profile, stored);
  assert.equal(lookups, 0);
  view.unmount();
});

test('persistent artist heading shows one place, never the genre list or raw provider summary',()=>{
  const view=fixture('ArtistHero', {});
  const props={ name:'Atlas', library:{counts:'12 songs'}, profile:{...profile,facts:'Long provider description',artistDetails:[
    {label:'Genres', value:'Rock · Folk · Ambient'}, {label:'Origin',value:'Port Alder · West Bay'}]} };
  const labels=nodes(view.render(props)).map(n=>n.props?.children).filter(x=>typeof x==='string');
  assert.ok(labels.includes('Port Alder')); assert.ok(labels.includes('12 songs'));
  assert.ok(!labels.some(s=>/Rock|Folk|Ambient|provider|West Bay/.test(s)));
  view.unmount();
});
test('artist details order important facts first, remove duplicate genres and expand lists separately',()=>{
  const view=fixture('ArtistFacts',{});
  const props={details:[{label:'Genres',value:'Dream pop · Jazz · Folk · Blues · Rock · jazz'},
    {label:'Members',value:'A\nB\nC\nD'}, {label:'Origin',value:'Port Alder'}]};
  const render=()=>nodes(view.render(props));
  const text=()=>render().map(n=>n.props?.children).filter(x=>typeof x==='string');
  assert.ok(text().indexOf('Origin')<text().indexOf('Genres'));
  assert.ok(text().includes('Dream pop, Jazz, Folk, Blues'));
  render().find(n=>n.props?.accessibilityLabel==='Show all genres').props.onPress();
  assert.ok(text().includes('Dream pop, Jazz, Folk, Blues, Rock'));
  assert.ok(text().includes('A\nB\nC'));
  render().find(n=>n.props?.accessibilityLabel==='Show fewer genres').props.onPress();
  assert.ok(text().includes('Dream pop, Jazz, Folk, Blues'));
  view.unmount();
});

test('protected artist credits keep member boundaries and suppress repeated list fields', () => {
  const source={label:'MusicBrainz',url:'https://musicbrainz.org/artist/'+profile.id};
  const data=sharedProfiles.readProfile({...profile,source,artistDetails:[
    {label:'Members',value:'<i>One</i>\nTwo'}, {label:'Genres',value:'Rock · Soul'}],
    fields:[{key:'genres',label:'Genres',value:'Rock · Soul',source}]},'artist')!;
  assert.equal(data.artistDetails?.[0]?.value,'One\nTwo');
  assert.equal(sharedProfiles.additionalFields(data,data.artistDetails!.map(field=>field.value)).length,0);
});
