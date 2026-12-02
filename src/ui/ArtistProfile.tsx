import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { artworkScope, cachedAlbumCredit, fetchArtwork } from '../artwork/cache';
import { watchForArtwork } from '../artwork/retry';
import type { ArtworkCredit } from '../artwork/credit';
import { sharedArtistProfile, artistMatch, artistProfile, discoveryCover, exactReleaseProfile, profileImage, releaseProfile, rememberArtist, rememberReleaseCover, musicMetadataGeneration } from '../metadata/native';
import { biographyLead, type ArtistCandidate, type MusicProfile } from '../metadata/provider';
import { ActionButton, Artwork, Label, Notice, SectionHeading, Title } from './components';
import { useCadenceTheme } from './theme';

interface ArtistLibraryView {
  counts: string;
  about: boolean;
  selectAbout: (about: boolean) => void;
  openAlbums: () => void;
  onPlay?: () => void;
  onShuffle?: () => void;
}
export interface ArtistProfileProps { artistId: string; name: string; knownAlbums?: readonly string[]; verifiedMusicBrainzId?: string; library?: ArtistLibraryView }
export function ArtistProfile({ artistId, name, knownAlbums = [], verifiedMusicBrainzId, library }: ArtistProfileProps) {
  const { colors } = useCadenceTheme();
  const [record, setRecord] = useState<{ key: string; profile: MusicProfile; shared?: boolean }>(), [choices, setChoices] = useState<ArtistCandidate[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>(), [retry, setRetry] = useState(0), [matchId, setMatchId] = useState<string>();
  const [chooseMatch, setChooseMatch] = useState(false);
  const generation = useRef(0), scope = artworkScope(), albumKey = JSON.stringify(knownAlbums.slice(0,3));
  const epoch = musicMetadataGeneration();
  const identityKey = JSON.stringify([scope, artistId, name]), profile = record?.key === identityKey ? record.profile : undefined;
  const setProfile = (value: MusicProfile | undefined) => setRecord(value && { key: identityKey, profile: value });
  useEffect(() => setChooseMatch(false), [artistId, name, scope]);
  useEffect(() => {
    const current = ++generation.current; setProfile(undefined); setChoices([]); setError(undefined); setBusy(true); setMatchId(undefined);
    let stopWatching: (() => void) | undefined;
    let foundSharedImage = false;
    const stillHere = () => current === generation.current && scope === artworkScope() && epoch === musicMetadataGeneration();
    void (async () => {
      const shared = chooseMatch ? undefined : await sharedArtistProfile(artistId, name, verifiedMusicBrainzId);
      if (!stillHere()) return;
      if (scope && !chooseMatch && !shared?.image) {
        stopWatching = watchForArtwork(AppState, async () => {
          if (!stillHere()) return true;
          const updated = await sharedArtistProfile(artistId, name, verifiedMusicBrainzId);
          if (!stillHere()) return true;
          if (!updated?.image) return false;
          foundSharedImage = true;
          setRecord({ key: identityKey, profile: updated, shared: true }); setMatchId(updated.id);
          setError(undefined); setBusy(false); setChoices([]);
          return true;
        }, false);
      }
      if (shared) { setRecord({key: identityKey, profile: shared, shared: true}); setMatchId(shared.id); return; }
      const result = await artistMatch(artistId, name, JSON.parse(albumKey), verifiedMusicBrainzId, chooseMatch);
      if (!stillHere() || foundSharedImage) return;
      setChoices(result.candidates);
      if (result.selected && !chooseMatch) { const value = await artistProfile(result.selected.id, name, knownAlbums); if (stillHere() && !foundSharedImage) { setProfile(value); setMatchId(value.id); } }
    })().catch(() => { if (stillHere() && !foundSharedImage) setError('Artist information is unavailable right now. Your music is still ready to play.'); }).finally(() => { if (stillHere()) setBusy(false); });
    return () => { ++generation.current; stopWatching?.(); };
  }, [artistId, name, albumKey, verifiedMusicBrainzId, retry, scope, chooseMatch]);
  const choose = async (choice: ArtistCandidate) => {
    const current = ++generation.current; setBusy(true); setError(undefined);
    try { const value = await artistProfile(choice.id, name, knownAlbums); if (current === generation.current && scope === artworkScope() && epoch === musicMetadataGeneration()) { rememberArtist(artistId, name, choice.id, scope, epoch); setProfile(value); setMatchId(value.id); } }
    catch { if (current === generation.current) setError('This artist profile could not be opened. Try again.'); }
    finally { if (current === generation.current) setBusy(false); }
  };
  return <View style={styles.container}>
    {library ? <ArtistHero name={name} artistId={record?.shared ? artistId : undefined} profile={profile} library={library} /> : null}
    {!library || library.about ? <>
    <SectionHeading title="About the artist" action={profile ? 'Change match' : undefined} onAction={() => { setChooseMatch(true); setRetry(x => x + 1); }} />
    {busy ? <ActivityIndicator accessibilityLabel="Loading artist information" color={colors.accent} /> : null}
    {profile ? <ProfileBody profile={profile} showImage={!library} artistId={record?.shared ? artistId : undefined} /> : !busy && !error ? <><Label tone="secondary">{choices.length ? 'Choose the artist in your library. Names can belong to more than one performer.' : 'No reliable artist match is available yet.'}</Label>{choices.map(choice => <Pressable accessibilityRole="button" accessibilityLabel={`Choose ${choice.name}, ${choice.detail}`} disabled={busy} key={choice.id} onPress={() => void choose(choice)} style={[styles.choice, { borderBottomColor: colors.border }]}><Label style={styles.name}>{choice.name}</Label>{choice.detail ? <Label tone="secondary">{choice.detail}</Label> : null}</Pressable>)}</> : null}
    {error ? <Notice message={error} action={() => setRetry(x => x + 1)} actionLabel="Try again" /> : null}
    {profile && matchId && knownAlbums[0] ? <ReleaseProfile artistMusicBrainzId={matchId} title={knownAlbums[0]} artistName={name} /> : null}
    </> : null}
  </View>;
}

function ArtistHero({ name, artistId, profile, library }: { name: string; artistId?: string; profile?: MusicProfile; library: ArtistLibraryView }) {
  const { colors } = useCadenceTheme(), { width, fontScale } = useWindowDimensions();
  const portrait = useProfileImage(profile, true, artistId);
  const compact = width < 335 || fontScale > 1.4;
  const edge = compact ? 90 : Math.min(140, Math.round(width * .29));
  const openSource = () => { if (profile?.image) void Linking.openURL(profile.image.credit.url).catch(() => undefined); };
  return <View style={{ gap: 10 }}>
    <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'flex-start' : 'center', gap: 16 }}>
      {portrait.uri && profile?.image ? <Pressable accessibilityRole="link" accessibilityLabel={'View full image of ' + name} onPress={openSource} style={{ width: edge, height: edge, overflow: 'hidden', borderRadius: 14 }}><Image key={portrait.uri} source={{ uri: portrait.uri }} style={StyleSheet.absoluteFill} onLoad={portrait.onLoad} onError={portrait.onError} resizeMode="cover" /></Pressable> : <Artwork title={name} size={edge} />}
      <View style={{ flexShrink: 1, gap: 5 }}><Title style={{ fontSize: 31, lineHeight: 36 }}>{name}</Title>
        {profile?.facts ? <Label tone="secondary" numberOfLines={2}>{profile.facts}</Label> : null}
        <Label tone="accent" style={styles.name}>{library.counts}</Label></View>
    </View>
    {portrait.loaded && profile?.image ? <ArtworkAttribution credit={profile.image.credit} /> : null}
    {portrait.loaded && profile?.image?.credit.licenseUrl && library.about ? <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(profile.image!.credit.licenseUrl!).catch(() => undefined); }} style={styles.credit}><Label tone="accent">Image license</Label></Pressable> : null}
    <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10 }}>
      <ActionButton label="Play artist" icon="play" disabled={!library.onPlay} onPress={() => library.onPlay?.()} style={!compact && { flex: 1 }} />
      {library.onShuffle ? <ActionButton label="Shuffle" accessibilityLabel="Shuffle artist tracks" icon="shuffle" secondary onPress={library.onShuffle} style={!compact && { flex: 1 }} /> : null}
    </View>
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
      {(['Tracks', 'Albums', 'About'] as const).map(tab => {
        const active = tab === (library.about ? 'About' : 'Tracks');
        return <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={tab === 'Albums' ? 'Browse this artist’s albums' : tab} accessibilityState={{ selected: active }}
          onPress={() => tab === 'Albums' ? library.openAlbums() : library.selectAbout(tab === 'About')}
          style={{ paddingHorizontal: 14, minHeight: 48, justifyContent: 'center', borderBottomWidth: 2, borderColor: active ? colors.accent : 'transparent' }}>
          <Label tone={active ? 'accent' : 'secondary'} style={styles.name}>{tab}</Label></Pressable>;
      })}
    </View>
  </View>;
}

export function ReleaseProfile({ artistMusicBrainzId, title, artistName }: { artistMusicBrainzId: string; title: string; artistName?: string }) {
  const key = JSON.stringify([artistMusicBrainzId,title]);
  const [record, setRecord] = useState<{ key: string; profile: MusicProfile }>();
  const profile = record?.key === key ? record.profile : undefined;
  const setProfile = (value: MusicProfile | undefined) => setRecord(value && { key, profile: value });
  useEffect(() => { let active = true; setProfile(undefined); void releaseProfile(title, artistMusicBrainzId, artistName).then(value => { if (active) setProfile(value); }).catch(() => undefined); return () => { active = false; }; }, [artistMusicBrainzId, title]);
  return profile && (profile.description || profile.facts || profile.image) ? <View style={styles.release}><SectionHeading title={profile.title} /><ProfileBody profile={profile} /></View> : null;
}
export function AlbumProfile({ albumId, title, artist, hasEmbeddedArtwork = false, size = 160 }: { albumId: string; title: string; artist: string; hasEmbeddedArtwork?: boolean; size?: number }) {
  const [record, setRecord] = useState<{ key: string; profile: MusicProfile }>();
  const [image, setImage] = useState<{ key: string; uri: string; credit?: ArtworkCredit }>();
  const scope = artworkScope();
  const epoch = musicMetadataGeneration();
  const key = JSON.stringify([scope,albumId,title,artist]);
  const profile = record?.key === key ? record.profile : undefined, cover = image?.key === key ? image : undefined;
  const setProfile = (value: MusicProfile | undefined) => setRecord(value && { key, profile: value });
  const setCover = (value: { uri: string; credit?: ArtworkCredit } | undefined) => setImage(value && { key, ...value });
  useEffect(() => {
    let active = true; setProfile(undefined); setCover(undefined);
    let stopWatching: (() => void) | undefined, foundProtected = false;
    const loadProtected = async () => {
      const uri = scope && await fetchArtwork(scope, 'albums', albumId, 640);
      if (!active || scope !== artworkScope()) return true;
      if (!uri) return false;
      foundProtected = true;
      setCover({ uri, credit: cachedAlbumCredit(uri) });
      return true;
    };
    const local = loadProtected().catch(() => false);
    void local.then(ready => {
      if (active && scope && !ready && scope === artworkScope()) stopWatching = watchForArtwork(AppState, loadProtected, false);
    });
    void artistMatch(`album:${albumId}`, artist, [title]).then(async match => {
      if (!match.selected || !active || scope !== artworkScope() || epoch !== musicMetadataGeneration()) return;
      const result = await releaseProfile(title, match.selected.id, artist);
      if (active && scope === artworkScope() && epoch === musicMetadataGeneration()) {
        setProfile(result);
        if (result && scope && !hasEmbeddedArtwork && !await local) {
          const uri = await rememberReleaseCover(result, scope, artist, title);
          if (uri && active && !foundProtected && scope === artworkScope() && epoch === musicMetadataGeneration()) setCover({ uri, credit: result.image?.credit });
        }
      }
    }).catch(() => undefined);
    return () => { active = false; stopWatching?.(); };
  }, [albumId, title, artist, scope, hasEmbeddedArtwork]);
  return <View style={styles.container}><Artwork uri={cover?.uri} kind="albums" entityId={albumId} title={title} size={size} />
    {cover?.credit ? <ArtworkAttribution credit={cover.credit} /> : null}
    {profile ? <><SectionHeading title="About this release" /><ProfileBody profile={profile} showImage={false} /></> : null}</View>;
}
export function DiscoveryArtwork({ id, title }: { id?: string; title: string }) {
  const [cover, setCover] = useState<{ id: string; uri: string }>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    const epoch = musicMetadataGeneration();
    void discoveryCover(id).then(uri => { if (active && uri && epoch === musicMetadataGeneration()) setCover({ id, uri }); }).catch(() => undefined);
    return () => { active = false; };
  }, [id]);
  return <Artwork title={title} size={60} uri={cover && cover.id === id ? cover.uri : undefined} />;
}
export function DiscoveryReleaseProfile({ id }: { id: string }) {
  const [result, setResult] = useState<MusicProfile>();
  useEffect(() => {
    let active = true;
    void exactReleaseProfile(id).then(profile => { if (active) setResult(profile); }).catch(() => undefined);
    return () => { active = false; };
  }, [id]);
  return result?.id === id ? <ProfileBody profile={result} /> : null;
}
function ArtworkAttribution({ credit }: { credit: ArtworkCredit }) {
  const text = <Label tone="secondary" style={styles.small}>Image: {credit.label}{credit.license ? ` · ${credit.license}` : ''}</Label>;
  return credit.url ? <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(credit.url!).catch(() => undefined); }} style={styles.credit}>{text}</Pressable> : text;
}
export function useProfileImage(profile: MusicProfile | undefined, showImage: boolean, artistId?: string) {
  type Portrait = { source: string; uri: string; fromServer: boolean };
  const [image, setImage] = useState<Portrait>();
  const [failure, setFailure] = useState<Portrait>(), [loaded, setLoaded] = useState<Portrait>();
  const source = profile?.image?.url;
  const failed = failure?.source === source ? failure : undefined;
  const uri = image?.source === source && image !== failed ? image?.uri : undefined;
  useEffect(() => { let active = true; const epoch = musicMetadataGeneration(); setImage(undefined); if (showImage && profile?.image && (!failed || failed.fromServer)) void (async () => {
    const scope = artworkScope();
    if (artistId && scope && !failed) {
      const local = await fetchArtwork(scope, 'artists', artistId, 640).catch(() => undefined);
      if (local) return { source: profile.image!.url, uri: local, fromServer: true };
    }
    if (!active || epoch !== musicMetadataGeneration()) return;
    const local = await profileImage(profile.id, profile.image!);
    if (local) return { source: profile.image!.url, uri: local, fromServer: false };
  })().then(value => { if (active && value && epoch === musicMetadataGeneration()) setImage(value); }).catch(() => undefined); return () => { active = false; }; }, [profile, showImage, artistId, failed]);
  return { uri, loaded: !!uri && loaded === image, onLoad: () => setLoaded(image), onError: () => setFailure(image) };
}
function ProfileBody({ profile, showImage = true, artistId }: { profile: MusicProfile; showImage?: boolean; artistId?: string }) {
  const portrait = useProfileImage(profile, showImage, artistId), uri = portrait.uri;
  const [expandedId, setExpandedId] = useState<string>(), [size, setSize] = useState<{ uri: string; ratio: number }>();
  const expanded = expandedId === profile.id;
  const lead = profile.description ? biographyLead(profile.description) : undefined;
  const open = (url: string) => { void Linking.openURL(url).catch(() => undefined); };
  return <View style={styles.body}>
    {uri && profile.image ? <>
      <Pressable accessibilityRole="link" accessibilityLabel={'View full image of ' + profile.title} onPress={() => open(profile.image!.credit.url)}>
        <Image key={uri} source={{ uri }} style={[styles.image, { aspectRatio: size?.uri === uri ? size.ratio : profile.image.aspectRatio || 1.7 }]} resizeMode="contain" onError={portrait.onError}
          onLoad={({ nativeEvent: { source } }) => { portrait.onLoad(); if (source.width > 0 && source.height > 0) setSize({ uri, ratio: source.width / source.height }); }} />
      </Pressable>
      {portrait.loaded ? <ArtworkAttribution credit={profile.image.credit} /> : null}
    </> : null}
    {profile.facts ? <Label tone="accent" style={styles.small}>{profile.facts}</Label> : null}
    {profile.description ? <><Label>{expanded ? profile.description : lead}</Label>
      {lead !== profile.description ? <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpandedId(expanded ? undefined : profile.id)} style={styles.inlineAction}><Label tone="accent">{expanded ? 'Show less' : 'Read more'}</Label></Pressable> : null}</> : null}
    <View style={styles.sources}>{[profile.source, profile.descriptionCredit].filter(x => !!x).map(source => <Pressable accessibilityRole="link" key={source.url} onPress={() => open(source.url)} style={styles.credit}><Label tone="accent" style={styles.small}>{source.label}{source.license ? ` · ${source.license}` : ''} ↗</Label></Pressable>)}</View>
    {profile.descriptionCredit?.licenseUrl ? <Pressable accessibilityRole="link" onPress={() => open(profile.descriptionCredit!.licenseUrl!)} style={styles.credit}><Label tone="secondary" style={styles.small}>Text license · excerpt from the linked article</Label></Pressable> : null}
    {profile.image?.credit.licenseUrl && portrait.loaded ? <Pressable accessibilityRole="link" onPress={() => open(profile.image!.credit.licenseUrl!)} style={styles.credit}><Label tone="secondary" style={styles.small}>Image license</Label></Pressable> : null}
  </View>;
}
const styles = StyleSheet.create({ container: { gap: 8, marginBottom: 24 }, body: { gap: 6 }, image: { width: '100%', maxHeight: 300, borderRadius: 14 }, choice: { minHeight: 64, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 3 }, name: { fontWeight: '600' }, small: { fontSize: 12, lineHeight: 18 }, sources: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }, credit: { minHeight: 48, justifyContent: 'center' }, inlineAction: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' }, release: { marginTop: 20 } });
