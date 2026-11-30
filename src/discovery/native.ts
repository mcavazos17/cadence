import { fetch } from 'expo/fetch';
import { searchDirectory } from './public-podcasts';

export function searchPublicPodcasts(term: string, signal?: AbortSignal) {
  return searchDirectory(fetch as unknown as Parameters<typeof searchDirectory>[0], term, signal);
}
