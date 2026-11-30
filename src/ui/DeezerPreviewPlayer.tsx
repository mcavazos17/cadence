import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { deezerTrackUrl, previewEmbedUrl, preparePreviewAudio } from '../music-requests/preview-player';
import type { SampleTrack } from '../music-requests/previews';
import { playback } from '../playback';
import { ActionButton, Label } from './components';
import { useCadenceTheme } from './theme';

// The guest player may keep its browser audio running while Android defers React layout.
// Pause the media in this guest document on both browser and native lifecycle events.
const pauseGuestMedia = "document.querySelectorAll('audio,video').forEach(function(media){media.pause();});true;";
const observeGuestVisibility = "(function(){function pause(){" + pauseGuestMedia +
  "}document.addEventListener('visibilitychange',function(){if(document.hidden)pause();});window.addEventListener('pagehide',pause);})();true;";

/** The official Deezer widget owns the sample while Cadence retains the library queue and position. */
export function DeezerPreviewPlayer({ song, onClose }: { song: SampleTrack; onClose: () => void }) {
  const { colors, appearance } = useCadenceTheme();
  const source = previewEmbedUrl(song, appearance);
  const [phase, setPhase] = useState<'preparing' | 'loading' | 'ready' | 'failed' | 'interrupted'>('preparing');
  const [linkError, setLinkError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(false);
  const guest = useRef<WebView<object>>(null);
  useEffect(() => {
    const pause = () => guest.current?.injectJavaScript(pauseGuestMedia);
    const change = AppState.addEventListener('change', value => { if (value === 'background') pause(); });
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', pause) : undefined;
    return () => { change.remove(); blur?.remove(); };
  }, []);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    const { ready, unsubscribe } = preparePreviewAudio(playback, () => { if (active) setPhase('interrupted'); });
    void ready.then(() => {
      if (active) setPhase(current => current === 'preparing' ? 'loading' : current);
    }).catch(() => { if (active) setPhase('failed'); });
    return () => { active = false; mounted.current = false; unsubscribe(); };
  }, [onClose, attempt]);
  useEffect(() => {
    if (phase !== 'loading') return;
    const timer = setTimeout(() => setPhase('failed'), 18000);
    return () => clearTimeout(timer);
  }, [phase]);
  function external() {
    setLinkError(false);
    void Linking.openURL(deezerTrackUrl(song)).then(onClose).catch(() => { if (mounted.current) setLinkError(true); });
  }
  return <View style={styles.section}>
        {phase === 'failed' || phase === 'interrupted' ? <><Label tone="secondary" accessibilityLiveRegion="polite">{phase === 'interrupted' ? 'Your library player resumed.' : 'The song preview couldn’t load.'}</Label>
          <ActionButton secondary label={phase === 'interrupted' ? 'Resume preview' : 'Retry player'} onPress={() => { setPhase('preparing'); setAttempt(n => n + 1); }} /></>
          : <View style={styles.player}>
            {phase !== 'preparing' ? <WebView<object> ref={guest} injectedJavaScript={observeGuestVisibility} source={{ uri: source }} style={{ backgroundColor: colors.background }}
              accessibilityLabel={`Deezer preview for ${song.title}`} allowsInlineMediaPlayback mediaPlaybackRequiresUserAction
              incognito={Platform.OS === 'ios'} cacheEnabled={false} cacheMode="LOAD_NO_CACHE" saveFormDataDisabled
              sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
              allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
              geolocationEnabled={false} mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false}
              // Handle *all* proposed URLs here; the library otherwise opens off-whitelist schemes through the OS.
              originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === source}
              onOpenWindow={event => { if (event.nativeEvent.targetUrl.startsWith('https://www.deezer.com/')) external(); }}
              onLoad={() => { if (mounted.current) setPhase('ready'); }}
              onError={() => setPhase('failed')} onHttpError={event => { if (event.nativeEvent.url === source) setPhase('failed'); }}
              onContentProcessDidTerminate={() => setPhase('failed')} onRenderProcessGone={() => setPhase('failed')} /> : null}
            {phase !== 'ready' ? <View pointerEvents="none" style={styles.loading}>
              <ActivityIndicator color={colors.accent} accessibilityLabel="Loading Deezer preview" />
            </View> : null}
          </View>}
        <ActionButton secondary label="Open in Deezer" onPress={external} />
        {linkError ? <Label tone="error" accessibilityLiveRegion="polite">The song page couldn’t open. Check your browser and try again.</Label> : null}
  </View>;
}
const styles = StyleSheet.create({
  section: { gap: 10 }, player: { height: 200, width: '100%', overflow: 'hidden' },
  loading: { ...StyleSheet.absoluteFill, justifyContent: 'center' },
});
