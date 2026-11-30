/** Bundled publisher metadata, checked 2026-11-20. No request is made to browse it.
 * Feed/transport evidence and maintenance limits: ./README.md.
 */
export type PodcastChoice = Readonly<{ title: string; publisher: string; feedUrl: string; appleUrl?: string; artwork?: { id: number; url: string } }>;
export const podcastCategories = ['All', 'Science', 'News', 'Business', 'Culture'] as const;
export type PodcastCategory = typeof podcastCategories[number];
export type StarterPodcast = PodcastChoice & Readonly<{
  id: string; category: Exclude<PodcastCategory, 'All'>; description: string; publisherUrl: string;
}>;

const roganFeed = 'https://feeds.megaphone.fm/GLT1412515089';
export const defaultPodcast: StarterPodcast = Object.freeze({
  id: 'joe-rogan-experience', title: 'The Joe Rogan Experience', publisher: 'Joe Rogan', category: 'Culture',
  description: 'Long-form conversations with comedians, scientists, athletes and other guests.',
  publisherUrl: 'https://www.joerogan.com/', feedUrl: roganFeed + '?limit=40',
  appleUrl: 'https://podcasts.apple.com/us/podcast/the-joe-rogan-experience/id360084272',
});

/** Apple lists the complete archive; Megaphone also publishes a rolling 40-episode feed that fits Cadence. */
export function directoryChoice(choice: PodcastChoice): PodcastChoice {
  return choice.feedUrl === roganFeed || choice.feedUrl === defaultPodcast.feedUrl ? defaultPodcast : choice;
}

export const starterPodcasts: readonly StarterPodcast[] = Object.freeze([
  defaultPodcast,
  { id: 'nasa-houston', title: 'Houston We Have a Podcast', publisher: 'NASA', category: 'Science',
    description: 'Astronauts, engineers and scientists on human spaceflight.',
    feedUrl: 'https://www.nasa.gov/feeds/podcasts/houston-we-have-a-podcast',
    publisherUrl: 'https://www.nasa.gov/podcasts/houston-we-have-a-podcast/',
    appleUrl: 'https://podcasts.apple.com/us/podcast/houston-we-have-a-podcast/id1262594123' },
  { id: 'npr-indicator', title: 'The Indicator from Planet Money', publisher: 'NPR', category: 'Business',
    description: 'Short conversations about work, business and the economy.',
    feedUrl: 'https://feeds.npr.org/510325/podcast.xml',
    publisherUrl: 'https://www.npr.org/podcasts/510325/the-indicator-from-planet-money' },
  { id: 'pbs-brief', title: 'Brief But Spectacular', publisher: 'PBS News Hour', category: 'Culture',
    description: 'People share personal perspectives on their lives and work.',
    feedUrl: 'https://www.pbs.org/newshour/feeds/rss/podcasts/brief-but-spectacular',
    publisherUrl: 'https://www.pbs.org/newshour/podcasts',
    appleUrl: 'https://podcasts.apple.com/us/podcast/brief-but-spectacular/id1259975133' },
  { id: 'npr-up-first', title: 'Up First', publisher: 'NPR', category: 'News',
    description: 'A concise look at the major news stories of the day.',
    feedUrl: 'https://feeds.npr.org/510318/podcast.xml',
    publisherUrl: 'https://www.npr.org/podcasts/510318/up-first' },
  { id: 'nasa-curious', title: "NASA’s Curious Universe", publisher: 'NASA', category: 'Science',
    description: 'Explore NASA discoveries, missions and the people behind them.',
    feedUrl: 'https://www.nasa.gov/feeds/podcasts/curious-universe',
    publisherUrl: 'https://www.nasa.gov/podcasts/curious-universe/',
    appleUrl: 'https://podcasts.apple.com/us/podcast/nasas-curious-universe/id1505624059' },
  { id: 'marketplace', title: 'Marketplace', publisher: 'Marketplace', category: 'Business',
    description: 'Business and economic reporting through everyday experiences.',
    feedUrl: 'https://feeds.publicradio.org/public_feeds/marketplace',
    publisherUrl: 'https://www.marketplace.org/shows/marketplace/',
    appleUrl: 'https://podcasts.apple.com/us/podcast/marketplace/id201853034' },
  { id: 'pbs-news', title: 'PBS News Hour', publisher: 'PBS', category: 'News',
    description: 'The full news broadcast, including reporting and interviews.',
    feedUrl: 'https://www.pbs.org/newshour/feeds/rss/podcasts/show',
    publisherUrl: 'https://www.pbs.org/newshour/podcasts',
    appleUrl: 'https://podcasts.apple.com/us/podcast/pbs-newshour-full-show/id394432287' },
  { id: 'make-me-smart', title: 'Make Me Smart', publisher: 'Marketplace', category: 'Culture',
    description: 'Conversations connecting the economy, technology and culture.',
    feedUrl: 'https://feeds.publicradio.org/public_feeds/make-me-smart',
    publisherUrl: 'https://www.marketplace.org/shows/make-me-smart/',
    appleUrl: 'https://podcasts.apple.com/us/podcast/make-me-smart/id1181589165' },
].map(entry => Object.freeze(entry)) as StarterPodcast[]);

const normalized = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en-US');
export function filterStarterPodcasts(query: string, category: PodcastCategory = 'All'): readonly StarterPodcast[] {
  const terms = normalized(query.trim()).split(/\s+/).filter(Boolean);
  return starterPodcasts.filter(entry => (category === 'All' || entry.category === category) &&
    terms.every(term => normalized(`${entry.title} ${entry.publisher} ${entry.description} ${entry.category}`).includes(term)));
}

/** Even provider results must not open arbitrary external schemes/hosts. */
export function applePodcastPreview(value: string | undefined): string | undefined {
  if (!value || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'podcasts.apple.com' || url.port || url.username || url.password || url.hash ||
      !/^\/(?:[a-z]{2}\/)?podcast\/[^/]+\/id\d+\/?$/.test(url.pathname)) return undefined;
    return url.href;
  } catch { return undefined; }
}
