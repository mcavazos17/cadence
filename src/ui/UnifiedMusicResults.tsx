import { SearchSuggestions, useSearchHelp } from './SearchHelp';
import type { SearchHelp } from '../discovery/search-help';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { FlatList } from './DockScroll';
import { fetch } from 'expo/fetch';
import { createMusicBrowse, validMusicTerm, type CatalogFilter } from '../discovery/public-music';
import type { DirectoryFetch } from '../discovery/apple-directory';
import {
  UnifiedSearch,
  keepVisibleOrder,
  sourceOf,
  type Hit,
  type Providers,
  type ResultRow,
} from '../discovery/unified-music';
import { cachedPublicThumbnail, searchArtists, searchMusicCatalog } from '../metadata/native';
import { session } from '../session/native';
import { useAlbumImport, YouTubeAlbumControls } from './YouTubeAlbumControls';
import { ActionButton, Label, Notice, Title } from './components';
import { DockSearchFilters, type DockSearchKind } from './DockSearchFilters';
import { FindMusicCards, ResultSources } from './FindMusicCards';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { DiscoveryArtwork } from './ArtistProfile';
import { DirectoryCover } from './DirectoryCover';
import { Icon } from './Icons';
import { CandidatePreview } from './CandidatePreview';
import { useCadenceTheme } from './theme';
import type { MusicRequestActions } from '../music-requests/types';

const browse = createMusicBrowse(fetch as unknown as DirectoryFetch);
const providers: Providers = {
  apple: (term, filter, offset, signal, previous) => browse({ term, filter }, offset, signal, previous),
  artists: searchArtists,
  catalog: searchMusicCatalog,
  youtube: (mode, term, offset, signal) => session.searchYouTubeMusic(mode, term, offset, signal),
};
const typeNames: Record<string, string> = { artist: 'Artist', album: 'Album', song: 'Song' };
const dockKinds:Record<CatalogFilter,DockSearchKind>={all:'all',artist:'artists',album:'albums',song:'songs'};
const catalogKinds:Record<DockSearchKind,CatalogFilter>={all:'all',artists:'artist',albums:'album',songs:'song'};
interface Props {
  help?: SearchHelp;
  active:boolean;
  query: string;
  filter: CatalogFilter;
  change(filter: CatalogFilter): void;
  actions: MusicRequestActions;
  open(hit: Hit): void;
  server(): void;
}
export function UnifiedMusicResults(props: Props) {
  const batch = useAlbumImport(props.actions.scopeKey);
  return (
    <View style={styles.flex}>
      <DockSearchFilters active={props.active} value={dockKinds[props.filter]} onChange={v=>{Keyboard.dismiss();props.change(catalogKinds[v]);}}/>
      <YouTubeAlbumControls
        batch={batch}
        actions={props.actions}
        count={0}
        onBack={() => {}}
        onConfirm={async () => {}}
      />
      {validMusicTerm(props.query) ? (
        <Results key={JSON.stringify([props.actions.scopeKey, props.query, props.filter])} {...props} />
      ) : (
        <Label tone="secondary" style={styles.prompt}>
          Enter an artist, album or song title.
        </Label>
      )}
    </View>
  );
}
function Results({ help, query, filter, open, server, actions, active }: Props) {
  const ref = useRef<UnifiedSearch | undefined>(undefined),
    [revision, refresh] = useState(0);
  const { colors } = useCadenceTheme();
  const youtube = !!actions.onYouTubeVideo && session.capabilities.includes('youtube-music-search');
  useEffect(() => {
    const model = new UnifiedSearch(query, filter, providers, youtube, () => refresh((v) => v + 1));
    ref.current = model;
    void model.load();
    return () => {
      model.cancel();
    };
  }, [query, filter, youtube]);
  const [anchored, setAnchored] = useState(false);
  const [headerVisible,setHeaderVisible]=useState(true);
  const headerHeight=useRef(0);
  const scrolled = useRef(false);
  const lastRows = useRef<ResultRow[]>([]);
  const rows = useMemo(() => {
    const ranked = ref.current?.results() ?? [];
    return anchored ? keepVisibleOrder(ranked, lastRows.current) : ranked;
  }, [revision, anchored]);
  useLayoutEffect(() => {
    lastRows.current = rows;
  }, [rows]);
  const [menu,setMenu]=useState<ResultRow>();
  const model = ref.current,
    loading = model?.feeds.some((f) => f.loading || f.expanding) ?? true;
  // Overlap the model with slow providers without duplicating an existing
  // YouTube correction. Keep both pagers intact behind previews and menus.
  const assist = useSearchHelp(help, query, !!model?.needsHelp(), 350, !active || !!menu);
  const ready = !!model && (model.feeds.some(f => f.assisted) || (active && !menu && !loading));
  useEffect(() => {
    if (!model || !assist.spelling || !ready) return;
    void model.includeSpelling(assist.spelling);
    return () => model.clearSpelling();
  }, [model, assist.spelling, ready]);
  const included = model?.feeds.some(feed => feed.assisted && feed.hits.length) ? assist.spelling : undefined;
  const failed = [...new Set(model?.feeds.filter((f) => f.error).map((f) => sourceOf[f.key]))];
  const more = !!model?.feeds.some((f) => !f.error && !f.loading && f.offset != null);
  const pick = (hit: Hit) => {
    Keyboard.dismiss();
    open(hit);
  };
  function row({ item }: { item: ResultRow }) {
    return <SearchRow item={item} pick={pick} more={()=>setMenu(item)} />;
  }
  return (
    <><SearchSuggestions help={help} result={assist} included={included}/>
    <FlatList
      style={styles.flex}
      onScroll={(event) => {
        const y=event.nativeEvent.contentOffset.y;
        setHeaderVisible(!headerHeight.current || y<headerHeight.current);
        const away = y > 12;
        if (scrolled.current !== away) {
          scrolled.current = away;
          setAnchored(away);
        }
      }}
      scrollEventThrottle={64}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      data={rows}
      renderItem={row}
      keyExtractor={(r) => r.key}
      initialNumToRender={9}
      maxToRenderPerBatch={6}
      windowSize={7}
      contentContainerStyle={styles.body}
      ListHeaderComponent={rows.length ? <View onLayout={e=>{headerHeight.current=e.nativeEvent.layout.height;}}>
        <FindMusicCards rows={rows} active={active && headerVisible} loading={loading} open={pick}
          artwork={(r,size)=><ResultArtwork key={r.key} row={r} size={size}/>}/>
      </View> : undefined}
      ListEmptyComponent={
        loading ? <MediaRowsSkeleton label="Searching music sources"/> : !failed.length ? (
          <Label tone="secondary" style={styles.prompt}>
            {assist.checking ? 'Checking other spellings…' : 'No matching music.'}
          </Label>
        ) : undefined
      }
      ListFooterComponent={
        <View style={styles.footer}>
          {loading && rows.length>0 ? (
            <ActivityIndicator accessibilityLabel="Searching music sources" color={colors.accent} />
          ) : null}
          {failed.length ? (
            <Notice
              message={failed.join(', ') + ' could not load some results.'}
              actionLabel="Retry missing results"
              action={() => void model?.load(true)}
            />
          ) : null}
          {more ? (
            <ActionButton secondary label="Load more results" onPress={() => void model?.load()} />
          ) : null}
          {!youtube && filter !== 'artist' && (
            <Label tone="secondary">YouTube search is unavailable on this server.</Label>
          )}
          <ActionButton
            secondary
            label="Search on my server"
            onPress={() => {
              Keyboard.dismiss();
              server();
            }}
          />
        </View>
      }
    />{menu && <SearchMenu row={menu} close={()=>setMenu(undefined)} pick={hit=>{setMenu(undefined);pick(hit);}}/>}</>
  );
}
function SearchMenu({row,close,pick}:{row:ResultRow;close():void;pick(hit:Hit):void}) {
  const primary=row.alternatives[0]!;
  return <GlassSheet accessibilityLabel={'Actions for '+row.title} onRequestClose={close}><SheetScrollView contentContainerStyle={styles.menu}>
    <Title>{row.title}</Title>{row.alternatives.map(hit=>{
      const action=hit.source==='YouTube'?(hit.item.kind==='video'?'Preview video':'View playlist tracks') : row.kind==='artist'?'View artist':'Review '+typeNames[row.kind]!.toLowerCase();
      return <ActionButton key={hit.source} secondary label={action+' · '+hit.source} onPress={()=>pick(hit)}/>;
    })}
    {row.kind!=='artist' && primary.source!=='YouTube' && <CandidatePreview candidate={{kind:row.kind==='album'?'album':'track',title:row.title,artist:row.credit,albumTitle:row.album}}/>}
    <ActionButton secondary label="Close" onPress={close}/>
  </SheetScrollView></GlassSheet>;
}
function ResultArtwork({ row, size=53 }: { row: ResultRow; size?:number }) {
  const { colors } = useCadenceTheme();
  const [failed, setFailed] = useState(false);
  const apple = row.alternatives.find((hit) => hit.source === 'Apple Music');
  const cover = apple?.source === 'Apple Music' ? apple.item.artwork : undefined;
  const first = row.alternatives[0]!,
    video = first.source === 'YouTube' && first.item.kind === 'video' ? first.item.id : undefined;
  const round = row.kind === 'artist';
  const exactArtist=row.alternatives.find(hit=>'artist' in hit);
  const portrait=useMemo(()=>exactArtist && 'artist' in exactArtist ? cachedPublicThumbnail(exactArtist.artist.id) : undefined,[exactArtist]);
  const release = row.alternatives.find(hit=>hit.source==='MusicBrainz' && 'item' in hit && hit.item.kind==='album');
  return (
    <View style={[styles.art, { width:size, height:size,backgroundColor: colors.soft, borderRadius: round ? size/2 : 9 }]}>
      {portrait && !failed ? <Image accessible={false} source={{uri:portrait}} style={StyleSheet.absoluteFill} onError={()=>setFailed(true)}/> : cover ? (
        <DirectoryCover artwork={cover} kind="music" size={size} />
      ) : release && 'item' in release && typeof release.item.id==='string' ? (
        <DiscoveryArtwork id={release.item.id} title={row.title} size={size}/>
      ) : video && !failed ? (
        <Image
          accessible={false}
          source={{ uri: 'https://i.ytimg.com/vi/' + video + '/mqdefault.jpg' }}
          resizeMode="cover"
          style={StyleSheet.absoluteFill}
          onError={() => setFailed(true)}
        />
      ) : round ? (
        <Label tone="accent" style={styles.initial}>
          {row.title.trim().slice(0, 1).toLocaleUpperCase()}
        </Label>
      ) : (
        <Icon
          name={first.source === 'YouTube' ? 'play' : row.kind === 'album' ? 'library' : 'music'}
          color={colors.accent}
          size={22}
        />
      )}
    </View>
  );
}
function SearchRow({item,pick,more}:{item:ResultRow;pick(hit:Hit):void;more():void}) {
  const {colors}=useCadenceTheme();
  const primary=item.alternatives[0]!;
  const subtitle=primary.source==='YouTube' ? 'YouTube · '+(item.credit || item.detail) :
    [typeNames[item.kind],item.kind==='artist' ? primary.source : item.credit || primary.source].join(' · ');
  const verb=primary.source==='YouTube' && item.kind==='song'?'Preview':'Open';
  return <View style={[styles.result,{borderColor:colors.border}]}>
    <Pressable accessible={false} importantForAccessibility="no" onPress={()=>pick(primary)}><ResultArtwork key={item.key} row={item}/></Pressable>
    <View style={styles.copy}>
      <Pressable accessibilityRole="button" accessibilityLabel={verb+' '+item.title} accessibilityHint={subtitle} onPress={()=>pick(primary)}>
        <Label numberOfLines={2} style={styles.name}>{item.title}</Label>
        <Label numberOfLines={1} tone="secondary" style={styles.meta}>{subtitle}</Label>
      </Pressable>
      <ResultSources row={item} open={pick}/>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={'Actions for '+item.title} onPress={more} style={styles.more}>
      <Icon name="more" size={19} color={colors.secondary}/>
    </Pressable>
  </View>;
}
const styles=StyleSheet.create({flex:{flex:1,minHeight:0},body:{paddingHorizontal:20,paddingBottom:28},art:{width:53,height:53,overflow:'hidden',justifyContent:'center',alignItems:'center'},
  result:{minHeight:83,flexDirection:'row',alignItems:'center',gap:11,paddingVertical:7,borderTopWidth:StyleSheet.hairlineWidth},
  copy:{flex:1,minWidth:0,gap:4},name:{fontSize:16,lineHeight:20,fontWeight:'600'},meta:{fontSize:12,lineHeight:16},
  more:{minHeight:44,minWidth:32,alignItems:'center',justifyContent:'center'},
  initial:{fontWeight:'700',fontSize:20},prompt:{paddingHorizontal:20,paddingVertical:16},footer:{gap:8,paddingVertical:12},menu:{padding:20,gap:12}});
