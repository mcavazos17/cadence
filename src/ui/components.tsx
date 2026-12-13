import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, Image, PixelRatio, Platform, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './Icons';
import { MotionPressable } from './Motion';
import { useCadenceTheme } from './theme';
import { artworkScope, cachedAlbumArtwork, cachedArtwork, fetchArtwork, knownTrackAlbum, subscribeTrackAlbums } from '../artwork/cache';
import { watchForArtwork } from '../artwork/retry';
import { subscribeVerifiedCovers, verifiedCoverRevision } from '../metadata/cover-events';

export const terminalFace = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
const sleeveColors = ['#234B52', '#424565', '#683D47', '#505536', '#644B35', '#37506B'];

export function Label({ children, tone = 'primary', style, ...props }: TextProps & { tone?: 'primary' | 'secondary' | 'accent' | 'error' }) {
  const { colors, cyberpunk } = useCadenceTheme();
  const color = tone === 'secondary' ? colors.secondary : tone === 'accent' ? colors.accent : tone === 'error' ? colors.error : colors.text;
  return <Text allowFontScaling {...props} style={[styles.label, { color }, style,
    cyberpunk && props.accessibilityRole === 'header' && styles.cyberTitle]}>{children}</Text>;
}

export function Title({ children, style, masthead }: React.PropsWithChildren<{ style?: StyleProp<TextStyle>; masthead?: boolean }>) {
  const { colors, cyberpunk } = useCadenceTheme();
  return <Text accessibilityRole="header" allowFontScaling accessibilityLabel={masthead && typeof children==='string' ? children : undefined}
    style={[styles.title, { color: colors.text }, style, cyberpunk && styles.cyberTitle]}>
    {cyberpunk && masthead && <Text style={{color:colors.accent,fontWeight:'900',letterSpacing:-1}}>// </Text>}{children}
  </Text>;
}

export function ActionButton({ label, accessibilityLabel = label, onPress, disabled = false, busy = false, secondary = false, icon, style }: {
  label: string; accessibilityLabel?: string; onPress: () => void; disabled?: boolean; busy?: boolean; secondary?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
}) {
  const { colors, material } = useCadenceTheme();
  const color = secondary ? colors.text : colors.onAccent;
  return <MotionPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={onPress}
    style={[styles.button, secondary ? material.pill : material.selectedPill, { opacity: disabled || busy ? .55 : 1 }, style]}>
    {busy ? <ActivityIndicator color={color} accessibilityLabel="Working" /> : icon ? <Icon name={icon} color={color} size={20} /> : null}
    <Text allowFontScaling style={[styles.buttonText, { color }]}>{label}</Text>
  </MotionPressable>;
}

export function IconButton({ name, label, onPress, disabled = false, active = false, size = 24, style }: {
  name: IconName; label: string; onPress: () => void; disabled?: boolean; active?: boolean; size?: number; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useCadenceTheme();
  return <MotionPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} onPress={onPress} disabled={disabled}
    style={[styles.iconButton, { backgroundColor: active ? colors.soft : 'transparent', opacity: disabled ? .4 : 1 }, style]}>
    <Icon name={name} color={active ? colors.accent : colors.text} size={size} />
  </MotionPressable>;
}

export function Artwork({ uri, entityId, kind = 'tracks', mediaKind = 'music', size = 56, title, style, release, visibleAlbum, cacheOnly, albumTrackId, albumId, onDisplay, fit = 'cover' }: {
  uri?: string; entityId?: string; kind?: 'tracks' | 'albums' | 'artists' | 'books' | 'podcast-feeds' | 'podcast-episodes'; mediaKind?: 'music' | 'audiobook' | 'podcast'; size?: number; title: string; style?: StyleProp<ViewStyle>
  release?: { artist: string; title: string };
  visibleAlbum?: boolean; cacheOnly?: boolean;
  albumTrackId?: string; albumId?: string;
  fit?: 'cover' | 'contain'; onDisplay?: (localUri?: string) => void;
}) {
  const { colors, reducedMotion } = useCadenceTheme();
  const [cover, setCover] = useState<{ key: string; uri: string }>();
  const scope = artworkScope();
  const resolvedAlbum = useSyncExternalStore(subscribeTrackAlbums, () => knownTrackAlbum(scope, albumTrackId));
  const fallbackAlbum = mediaKind === 'music' && kind === 'tracks' && albumTrackId === entityId ? resolvedAlbum ?? albumId : undefined;
  const pixels = PixelRatio.getPixelSizeForLayoutSize(size);
  const edge = pixels <= 128 ? 128 : pixels <= 320 ? 320 : 640;
  const key = JSON.stringify([scope, kind, entityId, edge, fallbackAlbum]);
  const [firstFailure, setFirstFailure] = useState<{ key: string; uri: string }>();
  const [retry, setRetry] = useState<{ key: string; uri: string }>();
  const [failures, setFailures] = useState<{ key: string; uris: string[] }>();
  const rejected = failures?.key === key ? failures.uris : undefined;
  const hasWarmCover = !!cacheOnly && cover?.key === key;
  const revision = useSyncExternalStore(subscribeVerifiedCovers, verifiedCoverRevision);
  useEffect(() => {
    if (uri || !scope || !entityId || hasWarmCover) return;
    let mounted = true;
    const update = (path?: string) => {
      if (mounted && scope === artworkScope() && path && !rejected?.includes(path)) {
        setCover(previous => previous?.key === key && previous.uri === path ? previous : { key, uri: path });
      }
    };
    // Prepare already-downloaded covers while the local Search pane is parked.
    // A miss leaves the sleeve in place until this pane becomes visible.
    if (cacheOnly) {
      const loadCached = async () => {
        const path = cachedArtwork(scope, kind, entityId, edge);
        if (path) update(path);
        else if (mediaKind === 'music' && release?.artist && release.title) {
          const metadata = await import('../metadata/native');
          if (mounted) update(metadata.verifiedReleaseCover(scope, release.artist, release.title));
        }
      };
      const idle = requestIdleCallback(() => { void loadCached().catch(() => undefined); });
      return () => { mounted = false; cancelIdleCallback(idle); };
    }
    if (visibleAlbum === false) return;
    const load = async () => {
      const cachedAlbum = fallbackAlbum && cachedAlbumArtwork(scope, fallbackAlbum, edge);
      update(cachedAlbum);
      const track = await fetchArtwork(scope, kind, entityId, edge);
      if (!mounted || scope !== artworkScope()) return true;
      let display = track && !rejected?.includes(track) ? track : undefined;
      if (!display && fallbackAlbum) display = cachedAlbum || await fetchArtwork(scope, 'albums', fallbackAlbum, edge);
      if (!display && mediaKind === 'music' && release?.artist && release.title) {
        const metadata = await import('../metadata/native');
        display = metadata.verifiedReleaseCover(scope, release.artist, release.title);
      }
      update(display);
      return !!track;
    };
    const stop = visibleAlbum ? watchForArtwork(AppState, load) : undefined;
    if (!stop) void load().catch(() => undefined);
    return () => { mounted = false; stop?.(); };
  }, [scope, kind, entityId, edge, key, uri, mediaKind, release?.artist, release?.title, revision, visibleAlbum, cacheOnly, hasWarmCover, fallbackAlbum, rejected]);
  const localUri = uri && /^(file|content):\/\//i.test(uri) ? uri : cover?.key === key ? cover.uri : undefined;
  const failed = !!localUri && rejected?.includes(localUri);
  useEffect(() => { onDisplay?.(failed ? undefined : localUri); }, [onDisplay, failed, localUri]);
  const retrying = !!localUri && retry?.key === key && retry.uri === localUri;
  useEffect(() => {
    if (!firstFailure || firstFailure.key !== key || firstFailure.uri !== localUri) return;
    const timer = setTimeout(() => setRetry(firstFailure), 450);
    return () => clearTimeout(timer);
  }, [firstFailure, key, localUri]);
  const decodeFailed = () => {
    if (!localUri) return;
    if (retrying) setFailures({ key, uris: [...(rejected ?? []), localUri] });
    else setFirstFailure({ key, uri: localUri });
  };
  // Consumers supply account-scoped local artwork only; no token-bearing URL
  // or incidental public image request is created by the presentation layer.
  let hash = 0;
  for (const char of title.slice(0, 64)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const matte = fit === 'contain' ? 'transparent' : colors.raised;
  return <View style={[styles.artwork, { width: size, height: size, backgroundColor: localUri && !failed ? matte : sleeveColors[hash % sleeveColors.length] }, style]}>
    {localUri && !failed ? <Image key={localUri + (retrying ? ':retry' : '')} source={{ uri: localUri }} resizeMode={fit} fadeDuration={reducedMotion ? 0 : 140} style={StyleSheet.absoluteFill} onError={decodeFailed} accessible={false} importantForAccessibility="no" />
      : <View style={styles.coverFallback} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {size >= 92 ? <View style={[styles.sleeveRing, { width: size * 1.5, height: size * 1.5, borderRadius: size, top: -size * .65, right: -size * .7, borderWidth: size * .08 }]} /> : null}
        <Icon name={mediaKind === 'audiobook' ? 'book' : mediaKind === 'podcast' ? 'podcast' : 'music'} size={Math.max(18, Math.min(54, size * .32))} color="#F4F8F7" />
      </View>}
  </View>;
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <View style={styles.sectionHeading}><Title style={styles.sectionTitle}>{title}</Title>{action && onAction ? <MotionPressable accessibilityRole="button" accessibilityLabel={`${action}: ${title}`} onPress={onAction} style={styles.sectionAction}><Label tone="accent" style={styles.sectionActionLabel}>{action}</Label></MotionPressable> : null}</View>;
}

export function CollectionLink({ icon, title, detail, onPress }: { icon: IconName; title: string; detail: string; onPress: () => void }) {
  const { colors } = useCadenceTheme();
  return <MotionPressable accessibilityRole="button" accessibilityLabel={`${title}. ${detail}`} onPress={onPress} pressScale={.985} style={[styles.collectionLink, { borderBottomColor: colors.border }]}><View style={[styles.collectionIcon, { backgroundColor: colors.soft }]}><Icon name={icon} color={colors.highlight} size={22} /></View><View style={styles.collectionCopy}><Label style={styles.collectionTitle}>{title}</Label><Label tone="secondary" style={styles.collectionDetail}>{detail}</Label></View><Icon name="chevron" color={colors.secondary} size={18} /></MotionPressable>;
}

export function Notice({ message, error = false, action, actionLabel }: { message: string; error?: boolean; action?: () => void; actionLabel?: string }) {
  const { colors, material } = useCadenceTheme();
  return <View style={[material.panel, styles.notice]} accessibilityLiveRegion={error ? 'polite' : 'none'}>
    <Icon name="info" color={error ? colors.error : colors.accent} size={20} />
    <View style={styles.noticeCopy}>
      <Label tone={error ? 'error' : 'primary'} style={styles.noticeText}>{message}</Label>
      {action && actionLabel ? <MotionPressable accessibilityRole="button" onPress={action} style={styles.noticeAction}><Label tone="accent" style={styles.actionLabel}>{actionLabel}</Label></MotionPressable> : null}
    </View>
  </View>;
}

export function durationLabel(seconds: number | undefined) {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const value = Math.floor(seconds);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}` : `${minutes}:${String(value % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  label: { fontSize: 15, lineHeight: 22 },
  cyberTitle: { fontFamily: Platform.select({android:'sans-serif-condensed',ios:'AvenirNextCondensed-Bold'}),
    textTransform:'uppercase', letterSpacing:.45, fontWeight:'700', fontStyle:'italic' },
  title: { fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -.85 },
  button: { minHeight: 48, borderRadius: 28, borderWidth: 1, paddingVertical: 11, paddingHorizontal: 18, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  buttonText: { flexShrink: 1, fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  iconButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  artwork: { overflow: 'hidden', borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  coverFallback: { alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' },
  sleeveRing: { position: 'absolute', borderColor: 'rgba(255,255,255,0.13)' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }, sectionTitle: { fontSize: 21, lineHeight: 28, letterSpacing: -.3, flex: 1 }, sectionAction: { minHeight: 48, paddingLeft: 8, justifyContent: 'center' }, sectionActionLabel: { fontSize: 13, fontWeight: '600' },
  collectionIcon: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  collectionLink: { minHeight: 72, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 16, borderBottomWidth: StyleSheet.hairlineWidth }, collectionCopy: { flex: 1, minWidth: 0, gap: 3 }, collectionTitle: { fontWeight: '600', fontSize: 16 }, collectionDetail: { fontSize: 13, lineHeight: 19 },
  notice: { padding: 14, borderRadius: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  noticeCopy: { flex: 1 },
  noticeText: { fontSize: 14, lineHeight: 21 },
  noticeAction: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  actionLabel: { fontSize: 14, fontWeight: '600' },
});
