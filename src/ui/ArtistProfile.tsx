import React, { useEffect, useRef, useState } from 'react';
import { SkeletonBlock, SkeletonGroup } from './LoadingSkeleton';
import { AppState, Image, Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { artworkScope, cachedAlbumCredit, fetchArtwork } from '../artwork/cache';
import { watchForArtwork } from '../artwork/retry';
import type { ArtworkCredit } from '../artwork/credit';
import { additionalFields, extraCredits } from '../metadata/shared-profiles';
import { sharedAlbumProfile, sharedArtistProfile, artistMatch, artistProfile, discoveryCover, exactReleaseProfile, profileImage, releaseProfile, rememberArtist, rememberReleaseCover, musicMetadataGeneration } from '../metadata/native';
import { biographyLead, type ArtistCandidate, type MusicProfile } from '../metadata/provider';
import { ActionButton, Artwork, Label, Notice, SectionHeading, Title } from './components';
import { MetadataCredits } from './MetadataCredits';
import { useCadenceTheme } from './theme';

export type ArtistTab = 'Tracks' | 'Albums' | 'About';
interface ArtistLibraryView {
  counts: string;
  onRefresh?: () => void;
  tab: ArtistTab;
  selectTab: (tab: ArtistTab) => void;
  onPlay?: () => void;
  onShuffle?: () => void;
}
export interface ArtistProfileProps { artistId: string; name: string; knownAlbums?: readonly string[]; verifiedMusicBrainzId?: string; library?: ArtistLibraryView }
export function ArtistProfile({ artistId, name, knownAlbums = [], verifiedMusicBrainzId, library }: ArtistProfileProps) {
  const { colors } = useCadenceTheme();
  const [record, setRecord] = useState<{ key: string; profile: MusicProfile; shared?: boolean }>(), [choices, setChoices] = useState<ArtistCandidate[]>([]);
  const [busy, setBusy] = useState(true), [error, setError] = useState<string>(), [retry, setRetry] = useState(0), [matchId, setMatchId] = useState<string>();
  const [chooseMatch, setChooseMatch] = useState(false);
  const generation = useRef(0), scope = artworkScope(), albumKey = JSON.stringify(knownAlbums.slice(0,3));
  const epoch = musicMetadataGeneration();
  const identityKey = JSON.stringify([scope, epoch, artistId, name]), profile = record?.key === identityKey ? record.profile : undefined;
  const showAbout = !library || library.tab === 'About';
  const [extra, setExtra] = useState<{ key: string; id: string; details: NonNullable<MusicProfile['artistDetails']> }>();
  const legacyId = library?.tab === 'About' && record?.shared && profile && !profile.artistDetails ? profile.id : undefined;
  useEffect(() => {
    if (!legacyId || extra?.key === identityKey && extra.id === legacyId) return;
    let active = true;
    // Older servers cache a verified identity and prose. Fetch the exact artist only when About opens.
    void artistProfile(legacyId).then(value => {
      if (active && artworkScope() === scope && musicMetadataGeneration() === epoch && value.id === legacyId) {
        setExtra({ key: identityKey, id: legacyId, details: value.artistDetails ?? [] });
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [legacyId, identityKey, scope, epoch, extra]);
  const setProfile = (value: MusicProfile | undefined) => setRecord(value && { key: identityKey, profile: value });
  useEffect(() => setChooseMatch(false), [artistId, name, scope]);
  useEffect(() => {
    const current = ++generation.current; if (chooseMatch) setProfile(undefined); setChoices([]); setError(undefined); setBusy(true); setMatchId(undefined);
    let stopWatching: (() => void) | undefined;
    let foundSharedImage = false;
    const stillHere = () => current === generation.current && scope === artworkScope() && epoch === musicMetadataGeneration();
    void (async () => {
      const shared = chooseMatch ? undefined : await sharedArtistProfile(artistId, name, verifiedMusicBrainzId);
      if (!stillHere()) return;
      if (scope && !chooseMatch && !shared?.image) {
        stopWatching = watchForArtwork(AppState, async () => {
          if (!stillHere()) return true;
          const updated = await sharedArtistProfile(artistId, name, verifiedMusicBrainzId, true);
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
  }, [artistId, name, albumKey, verifiedMusicBrainzId, retry, scope, epoch, chooseMatch]);
  const choose = async (choice: ArtistCandidate) => {
    const current = ++generation.current; setBusy(true); setError(undefined);
    try { const value = await artistProfile(choice.id, name, knownAlbums); if (current === generation.current && scope === artworkScope() && epoch === musicMetadataGeneration()) { rememberArtist(artistId, name, choice.id, scope, epoch); setProfile(value); setMatchId(value.id); } }
    catch { if (current === generation.current) setError('This artist profile could not be opened. Try again.'); }
    finally { if (current === generation.current) setBusy(false); }
  };
  return <View style={styles.container}>
    {library ? <ArtistHero name={name} artistId={record?.shared ? artistId : undefined} profile={profile} library={library} /> : null}
    {showAbout ? <>
    <SectionHeading title="About the artist" action={profile ? 'Change match' : undefined} onAction={() => { setChooseMatch(true); setRetry(x => x + 1); }} />
    {busy && !profile ? <SkeletonGroup label="Loading artist information" style={{gap:8}}>
      <SkeletonBlock style={{height:14,width:'94%'}} /><SkeletonBlock style={{height:14,width:'88%'}} /><SkeletonBlock style={{height:14,width:'61%'}} />
    </SkeletonGroup> : null}
    {profile ? <ProfileBody profile={profile} details={profile.artistDetails ?? (extra?.key === identityKey && extra.id === profile.id ? extra.details : undefined)}
      showImage={!library} artistId={record?.shared ? artistId : undefined} /> : !busy && !error ? <><Label tone="secondary">{choices.length ? 'Choose the artist in your library. Names can belong to more than one performer.' : 'No reliable artist match is available yet.'}</Label>{choices.map(choice => <Pressable accessibilityRole="button" accessibilityLabel={`Choose ${choice.name}, ${choice.detail}`} disabled={busy} key={choice.id} onPress={() => void choose(choice)} style={[styles.choice, { borderBottomColor: colors.border }]}><Label style={styles.name}>{choice.name}</Label>{choice.detail ? <Label tone="secondary">{choice.detail}</Label> : null}</Pressable>)}</> : null}
    {error ? <Notice message={error} action={() => setRetry(x => x + 1)} actionLabel="Try again" /> : null}
    {profile && matchId && knownAlbums[0] ? <ReleaseProfile artistMusicBrainzId={matchId} title={knownAlbums[0]} artistName={name} /> : null}
    </> : null}
  </View>;
}

function ArtistHero({ name, artistId, profile, library }: { name: string; artistId?: string; profile?: MusicProfile; library: ArtistLibraryView }) {
  const { colors } = useCadenceTheme(), { width, fontScale } = useWindowDimensions();
  const portrait = useProfileImage(profile, true, artistId);
  const compact = width / fontScale < 350;
  const wide = width / fontScale >= 600;
  const edge = compact ? 80 : Math.min(150, Math.round(width * .25));
  const banner = !!portrait.uri && !wide;
  // Keep provider tag lists out of the persistent header. Full fields live in About.
  const place = ['Origin', 'Birthplace', 'Country of origin', 'Area']
    .map(label => profile?.artistDetails?.find(field => field.label === label)?.value)
    .find(value => value?.trim())?.split(' · ')[0]?.trim();
  const openSource = () => { if (profile?.image) void Linking.openURL(profile.image.credit.url).catch(() => undefined); };
  return <View style={styles.hero}>
    <View style={[styles.heroHeading, (banner || compact) && styles.stacked]}>
      {portrait.uri && profile?.image ? <Pressable accessibilityRole="link" accessibilityLabel={'View full image of ' + name} onPress={openSource}
        style={[styles.portrait, banner ? { alignSelf: 'stretch', aspectRatio: Math.max(1.6, Math.min(profile.image.aspectRatio || 1.8, 2.4)) } : { width: edge, height: edge }]}>
        <Image key={portrait.uri} source={{ uri: portrait.uri }} style={StyleSheet.absoluteFill} onLoad={portrait.onLoad} onError={portrait.onError} resizeMode="cover" />
      </Pressable> : <Artwork title={name} size={edge} />}
      <View style={styles.heroCopy}><Title style={styles.artistTitle}>{name}</Title>
        {place ? <Label tone="secondary" numberOfLines={1}>{place}</Label> : null}
        <Label tone="accent" style={styles.name}
          accessibilityActions={library.onRefresh ? [{name:'refresh',label:'Refresh library'}] : undefined}
          onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') library.onRefresh?.(); }}>{library.counts}</Label></View>
    </View>
    {portrait.loaded && profile?.image ? <ArtworkAttribution credit={profile.image.credit} /> : null}
    <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10 }}>
      <ActionButton label="Play artist" icon="play" disabled={!library.onPlay} onPress={() => library.onPlay?.()} style={!compact && { flex: 1 }} />
      {library.onShuffle ? <ActionButton label="Shuffle" accessibilityLabel="Shuffle artist tracks" icon="shuffle" secondary onPress={library.onShuffle} style={!compact && { flex: 1 }} /> : null}
    </View>
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
      {(['Tracks', 'Albums', 'About'] as const).map(tab => {
        const active = tab === library.tab;
        return <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={tab === 'Albums' ? 'Browse this artist’s albums' : tab} accessibilityState={{ selected: active }}
          onPress={() => library.selectTab(tab)}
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
  const key = JSON.stringify([scope,epoch,albumId,title,artist]);
  const profile = record?.key === key ? record.profile : undefined, cover = image?.key === key ? image : undefined;
  const setProfile = (value: MusicProfile | undefined) => setRecord(value && { key, profile: value });
  const setCover = (value: { uri: string; credit?: ArtworkCredit } | undefined) => setImage(value && { key, ...value });
  useEffect(() => {
    let active = true;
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
    void (async () => {
      const stored = await sharedAlbumProfile(albumId);
      if (!active || scope !== artworkScope() || epoch !== musicMetadataGeneration()) return;
      if (stored) { setProfile(stored); return; }
      const match = await artistMatch(`album:${albumId}`, artist, [title]);
      if (!match.selected || !active || scope !== artworkScope() || epoch !== musicMetadataGeneration()) return;
      const result = await releaseProfile(title, match.selected.id, artist);
      if (active && scope === artworkScope() && epoch === musicMetadataGeneration()) {
        setProfile(result);
        if (result && scope && !hasEmbeddedArtwork && !await local) {
          const uri = await rememberReleaseCover(result, scope, artist, title);
          if (uri && active && !foundProtected && scope === artworkScope() && epoch === musicMetadataGeneration()) setCover({ uri, credit: result.image?.credit });
        }
      }
    })().catch(() => undefined);
    return () => { active = false; stopWatching?.(); };
  }, [albumId, title, artist, scope, epoch, hasEmbeddedArtwork]);
  return <View style={styles.container}><Artwork uri={cover?.uri} kind="albums" entityId={albumId} title={title} size={size} />
    {cover?.credit ? <ArtworkAttribution credit={cover.credit} /> : null}
    {profile ? <><SectionHeading title="About this release" /><ProfileBody profile={profile} showImage={false} /></> : null}</View>;
}
export function DiscoveryArtwork({ id, title, size = 60 }: { id?: string; title: string; size?: number }) {
  const [cover, setCover] = useState<{ id: string; uri: string }>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    const epoch = musicMetadataGeneration();
    void discoveryCover(id).then(uri => { if (active && uri && epoch === musicMetadataGeneration()) setCover({ id, uri }); }).catch(() => undefined);
    return () => { active = false; };
  }, [id]);
  return <Artwork title={title} size={size} uri={cover && cover.id === id ? cover.uri : undefined} />;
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
  return <MetadataCredits title="Image credit" entries={[{ role: 'Image', credit }]} />;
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
type Fact = { label: string; value: string };

function ArtistFacts({ details }: { details: Fact[] }) {
  const { colors } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const [expanded, setExpanded] = useState<string[]>([]);
  const order = ['Origin', 'Birthplace', 'Formed', 'Born', 'Genres', 'Occupations', 'Members', 'Groups'];
  const rank = (label: string) => order.includes(label) ? order.indexOf(label) : order.length;
  const sorted = details.slice().sort((a, b) => rank(a.label) - rank(b.label));
  return <View style={styles.details}><SectionHeading title="Artist details" />
    {sorted.map(({label, value}, index) => {
      const key = label + index;
      const people = label === 'Groups' || label === 'Members';
      const values = value.split(people ? '\n' : ' · ').map(entry => entry.trim()).filter(Boolean);
      const seen = new Set<string>();
      const unique = values.filter(entry => {
        const folded = entry.toLowerCase();
        if (seen.has(folded)) return false;
        seen.add(folded);
        return true;
      });
      const count = people ? 3 : 4;
      const open = expanded.includes(key);
      const shown = open ? unique : unique.slice(0, count);
      const stacked = width / fontScale < 420 || people || unique.length > 2;
      return <View key={key} style={[styles.detailRow, { borderColor: colors.border }, stacked && styles.detailStacked]}>
        <Label tone="secondary" style={styles.detailLabel}>{label}</Label>
        <View style={styles.factValue}>
          <Label style={styles.detailValue}>{shown.join(people ? '\n' : ', ')}</Label>
          {unique.length > count ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
            accessibilityLabel={(open ? 'Show fewer ' : 'Show all ') + label.toLowerCase()}
            onPress={() => setExpanded(current => current.includes(key) ? current.filter(id => id !== key) : [...current, key])}
            style={styles.inlineAction}>
            <Label tone="accent">{open ? 'Show less' : 'Show all ' + unique.length}</Label>
          </Pressable> : null}
        </View>
      </View>;
    })}
  </View>;
}

function ProfileBody({ profile, details, showImage = true, artistId }: { profile: MusicProfile; details?: MusicProfile['artistDetails']; showImage?: boolean; artistId?: string }) {
  const { colors } = useCadenceTheme();
  const { width, fontScale } = useWindowDimensions();
  const portrait = useProfileImage(profile, showImage, artistId), uri = portrait.uri;
  const [expandedId, setExpandedId] = useState<string>(), [size, setSize] = useState<{ uri: string; ratio: number }>();
  const expanded = expandedId === profile.id;
  const lead = profile.description ? biographyLead(profile.description) : undefined;
  const values = new Set(details?.flatMap(field => field.value.split(' · ')));
  const otherFacts = profile.facts?.split(' · ').filter(value => !values.has(value)).join(' · ');
  const extra = additionalFields(profile, [profile.facts ?? '', ...(details ?? []).map(field => field.value)]);
  const open = (url: string) => { void Linking.openURL(url).catch(() => undefined); };
  return <View style={styles.body}>
    {uri && profile.image ? <>
      <Pressable accessibilityRole="link" accessibilityLabel={'View full image of ' + profile.title} onPress={() => open(profile.image!.credit.url)}>
        <Image key={uri} source={{ uri }} style={[styles.image, { aspectRatio: size?.uri === uri ? size.ratio : profile.image.aspectRatio || 1.7 }]} resizeMode="contain" onError={portrait.onError}
          onLoad={({ nativeEvent: { source } }) => { portrait.onLoad(); if (source.width > 0 && source.height > 0) setSize({ uri, ratio: source.width / source.height }); }} />
      </Pressable>
      {portrait.loaded ? <ArtworkAttribution credit={profile.image.credit} /> : null}
    </> : null}
    {otherFacts ? <Label tone="secondary" style={styles.summary}>{otherFacts}</Label> : null}
    {profile.description ? <><Label style={styles.biography}>{expanded ? profile.description : lead}</Label>
      {lead !== profile.description ? <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpandedId(expanded ? undefined : profile.id)} style={styles.inlineAction}><Label tone="accent">{expanded ? 'Show less' : 'Read more'}</Label></Pressable> : null}</> : null}
    {details?.length ? <ArtistFacts key={profile.id} details={details} /> : null}
    {!!extra.length && <View style={styles.details}>
      {extra.map(field => <View key={field.key} style={[styles.detailRow, { borderColor: colors.border }, width / fontScale < 395 && styles.detailStacked]}>
        <Label tone="secondary" style={styles.detailLabel}>{field.label}</Label><Label style={styles.detailValue}>{field.value}</Label>
      </View>)}
    </View>}
    <MetadataCredits key={profile.id} entries={[{ role: 'Catalog details', credit: profile.source },
      ...(profile.description && profile.descriptionCredit ? [{ role: 'Description', credit: profile.descriptionCredit }] : []),
      ...extraCredits(profile, [profile.source.url, profile.descriptionCredit?.url])]} />
  </View>;
}
const styles = StyleSheet.create({
  container: { gap: 10, marginBottom: 24 }, body: { gap: 8 }, image: { width: '100%', maxHeight: 300, borderRadius: 14 },
  hero: { gap: 12 }, heroHeading: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' }, portrait: { overflow: 'hidden', borderRadius: 14 },
  heroCopy: { flexShrink: 1, maxWidth: '100%', gap: 5 }, artistTitle: { fontSize: 32, lineHeight: 39, letterSpacing: -.7 },
  name: { fontWeight: '600' }, summary: { fontSize: 15, lineHeight: 22 }, biography: { fontSize: 16, lineHeight: 25, maxWidth: 680 },
  details: { marginTop: 8 }, detailRow: { gap: 12, flexDirection: 'row', paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  factValue: { flexShrink: 1 }, detailStacked: { flexDirection: 'column', gap: 2 }, detailLabel: { minWidth: 120, fontSize: 14, lineHeight: 21 },
  detailValue: { flexShrink: 1, lineHeight: 24 }, choice: { minHeight: 64, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 3 },
  inlineAction: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' }, release: { marginTop: 20 },
});
