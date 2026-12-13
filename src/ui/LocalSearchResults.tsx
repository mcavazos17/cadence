import { SearchSuggestions, useSearchHelp } from './SearchHelp';
import type { SearchHelp } from '../discovery/search-help';
import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { MediaRowsSkeleton } from './LoadingSkeleton';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';
import { FlatList } from './DockScroll';
import type { CatalogEntry } from '../session/catalog';
import { rankedLibraryMatches, savedGroupTracks, searchText, type LibrarySearchFeed, type SearchKind, type SearchRecord } from '../library/search';
import { ActionButton, Artwork, Label, Title } from './components';
import { DockSearchFilters, type DockSearchKind } from './DockSearchFilters';
import { SearchResultRow } from './SearchResultRow';
import { GlassSheet, SheetScrollView } from './GlassSheet';
import { useCadenceTheme } from './theme';

const kinds:Record<DockSearchKind,SearchKind>={all:'all',songs:'track',albums:'album',artists:'artist'};
const kindNames = {track:'Song', artist:'Artist', album:'Album'};
const count = (n: number, noun: string) => n.toLocaleString() + ' ' + noun + (n === 1 ? '' : 's');
const pageSize = 40;

export function LocalSearchResults({help,query, feed, online, active, select, currentId, playing,filter,changeFilter}: {
  help?: SearchHelp; filter?:DockSearchKind; changeFilter?(value:DockSearchKind):void;
  query: string; feed: LibrarySearchFeed; online: boolean; active: boolean; select: (item: CatalogEntry) => void; currentId?: string; playing: boolean;
}) {
  const {colors} = useCadenceTheme();
  const [preview, setPreview] = useState<{query:string;rows:SearchRecord[]}>();
  const [term, setTerm] = useState('');
  const [detail, setDetail] = useState<Exclude<CatalogEntry,{kind:'track'}>>();
  useEffect(() => {
    if (!detail || !active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { setDetail(undefined); return true; });
    return () => back.remove();
  }, [detail,active]);
  useEffect(() => { setDetail(undefined);setMenu(undefined); }, [query]);
  const [fallbackFilter,setFallbackFilter]=useState<DockSearchKind>('all');
  const kind=kinds[filter ?? fallbackFilter];
  const [menu,setMenu]=useState<CatalogEntry>();
  const [limit, setLimit] = useState(pageSize);
  const state = useSyncExternalStore(feed.subscribe, feed.getSnapshot);
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(() => {
      const text = query.trim();
      setTerm(text); setLimit(pageSize); feed.refresh();
      void feed.preview?.(text, () => current).then(rows => {
        if (current && rows.length) setPreview({query:text,rows});
      }).catch(() => {});
    }, 180);
    return () => { current = false; clearTimeout(timer); };
  }, [active, query, feed]);
  const matches = useMemo(() => {
    const records = preview?.query === term && state.loading
      ? [...new Map([...preview.rows,...state.records].map(row => [row.item.kind + row.item.id,row])).values()] : state.records;
    return rankedLibraryMatches(records, term);
  }, [state.records, state.loading, term, preview]);
  const original = useMemo(() => detail ? savedGroupTracks(detail,state.records) : kind === 'all' ? matches : matches.filter(row => row.kind === kind), [matches, kind, detail, state.records]);
  const pending = term !== query.trim();
  // Run ordinary local ranking first. A correction can fill an empty filter,
  // but never push down a real match or replace the query in the text field.
  const assist = useSearchHelp(help, term, active && online && !pending && !detail &&
    !state.loading && !state.incomplete && !original.length, 620, !!menu);
  const rows = useMemo(() => {
    if (!assist.spelling) return original;
    const corrected = rankedLibraryMatches(state.records, assist.spelling);
    return kind === 'all' ? corrected : corrected.filter(item => item.kind === kind);
  }, [original, state.records, assist.spelling, kind]);
  const visible = useMemo(() => rows.slice(0, limit), [rows, limit]);
  const more = () => setLimit(value => Math.min(value + pageSize, rows.length));
  function open(item:CatalogEntry){
    Keyboard.dismiss();setMenu(undefined);
    if(item.kind!=='track' && (!online || item.id.startsWith('local:'))){setDetail(item);setLimit(pageSize);}
    else select(item);
  }
  return <View style={styles.root}>
    {detail ? <View style={styles.filters}><ActionButton secondary label="Back to results" onPress={()=>setDetail(undefined)}/><Title style={styles.emptyTitle}>{detail.kind==='album'?detail.title:detail.name}</Title></View> :
      <DockSearchFilters active={active} value={filter ?? fallbackFilter} onChange={value=>{Keyboard.dismiss();(changeFilter ?? setFallbackFilter)(value);setLimit(pageSize);}}/>}
    <SearchSuggestions help={help} result={assist} included={rows.length ? assist.spelling : undefined}/>
    <FlatList key={kind + '/' + term + '/' + (detail?.id ?? '')} data={visible} keyExtractor={item => item.kind + item.id}
      initialNumToRender={8} maxToRenderPerBatch={6} windowSize={5} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={styles.list}
      ListHeaderComponent={rows.length && (pending || state.incomplete) ? <Label tone="secondary" style={styles.counter}>{pending?'Searching…':'Saved results'}</Label> : undefined}
      renderItem={({item})=>{
        const title=item.kind==='artist'?item.name:item.title;
        const subtitle=kindNames[item.kind]+' · '+(item.kind==='artist'?count(item.albumCount,'album'):item.artist || 'My library');
        return <SearchResultRow title={title} subtitle={subtitle} selected={item.id===currentId && playing} label={(item.kind==='track'?'Play ':'Open ')+title+'. '+subtitle}
          onOpen={()=>open(item)} onMore={()=>setMenu(item)} artwork={<Artwork entityId={item.id.startsWith('local:')?undefined:item.id} kind={item.kind==='track'?'tracks':item.kind==='album'?'albums':'artists'}
            title={title} albumId={item.kind==='track'?item.albumId:undefined} albumTrackId={item.kind==='track'?item.id:undefined}
            release={item.kind==='album' && item.artist?{artist:item.artist,title:item.title}:undefined}
            style={{borderRadius:item.kind==='artist'?27:9}} size={53}/>}/>;
      }}
      onEndReachedThreshold={0.4} onEndReached={() => { if (active && !pending && visible.length < rows.length) more(); }}
      ListEmptyComponent={pending || state.loading ? <MediaRowsSkeleton label="Searching your library"/> :
        assist.checking ? <Label tone="secondary" style={styles.counter} accessibilityLiveRegion="polite">Checking other spellings…</Label> :
        <View style={styles.empty}><Title style={styles.emptyTitle}>{state.incomplete ? 'No saved matches' : 'No matches'}</Title>
          <Label tone="secondary">{state.incomplete ? 'Connect to search the rest of your library.' : searchText(term) ? 'Try another title or artist.' : 'Enter a song, album or artist.'}</Label>
          {state.incomplete && <ActionButton secondary label="Try again" onPress={feed.refresh}/>}</View>}
      ListFooterComponent={visible.length > 0 && visible.length < rows.length ? <ActionButton secondary label="Show more results" onPress={more}/> : undefined}/>
    {menu && <GlassSheet accessibilityLabel={'Actions for '+(menu.kind==='artist'?menu.name:menu.title)} onRequestClose={()=>setMenu(undefined)}>
      <SheetScrollView contentContainerStyle={styles.menu}><Title>{menu.kind==='artist'?menu.name:menu.title}</Title>
        <ActionButton secondary label={menu.kind==='track'?'Play song':'Open '+kindNames[menu.kind].toLowerCase()} onPress={()=>open(menu)}/>
        {menu.kind==='track' && menu.albumId && state.records.some(r=>r.item.kind==='album' && r.item.id===menu.albumId) && <ActionButton secondary label="View album" onPress={()=>{
          const album=state.records.find(r=>r.item.kind==='album' && r.item.id===menu.albumId)?.item;if(album)open(album);
        }}/>}
        <ActionButton secondary label="Close" onPress={()=>setMenu(undefined)}/></SheetScrollView></GlassSheet>}
  </View>;
}
const styles = StyleSheet.create({
  root:{flex:1,minHeight:0}, menu:{padding:20,gap:12}, filters:{flexDirection:'row',flexWrap:'wrap',gap:6,marginHorizontal:20,marginBottom:8},
  list:{paddingHorizontal:20,paddingBottom:32},counter:{paddingVertical:6},empty:{alignItems:'center',gap:10,paddingVertical:38},emptyTitle:{fontSize:23,lineHeight:29},
});
