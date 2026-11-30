import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { fetch } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';
import { directoryCoverUrl } from '../discovery/public-podcasts';
import { publicBytes, type PublicFetch } from '../metadata/transport';
import { safeRaster } from '../metadata/raster';
import { Icon } from './Icons';
import { useCadenceTheme } from './theme';

type Thumbnail = { url: string; id: number };
const pending = new Map<string, Promise<string | undefined>>();

async function thumbnail({ url, id }: Thumbnail, kind: 'music' | 'podcast') {
  if (!directoryCoverUrl(url) || !Number.isSafeInteger(id) || id <= 0) return;
  const directory = new Directory(Paths.cache, kind + '-directory-covers');
  directory.create({ intermediates: true, idempotent: true });
  const file = new File(directory, id + '.cover');
  if (file.exists && Date.now() - (file.modificationTime ?? 0) < 86400000) return file.uri;
  const bytes = await publicBytes(fetch as PublicFetch, url, true);
  if (!safeRaster(bytes)) return;
  file.write(bytes);
  const entries = directory.list().filter((entry): entry is File => entry instanceof File);
  entries.sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
  for (const expired of entries.slice(32)) expired.delete();
  return file.uri;
}

export function DirectoryCover({ artwork, kind = 'podcast', size = 68 }: { artwork?: Thumbnail; kind?: 'music' | 'podcast'; size?: number }) {
  const { colors, reducedMotion } = useCadenceTheme();
  const [cover, setCover] = useState<{ key: string; uri: string }>();
  const url = artwork?.url, id = artwork?.id;
  useEffect(() => {
    if (!url || !id) return;
    let visible = true;
    const key = kind + ':' + url;
    let request = pending.get(key);
    if (!request) {
      request = thumbnail({ url, id }, kind).finally(() => pending.delete(key));
      pending.set(key, request);
    }
    void request.then(uri => { if (visible && uri) setCover({ key: url, uri }); }).catch(() => {});
    return () => { visible = false; };
  }, [id, url, kind]);
  const frame = [styles.thumb, { width: size, height: size }];
  return cover && cover.key === url
    ? <Image accessible={false} source={{ uri: cover.uri }} style={frame} fadeDuration={reducedMotion ? 0 : 120} onError={() => setCover(undefined)} />
    : <View accessible={false} style={[frame, { backgroundColor: colors.soft }]}><Icon name={kind} color={colors.accent} size={26} /></View>;
}

const styles = StyleSheet.create({ thumb: { width: 68, height: 68, borderRadius: 10, alignItems: 'center', justifyContent: 'center' } });
