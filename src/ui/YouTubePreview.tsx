import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { WebView } from 'react-native-webview';
import { youtubePreviewDocument, youtubeWatchUrl } from '../music-requests/youtube';
import { preparePreviewAudio } from '../music-requests/preview-player';
import { playback } from '../playback';
import { ActionButton, Label } from './components';

export function YouTubePreview({
  videoId,
  onSource,
}: {
  videoId: string;
  onSource?(title: string, author: string): void;
}) {
  const [width, setWidth] = useState(0),
    [visible, setVisible] = useState(true);
  const [failed, setFailed] = useState(false),
    [linkError, setLinkError] = useState(false);
  const packageName =
    Platform.OS === 'android'
      ? Constants.expoConfig?.android?.package
      : Constants.expoConfig?.ios?.bundleIdentifier;
  const doc = useMemo(() => youtubePreviewDocument(videoId, packageName), [videoId, packageName]);
  const audio = useRef<ReturnType<typeof preparePreviewAudio> | undefined>(undefined);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setVisible(false);
    });
    return () => {
      subscription.remove();
      audio.current?.unsubscribe();
    };
  }, []);
  function startAudio() {
    if (audio.current) return;
    const session = preparePreviewAudio(playback, () => setVisible(false));
    audio.current = session;
    void session.ready.catch(() => setVisible(false));
  }
  useEffect(() => {
    if (!visible) {
      audio.current?.unsubscribe();
      audio.current = undefined;
    }
  }, [visible]);
  function openVideo() {
    setLinkError(false);
    void Linking.openURL(youtubeWatchUrl(videoId)).catch(() => setLinkError(true));
  }
  return (
    <View style={{ gap: 8 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {doc && width >= 200 && visible ? (
        <View style={{ height: Math.max(200, Math.round((width * 9) / 16)), backgroundColor: '#000' }}>
          <WebView
            source={doc.source}
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={({ url }) =>
              url === 'about:blank' || url === doc.source.baseUrl || url.split('?')[0] === doc.embed
            }
            onOpenWindow={({ nativeEvent }) => {
              if (nativeEvent.targetUrl === youtubeWatchUrl(videoId)) openVideo();
            }}
            sharedCookiesEnabled={false}
            allowFileAccess={false}
            allowUniversalAccessFromFileURLs={false}
            allowFileAccessFromFileURLs={false}
            geolocationEnabled={false}
            mixedContentMode="never"
            javaScriptCanOpenWindowsAutomatically={false}
            onMessage={({ nativeEvent }) => {
              if (nativeEvent.data === 'unavailable') setFailed(true);
              if (nativeEvent.data === 'playing') {
                setFailed(false);
                startAudio();
              }
              if (nativeEvent.data.startsWith('{') && nativeEvent.data.length <= 2048) {
                try {
                  const info = JSON.parse(nativeEvent.data);
                  if (
                    info.id === videoId &&
                    typeof info.title === 'string' &&
                    typeof info.author === 'string'
                  )
                    onSource?.(info.title, info.author);
                } catch {
                  /* Ignore an incomplete guest message. */
                }
              }
            }}
            onError={() => setFailed(true)}
            onRenderProcessGone={() => {
              setFailed(true);
              setVisible(false);
            }}
            onContentProcessDidTerminate={() => {
              setFailed(true);
              setVisible(false);
            }}
          />
        </View>
      ) : null}
      {!visible && doc && width >= 200 && (
        <ActionButton
          secondary
          label="Show video player"
          onPress={() => {
            setFailed(false);
            setVisible(true);
          }}
        />
      )}
      {failed && (
        <Label tone="secondary">This video couldn’t play here. You can open it on YouTube.</Label>
      )}
      {(failed || !doc || (width > 0 && width < 200)) && (
        <ActionButton secondary label="Open on YouTube" onPress={openVideo} />
      )}
      {linkError && <Label tone="error">The YouTube link couldn’t open on this device.</Label>}
    </View>
  );
}
