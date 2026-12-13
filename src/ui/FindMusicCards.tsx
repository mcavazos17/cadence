import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import type {Hit, ResultRow} from '../discovery/unified-music';
import {previewSearchTerm} from '../music-requests/previews';
import {Label} from './components';
import {CandidatePreview} from './CandidatePreview';
import {YouTubePreview} from './YouTubePreview';
import {Icon} from './Icons';
import {useCadenceTheme} from './theme';

const kindName: Record<string,string> = {song:'Song',album:'Album',artist:'Artist'};
const badgeColor = {'Apple Music':'#F66B86',MusicBrainz:'#CB9AF1',YouTube:'#FF6172'};
const badgeIcon = {'Apple Music':'music',MusicBrainz:'book',YouTube:'play'} as const;
export function ResultSources({row,open}:{row:ResultRow;open(hit:Hit):void}) {
  const {colors}=useCadenceTheme();
  return <View style={styles.sources}>{row.alternatives.map(hit=>
    <Pressable key={hit.source} accessibilityRole="button" accessibilityLabel={'Open '+row.title+' on '+hit.source}
      onPress={()=>open(hit)} style={[styles.source,{backgroundColor:colors.surface,borderColor:colors.border}]}>
      <View style={[styles.badge,{backgroundColor:badgeColor[hit.source]}]}><Icon name={badgeIcon[hit.source]} size={10} color="#12151b"/></View>
      <Label style={styles.sourceName}>{hit.source}</Label>
    </Pressable>)}</View>;
}
const sample = (row:ResultRow) => ({kind:row.kind==='album'?'album' as const:'track' as const,
  title:row.title,artist:row.credit,albumTitle:row.album||undefined});
type Preview = {row:ResultRow;hit:Extract<Hit,{source:'YouTube'}>} | {row:ResultRow;hit?:undefined};
export function selectFindMusicPreview(rows:ResultRow[]): Preview | undefined {
  let catalog: ResultRow | undefined;
  const best=rows[0];
  if(!best) return;
  for (const row of rows) {
    if (row!==best && (best.score===0 || row.score<best.score*.72)) continue;
    const video=row.alternatives.find((hit):hit is Extract<Hit,{source:'YouTube'}>=>hit.source==='YouTube' && hit.item.kind==='video');
    if (video) return {row,hit:video};
    if (!catalog && row.kind!=='artist' && row.alternatives.some(hit=>hit.source!=='YouTube') && previewSearchTerm(sample(row))) catalog=row;
  }
  return catalog ? {row:catalog} : undefined;
}
interface Props {
  rows:ResultRow[];
  active:boolean;
  loading:boolean;
  open(hit:Hit):void;
  artwork(row:ResultRow,size:number):React.ReactNode;
}
export function FindMusicCards({rows,active,loading,open,artwork}:Props) {
  const {colors,cyberpunk,reducedMotion}=useCadenceTheme();
  const window=useWindowDimensions();
  const [width,setWidth]=useState(Math.max(1,window.width-40));
  const [page,setPage]=useState(0);
  const pager=useRef<React.ComponentRef<typeof ScrollView>>(null);
  const contentWidth=useRef(0);
  const selected=useRef(0);
  const [pinned,pin]=useState<Preview>();
  const [videoId,playVideo]=useState<string>();
  const suggested=useMemo(()=>selectFindMusicPreview(rows),[rows]);
  const preview=pinned ?? suggested;
  const best=rows[0];
  useEffect(()=>{if (!active) playVideo(undefined);},[active]);
  function select(next:number) {
    if(next===selected.current) return;
    selected.current=next;
    if(next===1) pin(suggested);
    else {playVideo(undefined);pin(undefined);}
    setPage(next);
  }
  function tapPage(next:number) {
    select(next);
    pager.current?.scrollTo({x:next*width,animated:!reducedMotion});
  }
  if (!best) return null;
  const pageStyle=[styles.card,{width,borderColor:colors.border,backgroundColor:colors.surface,borderRadius:cyberpunk?5:14}];
  const names=['Best Match','Preview'];
  const previewRow=preview?.row;
  const media=preview?.hit?.item;
  return <View style={styles.header} onLayout={e=>{const w=e.nativeEvent.layout.width;if(w>0 && w!==width)setWidth(w);}}>
    <View style={styles.tabs}>{names.map((name,i)=><Pressable key={name} accessibilityRole="tab"
      accessibilityState={{selected:page===i}} accessibilityLabel={name+', card '+(i+1)+' of 2'}
      onPress={()=>tapPage(i)} style={styles.tab}>
      <View style={[styles.dot,{width:page===i?16:6,backgroundColor:page===i?colors.accent:colors.border}]}/>
      <Label style={[styles.tabName,{color:page===i?colors.text:colors.secondary}]}>{name}</Label>
    </Pressable>)}</View>
    <ScrollView ref={pager} horizontal pagingEnabled nestedScrollEnabled directionalLockEnabled
      showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" scrollsToTop={false}
      onContentSizeChange={w=>{if(contentWidth.current!==w){contentWidth.current=w;pager.current?.scrollTo({x:selected.current*width,animated:false});}}}
      onMomentumScrollEnd={e=>select(Math.max(0,Math.min(1,Math.round(e.nativeEvent.contentOffset.x/width))))}
      onScrollEndDrag={e=>{if(e.nativeEvent.contentOffset.x===0 || Math.abs(e.nativeEvent.contentOffset.x-width)<1)select(Math.round(e.nativeEvent.contentOffset.x/width));}}>
      <View style={pageStyle} accessibilityElementsHidden={page!==0} importantForAccessibility={page===0?'auto':'no-hide-descendants'}>
        <View style={styles.top}>
          {artwork(best,76)}
          <View style={styles.text}>
            <Label style={[styles.eyebrow,{color:colors.highlight}]}>{kindName[best.kind]}</Label>
            <Label numberOfLines={2} style={styles.title}>{best.title}</Label>
            {!!best.credit && <Label numberOfLines={1} tone="secondary" style={styles.credit}>{best.credit}</Label>}
          </View>
        </View>
        <ResultSources row={best} open={open}/>
      </View>
      <View style={pageStyle} accessibilityElementsHidden={page!==1} importantForAccessibility={page===1?'auto':'no-hide-descendants'}>
        {previewRow ? media && preview.hit ? <>
          {active && page===1 && videoId===media.id
            ? <YouTubePreview key={media.id} videoId={media.id}/>
            : <Pressable accessibilityRole="button" accessibilityLabel={'Preview '+previewRow.title+' on YouTube'}
                onPress={()=>{pin(preview);playVideo(media.id);}} style={[styles.poster,{backgroundColor:colors.soft}]}>
                <Image style={StyleSheet.absoluteFill} resizeMode="cover" accessible={false}
                  source={{uri:'https://i.ytimg.com/vi/'+media.id+'/mqdefault.jpg'}}/>
                <View style={styles.shade}/>
                <View style={[styles.play,{backgroundColor:colors.accent}]}><Icon name="play" size={17} color={colors.onAccent}/></View>
                <View style={styles.text}><Label style={styles.posterTag}>{previewRow.key===best.key?'YouTube':'YouTube · Another result'}</Label>
                  <Label numberOfLines={2} style={styles.posterTitle}>{previewRow.title}</Label>
                  {!!previewRow.credit && <Label numberOfLines={1} style={styles.posterBy}>{previewRow.credit}</Label>}
                </View>
              </Pressable>}
          <Pressable accessibilityRole="button" accessibilityLabel={'Review '+previewRow.title+' on YouTube'} style={styles.review}
              onPress={()=>{playVideo(undefined);open(preview.hit!);}}>
              <Label style={[styles.sourceName,{color:colors.highlight}]}>Review this upload</Label><Icon name="chevron" size={15} color={colors.highlight}/>
          </Pressable>
        </> : <>
          <View style={styles.top}>
            {artwork(previewRow,76)}
            <View style={styles.text}>
              <Label style={[styles.eyebrow,{color:colors.highlight}]}>{previewRow.key===best.key?'Deezer sample':'Deezer sample · Another result'}</Label>
              <Label numberOfLines={2} style={styles.title}>{previewRow.title}</Label>
              {!!previewRow.credit && <Label numberOfLines={1} tone="secondary" style={styles.credit}>{previewRow.credit}</Label>}
            </View>
          </View>
          {active && page===1 && <CandidatePreview closeOnUnmount candidate={sample(previewRow)}/>}
        </> : <View style={styles.empty}><Icon name="music" size={28} color={colors.highlight}/><Label tone="secondary">
          {loading?'Looking for a preview…':'No preview is available for these results.'}</Label></View>}
      </View>
    </ScrollView>
    <Label accessibilityRole="header" style={styles.listTitle}>Results</Label>
  </View>;
}
const styles=StyleSheet.create({
  header:{paddingTop:5,gap:7},tabs:{flexDirection:'row',gap:16,alignItems:'center'},
  tab:{flexDirection:'row',alignItems:'center',gap:6,minHeight:42},dot:{height:5,borderRadius:4},
  tabName:{fontSize:14,fontWeight:'600'},card:{padding:13,borderWidth:1,gap:10,alignSelf:'flex-start',minHeight:138},
  top:{flexDirection:'row',alignItems:'center',gap:13},text:{flex:1,minWidth:0,gap:3},
  eyebrow:{fontSize:11,lineHeight:15,fontWeight:'700',letterSpacing:.5},title:{fontSize:22,lineHeight:26,fontWeight:'700',letterSpacing:-.6},
  credit:{fontSize:13,lineHeight:17},sources:{flexDirection:'row',flexWrap:'wrap',gap:5},
  source:{flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:7,minHeight:31,borderWidth:1,borderRadius:5},
  badge:{width:14,height:14,borderRadius:3,justifyContent:'center',alignItems:'center'},sourceName:{fontSize:11,lineHeight:15,fontWeight:'600'},
  poster:{minHeight:92,padding:10,flexDirection:'row',alignItems:'center',gap:10,borderRadius:5,overflow:'hidden'},
  shade:{position:'absolute',top:0,left:0,right:0,bottom:0,backgroundColor:'rgba(3,8,15,.68)'},play:{borderRadius:22,width:38,height:38,alignItems:'center',justifyContent:'center'},
  posterTag:{color:'#bff7ff',fontSize:11,fontWeight:'600'},posterTitle:{color:'#ffffff',fontSize:19,lineHeight:23,fontWeight:'700'},
  posterBy:{color:'#e1ebf1',fontSize:12,lineHeight:16},review:{minHeight:32,flexDirection:'row',alignItems:'center',gap:4,alignSelf:'flex-start'},
  empty:{flex:1,minHeight:108,gap:8,alignItems:'center',justifyContent:'center'},listTitle:{fontSize:17,fontWeight:'700',marginTop:8,marginBottom:2},
});
