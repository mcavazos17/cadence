import type { SearchHelp } from '../discovery/search-help';
import { CatalogSelection, PlaylistTracks } from './MusicSourceResults';
import { ArtistCatalog } from './ArtistCatalog';
import { UnifiedMusicResults } from './UnifiedMusicResults';
import type { Hit } from '../discovery/unified-music';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { FlatList } from './DockScroll';
import { fetch } from 'expo/fetch';
import { createMusicBrowse, validMusicTerm, type CatalogFilter, type PublicMusicItem, type MusicBrowse } from '../discovery/public-music';
import type { ProviderReview } from '../music-requests/catalog-review';
import type { CatalogEntry } from '../session/catalog';
import type { DirectoryFetch } from '../discovery/apple-directory';
import { ActionButton, Artwork, durationLabel, IconButton, Label, Notice, Title } from './components';
import { Icon } from './Icons';
import { MotionPressable, MotionScene } from './Motion';
import { CandidatePreview } from './CandidatePreview';
import { SelectedReleases } from './SelectedReleases';
import type { MusicRequestActions } from '../music-requests/types';
import { ArtistProfile } from './ArtistProfile';
import { ArtistAlbumTile } from './ArtistAlbumTile';
import { artistAlbumLayout, albumGridGap } from './layout';
import { DirectoryCover } from './DirectoryCover';
import { useCadenceTheme } from './theme';

const browseCatalog = createMusicBrowse(fetch as unknown as DirectoryFetch);
const captions = { all: 'All', artist: 'Artists', album: 'Albums', song: 'Songs' };
type LocalCovers = Map<string, {id: string; kind:'tracks'|'albums'}>;
const artworkKey = (artist:string,album:string) => JSON.stringify([artist.trim().toLocaleLowerCase(), album.trim().toLocaleLowerCase()]);
interface Props { help?: SearchHelp; query: string; attempt?: number; libraryItems?: CatalogEntry[]; actions: MusicRequestActions; onRequests(): void;
  renderProvider(review: ProviderReview, browseArtists: () => void): React.ReactElement }
export function MusicCatalogSearch(props: Props) {
  const [filter, setFilter] = useState<CatalogFilter>('all');
  return <CatalogWorkspace key={JSON.stringify([props.query,props.attempt,props.actions.scopeKey])} {...props} filter={filter} change={setFilter}/>;
}
function CatalogWorkspace(props:Props & {filter:CatalogFilter;change(filter:CatalogFilter):void}) {
  const [chosen,setChosen]=useState<Hit|'server'>();
  const close=React.useCallback(()=>setChosen(undefined),[]);
  useEffect(()=>{
    if (!chosen || chosen==='server' || chosen.source==='Apple Music' || 'artist' in chosen) return;
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{close();return true;});
    return ()=>sub.remove();
  },[chosen,close]);
  function open(hit:Hit) {
    if (hit.source==='YouTube' && hit.item.kind==='video') props.actions.onYouTubeVideo?.(hit.item.id);
    else setChosen(hit);
  }
  return <View style={styles.flex}>
    <View style={[styles.flex,!!chosen && {display:'none'}]} importantForAccessibility={chosen?'no-hide-descendants':'auto'} accessibilityElementsHidden={!!chosen}>
      <UnifiedMusicResults help={props.help} active={!chosen} query={props.query} filter={props.filter} change={props.change} actions={props.actions} open={open} server={()=>setChosen('server')}/>
    </View>
    {chosen && (chosen==='server' || chosen.source==='Apple Music') && <AppleCatalog {...props} initial={chosen==='server' ? undefined : chosen.item}
      onClose={close} onArtists={()=>{props.change('artist');close();}}/>}
    {chosen && chosen!=='server' && chosen.source==='MusicBrainz' && ('artist' in chosen
      ? <ArtistCatalog route={{name:chosen.artist.name,exact:chosen.artist}} actions={props.actions} onClose={close} onRequests={props.onRequests}
          renderRelease={release=><CatalogSelection row={{id:release.groupId,kind:'album',artist:release.artist,title:release.album,year:release.year}} actions={props.actions} onBack={close} onRequests={props.onRequests}/>} />
      : <CatalogSelection row={chosen.item} actions={props.actions} onBack={close} onRequests={props.onRequests}/>)}
    {chosen && chosen!=='server' && chosen.source==='YouTube' && <PlaylistTracks playlist={chosen.item} actions={props.actions} close={close}/>}
  </View>;
}
function AppleCatalog({ query, renderProvider, actions, onRequests, libraryItems, initial, onClose, onArtists }: Props & {initial?:PublicMusicItem;onClose():void;onArtists():void}) {
  const covers = useMemo(() => {
    const result: LocalCovers = new Map();
    for (const item of libraryItems ?? []) {
      if (item.kind === 'album' && item.artist) result.set(artworkKey(item.artist,item.title),{id:item.id,kind:'albums'});
      else if (item.kind === 'track' && item.artist && item.album) result.set(artworkKey(item.artist,item.album),{id:item.id,kind:'tracks'});
    }
    return result;
  }, [libraryItems]);
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [artist, setArtist] = useState<PublicMusicItem>(), [album, setAlbum] = useState<PublicMusicItem>();
  const [artistFilter, setArtistFilter] = useState<CatalogFilter>('album');
  const [selection, setSelection] = useState<PublicMusicItem[]>();
  const [reviewSelection, setReviewSelection] = useState(false);
  const [songTitle, setSongTitle] = useState<string>();
  const [review, setReview] = useState<ProviderReview>(), [biography, setBiography] = useState(false);
  const { colors } = useCadenceTheme();
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const wide = width >= 570 && fontScale < 1.45;
  function stepBack() {
    if (reviewSelection) setReviewSelection(false);
    else if (review) setReview(undefined);
    else if (selection) setSelection(undefined);
    else if (album) { setAlbum(undefined); setSongTitle(undefined); }
    else if (artist) { setArtist(undefined); setBiography(false); }
    else return false;
    return true;
  }
  useEffect(() => {
    if (!review && !reviewSelection && !selection && !artist && !album) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', stepBack);
    return () => listener.remove();
  }, [review, reviewSelection, selection, artist, album]);
  const [initialized,setInitialized]=useState(false);
  useEffect(()=>{ if (initial) choose(initial); else setReview({term:query}); setInitialized(true); },[]);
  useEffect(()=>{if(initialized && !review && !selection && !album && !artist) onClose();},[initialized,review,selection,album,artist,onClose]);
  if (!initialized || !review && !selection && !album && !artist) return null;
  const activeFilter = artist ? artistFilter : filter;
  if (selection && reviewSelection) return <SelectedReleases
    releases={selection.map(item => ({storefrontId:item.id,album:item.title,artist:item.artist,year:item.year}))}
    actions={actions} onBack={() => setReviewSelection(false)} onRequests={onRequests} />;
  function browseArtists() {
    onArtists();
  }
  if (review) return <View style={styles.flex}><View style={styles.subhead}>
    <IconButton name="back" label="Back to catalog results" onPress={() => setReview(undefined)} />
    <View style={styles.copy}><Title style={styles.heading}>{review.album ? 'Review release' : 'Server results'}</Title>
      <Label tone="secondary">{[review.artist, review.album].filter(Boolean).join(' · ') || review.term}</Label></View></View>
    {renderProvider(review, browseArtists)}</View>;
  if (!validMusicTerm(query)) return <View style={styles.empty}><Icon name="search" color={colors.accent} size={30} />
    <Title style={styles.heading}>Find music</Title><Label tone="secondary">{query.trim().length >= 2 ? 'Enter an artist, album or song title.' :
      'Search artists, albums and songs in the public music catalog.'}</Label></View>;
  function choose(item: PublicMusicItem) {
    if (selection && item.kind === 'album') {
      setSelection(selected => selected?.some(row => row.id === item.id)
        ? selected.filter(row => row.id !== item.id) : [...(selected ?? []),item]);
      return;
    }
    if (item.kind === 'artist') { setSongTitle(undefined); setArtist(item); setArtistFilter('album'); setBiography(false); }
    else if (item.kind === 'album') { setSongTitle(undefined); setAlbum(item); }
    else if (!album && item.albumId && item.album && !item.albumArtist) {
      // A recording’s featured credits can differ from the release artist. Confirm the collection before provider review.
      setSongTitle(item.title);
      setAlbum({ ...item, key:'album:' + item.albumId, id:item.albumId, kind:'album', title:item.album, artist:'' });
    }
    else if (item.album) setReview({ term: item.album, preferredSong: item.title, album: item.album, artist: item.albumArtist || item.artist });
    else setReview({ term: item.title, preferredSong: item.title });
  }
  const albumHeader = album && <View style={styles.header}>
    <View style={styles.subheadInline}><IconButton name="back" label={artist ? 'Back to artist' : 'Back to search results'} onPress={stepBack} />
      <Label tone="secondary">Album</Label></View>
    <View style={styles.releaseIdentity}>
      {album.artwork ? <DirectoryCover artwork={album.artwork} kind="music" size={wide ? 88 : 82} /> :
        <Artwork title={album.title} size={82} release={album.artist ? { artist: album.artist, title: album.title } : undefined} />}
      <View style={styles.copy}><Title style={styles.heading}>{album.title}</Title><Label>{album.artist}</Label>
        <Label tone="secondary" style={styles.detail}>{[album.year, album.genre, album.count ? album.count + ' tracks' : undefined].filter(Boolean).join(' · ')}</Label></View>
    </View>
    <ActionButton icon="plus" label={songTitle ? 'Review song request' : 'Review album request'} disabled={!album.artist}
      onPress={() => setReview({ term:album.title, artist:album.artist, album:album.title, preferredSong:songTitle })} />
    <View style={styles.tools}><CandidatePreview compact candidate={{kind:'album', title:album.title, artist:album.artist}} preferredSong={songTitle} />
      {album.catalogUrl && <MotionPressable accessibilityRole="link" accessibilityLabel={'View ' + album.title + ' on Apple Music'} style={styles.link}
        onPress={() => void Linking.openURL(album.catalogUrl!).catch(() => {})}><Label tone="secondary">View release ↗</Label></MotionPressable>}</View>
    <Title style={styles.sectionTitle}>Tracks</Title>
  </View>;
  const mainHeader = <View style={styles.header}>
    {artist && <View style={styles.subheadInline}><IconButton name="back" label="Back to search results" onPress={() => {
      setAlbum(undefined); setArtist(undefined); setSelection(undefined); setBiography(false);
    }} /><View style={styles.copy}><Label tone="secondary">{artist.genre || 'Artist'}</Label><Title style={styles.heading}>{artist.title}</Title></View></View>}
    {!selection && <View accessibilityRole="tablist" style={styles.filters}>{(artist ? ['album','song'] as const : ['all','artist','album','song'] as const).map(value =>
      <MotionPressable key={value} accessibilityRole="tab" accessibilityLabel={captions[value]} accessibilityState={{ selected: activeFilter === value }}
        onPress={() => { if (artist) { setArtistFilter(value); setAlbum(undefined); } else setFilter(value); }}
        style={[styles.chip, { borderColor: value === activeFilter ? colors.highlight : colors.border, backgroundColor: value === activeFilter ? colors.soft : colors.background }]}>
        <Label style={[styles.chipLabel, { color: value === activeFilter ? colors.text : colors.secondary }]}>{captions[value]}</Label></MotionPressable>)}</View>}
    {artist && <><View style={styles.artistActions}><MotionPressable accessibilityRole="button" onPress={() => setBiography(!biography)} style={styles.link}>
      <Label tone="accent">{biography ? 'Hide artist bio' : 'Artist bio'}</Label></MotionPressable>
      <MotionPressable accessibilityRole="button" onPress={() => { setAlbum(undefined); setArtistFilter('album'); setSelection(selection ? undefined : []); }} style={styles.link}>
        <Label tone="accent">{selection ? 'Cancel selection' : 'Select releases'}</Label></MotionPressable></View>
      {selection && selection.length > 0 && <ActionButton label={'Review selected releases ('+selection.length+')'} onPress={() => setReviewSelection(true)} />}
      {biography && <ArtistProfile artistId={'public-catalog:' + artist.id} name={artist.title} />}
      <Title style={styles.sectionTitle}>{activeFilter === 'album' ? 'Discography' : 'Songs'}</Title></>}
  </View>;
  const split = wide && !!artist && !!album;
  return <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={styles.workspace}>
    {(!album || split) && <MotionScene destination={artist?.key ?? 'results'} style={[styles.flex, split && {borderRightWidth: StyleSheet.hairlineWidth, borderColor: colors.border}]}>
      <ResultList key={JSON.stringify([query, activeFilter, artist?.id])} route={{term:query, filter:activeFilter, artist}}
        covers={covers} header={mainHeader} selection={selection} selectedId={split ? album?.key : undefined}
        onPick={choose} onAlbum={setAlbum} onServer={() => setReview({ term: artist?.title ?? query })} />
    </MotionScene>}
    {album && albumHeader && <MotionScene variant="push" animateOnMount destination={album.key} style={styles.flex}>
      <ResultList key={album.key} route={{term:query, filter:'song', artist, album}} covers={covers} header={albumHeader}
        onPick={choose} onAlbum={setAlbum} onServer={() => setReview({ term: album.title, artist:album.artist, album:album.title })} />
    </MotionScene>}
  </View>;
}

function ResultList({ route, covers, header, selection, selectedId, onPick, onAlbum, onServer }: { route: MusicBrowse; covers: LocalCovers; header: React.ReactElement; selection?: PublicMusicItem[]; selectedId?: string;
  onPick(row: PublicMusicItem): void; onAlbum(row: PublicMusicItem): void; onServer(): void }) {
  const { colors } = useCadenceTheme();
  const [items, setItems] = useState<PublicMusicItem[]>([]), [status, setStatus] = useState<'loading'|'ready'|'failed'|'end'>('loading');
  const [matchedTerm, setMatchedTerm] = useState<string>();
  const cursor = useRef<number | undefined>(0), request = useRef<AbortController | undefined>(undefined);
  const previousPage = useRef<Awaited<ReturnType<typeof browseCatalog>> | undefined>(undefined);
  const fingerprints = useRef(new Set<string>()), blocked = useRef(false);
  async function load(retry = false) {
    const offset = cursor.current;
    if (offset == null || request.current || blocked.current && !retry) return;
    const controller = new AbortController(); request.current = controller;
    blocked.current = false; setStatus('loading');
    try {
      const page = await browseCatalog(route, offset, controller.signal, previousPage.current);
      if (controller.signal.aborted) return;
      previousPage.current = page;
      if (page.album) onAlbum(page.album);
      if (!offset) setMatchedTerm(page.matchedTerm);
      cursor.current = fingerprints.current.has(page.fingerprint) ? undefined : page.next;
      fingerprints.current.add(page.fingerprint);
      setItems(previous => [...new Map([...previous, ...page.items].map(row => [row.key, row])).values()]);
      setStatus(cursor.current == null ? 'end' : 'ready');
    } catch {
      if (!controller.signal.aborted) { blocked.current = true; setStatus('failed'); }
    } finally { if (request.current === controller) request.current = undefined; }
  }
  useEffect(() => {
    void load();
    return () => { request.current?.abort(); request.current = undefined; };
  }, []);
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [paneWidth, setPaneWidth] = useState(windowWidth);
  const grid = route.artist && !route.album && route.filter === 'album' ? artistAlbumLayout(paneWidth, fontScale) : undefined;
  const grouped = route.filter === 'all' && !route.artist && !route.album;
  const remaining = grouped ? (['artist','album','song'] as const).flatMap(kind => items.filter(item => item.kind === kind)) : items;
  return <FlatList key={grid?.columns ?? 1} onLayout={event => setPaneWidth(event.nativeEvent.layout.width)}
    numColumns={grid?.columns ?? 1} columnWrapperStyle={grid && grid.columns > 1 ? styles.gridRow : undefined} data={remaining} keyExtractor={item => item.key}
    contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
    initialNumToRender={10} maxToRenderPerBatch={8} windowSize={5} onEndReachedThreshold={0.5} onEndReached={() => { if (items.length) void load(); }}
    ListHeaderComponent={<>{header}{matchedTerm && <Label tone="secondary">Including matches for “{matchedTerm}”</Label>}</>}
    renderItem={({ item, index }) => grid && item.kind === 'album' ? <PublicAlbumTile item={item} covers={covers} size={grid.size}
      checked={selection?.some(row => row.id === item.id)} selected={item.key === selectedId} onPress={() => onPick(item)} /> : selection ? <MotionPressable accessibilityRole="checkbox" accessibilityLabel={item.title}
      accessibilityState={{checked:selection.some(row=>row.id===item.id)}} style={styles.identity} onPress={()=>onPick(item)}>
      <Icon name={selection.some(row=>row.id===item.id) ? 'check' : 'plus'} color={colors.accent} size={22}/>
      <View style={styles.copy}><Label style={styles.title}>{item.title}</Label><Label tone="secondary">{[item.artist,item.year].filter(Boolean).join(' · ')}</Label></View>
    </MotionPressable> : <>{grouped && remaining[index - 1]?.kind !== item.kind && <Title style={styles.groupTitle}>{captions[item.kind]}</Title>}
      <MusicRow item={item} covers={covers} onPick={onPick} selected={item.key === selectedId} /></>}
    ListEmptyComponent={!items.length && status === 'end' ? <Label tone="secondary">No matches for this search.</Label> : undefined}
    ListFooterComponent={<View style={styles.footer}>
      {status === 'loading' ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading music results" /> :
        status === 'failed' ? <Notice error message="The public catalog couldn’t load these results." actionLabel="Retry catalog" action={() => void load(true)} /> :
        status === 'ready' ? <ActionButton secondary label="More results" onPress={() => void load()} /> : null}
      <ActionButton secondary icon="search" label="Search on my server" onPress={onServer} />
    </View>} />;
}
function PublicAlbumTile({ item, covers, size, checked, selected, onPress }: {
  item: PublicMusicItem; covers: LocalCovers; size: number; checked?: boolean; selected: boolean; onPress(): void;
}) {
  const local = covers.get(artworkKey(item.artist, item.title));
  return <ArtistAlbumTile title={item.title} detail={[item.year, item.genre].filter(Boolean).join(' · ')} size={size} checked={checked} selected={selected} onPress={onPress}>
    {!local && item.artwork ? <DirectoryCover artwork={item.artwork} kind="music" size={size} /> :
      <Artwork title={item.title} size={size} entityId={local?.id} kind={local?.kind} />}
  </ArtistAlbumTile>;
}
function MusicRow({ item, covers, selected, onPick }: { item: PublicMusicItem; covers: LocalCovers; selected?: boolean; onPick(item: PublicMusicItem): void }) {
  const { colors } = useCadenceTheme();
  const noun = item.kind === 'artist' ? 'Artist' : item.kind === 'album' ? 'Album' : 'Song';
  const detail = item.kind === 'artist' ? [noun, item.genre] : [noun, item.artist, item.kind === 'song' ? item.album : item.year];
  const size = 46;
  const cover = item.album && covers.get(artworkKey(item.albumArtist || item.artist, item.album));
  return <View style={[styles.row, { borderBottomColor: colors.border }, selected && { backgroundColor: colors.soft, borderColor: colors.highlight, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 8 }]}>
    <MotionPressable accessibilityRole="button" accessibilityState={{selected: !!selected}} accessibilityLabel={item.title + '. ' + detail.filter(Boolean).join(' · ')} onPress={() => onPick(item)} style={styles.identity}>
      {item.kind === 'artist' ? <View style={[styles.avatar, { height: size, width: size, borderRadius:size/2, backgroundColor:colors.soft }]}>
        <Label tone="accent" style={styles.monogram}>{item.title.slice(0, 1).toLocaleUpperCase()}</Label></View> :
        !cover && item.artwork ? <DirectoryCover artwork={item.artwork} kind="music" size={size} /> :
        <Artwork title={item.title} size={size} entityId={cover ? cover.id : undefined} kind={cover ? cover.kind : undefined} />}
      <View style={styles.copy}><Label numberOfLines={2} style={styles.title}>{item.title}</Label>
        <Label tone="secondary" numberOfLines={2} style={styles.detail}>{detail.filter(Boolean).join(' · ')}</Label></View>
    </MotionPressable>
    {item.kind === 'song' ? <View style={styles.end}>{item.duration ? <Label tone="secondary" style={styles.duration}>{durationLabel(item.duration)}</Label> : null}
      <CandidatePreview compact candidate={{ kind:'track', artist:item.artist, title:item.title, albumTitle:item.album }} /></View> :
      <IconButton name="chevron" label={'Open ' + item.title} onPress={() => onPick(item)} />}
  </View>;
}
const styles = StyleSheet.create({
  gridRow:{gap:albumGridGap}, workspace:{flex:1,flexDirection:'row'}, tools:{flexDirection:'row',alignItems:'center',gap:8}, releaseIdentity:{flexDirection:'row',alignItems:'center',gap:12}, groupTitle:{fontSize:20,lineHeight:26,marginTop:18,marginBottom:6},
  flex:{flex:1,minWidth:0}, list:{paddingHorizontal:20,paddingBottom:28}, header:{gap:8,paddingVertical:8},
  subhead:{flexDirection:'row',alignItems:'center',paddingHorizontal:16,paddingVertical:6,gap:8},
  subheadInline:{flexDirection:'row',alignItems:'center',gap:8}, heading:{fontSize:24,lineHeight:31}, sectionTitle:{fontSize:18,lineHeight:24},
  artistActions:{flexDirection:'row',flexWrap:'wrap',gap:20}, filters:{flexDirection:'row',flexWrap:'wrap',gap:7}, chip:{minHeight:44,paddingHorizontal:14,justifyContent:'center',borderRadius:10,borderWidth:1},
  chipLabel:{fontSize:14,fontWeight:'600'}, link:{minHeight:44,justifyContent:'center',alignSelf:'flex-start'}, top:{gap:10,paddingVertical:8},
  row:{flexDirection:'row',alignItems:'center',gap:4,paddingVertical:5,borderBottomWidth:StyleSheet.hairlineWidth},
  identity:{minHeight:56,flex:1,flexDirection:'row',gap:12,alignItems:'center',paddingVertical:5},copy:{flex:1,minWidth:0,gap:3},
  title:{fontSize:16,lineHeight:22,fontWeight:'600'}, heroTitle:{fontSize:22,lineHeight:28,fontWeight:'700'},
  detail:{fontSize:13,lineHeight:18}, avatar:{alignItems:'center',justifyContent:'center'}, monogram:{fontSize:24,fontWeight:'700'},
  end:{alignItems:'center'}, duration:{fontSize:11,lineHeight:15,fontVariant:['tabular-nums']},footer:{gap:10,paddingVertical:16},empty:{paddingHorizontal:24,paddingTop:28,gap:10}
});
