import { metadataId, plain, publicUrl, type Attribution, type MusicProfile } from './provider';
import type { ListeningNotes } from './listening-notes';

export interface ProfileField {
  key: string;
  label: string;
  value: string;
  source: Attribution;
  corroboratedBy?: Attribution[];
}
export interface Enrichment {
  fields?: ProfileField[];
  sources?: Attribution[];
}

const catalogHosts = ['musicbrainz.org', 'www.wikidata.org', 'music.apple.com', 'itunes.apple.com', 'www.deezer.com'];
const creditHosts = [...catalogHosts, 'en.wikipedia.org', 'commons.wikimedia.org', 'coverartarchive.org'];
const licenses = ['creativecommons.org', 'www.creativecommons.org'];
function credit(value: unknown, hosts = creditHosts): Attribution | undefined {
  if (!value || typeof value !== 'object') return;
  const row = value as Partial<Attribution>;
  const url = publicUrl(row.url, hosts);
  const label = plain(row.label, 650);
  if (!url || !label) return;
  return { label, url, license: plain(row.license, 200) || undefined, licenseUrl: publicUrl(row.licenseUrl, licenses) };
}

function enrichment(value: Enrichment): Enrichment {
  const fields: ProfileField[] = [];
  const sources = new Map<string, Attribution>();
  if (Array.isArray(value.sources)) for (const entry of value.sources.slice(0, 15)) {
    const item = credit(entry);
    if (item) sources.set(item.url, item);
  }
  if (Array.isArray(value.fields)) for (const entry of value.fields.slice(0, 40)) {
    const source = credit(entry?.source);
    const key = plain(entry?.key, 80), label = plain(entry?.label, 100), text = plain(entry?.value, 2400);
    if (key && label && text && source && !fields.some(f => f.key === key)) {
      const other = new Map<string, Attribution>();
      if (Array.isArray(entry.corroboratedBy)) for (const raw of entry.corroboratedBy.slice(0, 6)) {
        const match = credit(raw);
        if (match && match.url !== source.url) other.set(match.url, match);
      }
      fields.push({ key, label, value: text, source, ...(other.size ? {corroboratedBy:[...other.values()]} : {}) });
      for (const match of other.values()) sources.set(match.url, match);
      sources.set(source.url, source);
    }
  }
  return { fields, sources: [...sources.values()] };
}

function artistValue(label: unknown, raw: unknown) {
  // Membership credits are separate lines, not an unstructured list of tags.
  if ((label === 'Members' || label === 'Groups') && typeof raw === 'string') {
    return raw.slice(0, 24000).split(/\r?\n/).map(line => plain(line, 1200)).filter(Boolean).join('\n');
  }
  return plain(raw, 24000);
}

export function readProfile(raw: unknown, kind: 'artist' | 'album'): MusicProfile | undefined {
  const row = raw as MusicProfile | undefined;
  if (!row || typeof row.id !== 'string') return;
  const source = credit(row.source, catalogHosts);
  const title = plain(row.title, 500);
  if (!source || !title) return;
  // Only the shared profile can use a provider-scoped catalog ID. Never send
  // these IDs through the manual artist matcher or MusicBrainz lookup path.
  const external = /^(apple|deezer)-(artist|album)-([1-9]\d{0,15})$/.exec(row.id);
  if (external) {
    const origin = external[1] === 'apple' ? 'https://music.apple.com/us' : 'https://www.deezer.com';
    if (external[2] !== kind || source.url !== origin + '/' + kind + '/' + external[3]) return;
  } else if (!metadataId(row.id)) return;
  const descriptionCredit = credit(row.descriptionCredit);
  const description = !row.descriptionCredit || descriptionCredit ? plain(row.description, 5000) : undefined;
  const facts = plain(row.facts, 1400);
  const extra = enrichment(row);
  const artistDetails = kind === 'artist' && Array.isArray(row.artistDetails)
    ? row.artistDetails.slice(0, 40).map(f => ({ label: plain(f?.label, 100), value: artistValue(f?.label, f?.value) }))
      .filter(field => field.label && field.value) : kind === 'artist' && external ? [] : undefined;
  const imageCredit = credit(row.image?.credit, ['commons.wikimedia.org']);
  const url = publicUrl(row.image?.url, ['upload.wikimedia.org', 'thumb.wikimedia.org']);
  const aspect = row.image?.aspectRatio;
  const image = kind === 'artist' && imageCredit && url ? { url, credit: imageCredit,
    aspectRatio: typeof aspect === 'number' && aspect > 0 && aspect < 10 ? aspect : undefined } : undefined;
  if (!facts && !description && !image && !artistDetails?.length && !extra.fields?.length) return;
  return { id: row.id, title, source, facts, description, descriptionCredit, artistDetails, image, ...extra };
}

export function readRecording(raw: unknown): ListeningNotes | undefined {
  const row = raw as ListeningNotes | undefined;
  const source = credit({ label: row?.source, url: row?.url }, catalogHosts);
  if (!row || !source || !Array.isArray(row.facts)) return;
  const facts = [...new Set(row.facts.slice(0, 40).map(f => plain(f, 300)).filter(Boolean))];
  const extra = enrichment(row);
  const descriptionCredit = credit({ label: row.descriptionSource?.source, url: row.descriptionSource?.url });
  const description = !row.descriptionSource || descriptionCredit ? plain(row.description, 2500) : undefined;
  if (!facts.length && !extra.fields?.length && !description) return;
  return { ...extra, facts, description, source: source.label, url: source.url,
    descriptionSource: descriptionCredit && { source: descriptionCredit.label, url: descriptionCredit.url } };
}

export function additionalFields(data: Enrichment, displayed: string[]) {
  const shown = new Set(displayed.flatMap(s => [s, ...s.split(' · ')]).map(s => plain(s, 24000).toLowerCase()));
  return (data.fields ?? []).filter(field => ![field.value, field.label + ' ' + field.value].some(s => shown.has(s.toLowerCase())));
}

export function extraCredits(data: Enrichment, known: (string | undefined)[]) {
  return (data.sources ?? []).filter(source => !known.includes(source.url)).map(source => {
    const labels = data.fields?.filter(f => f.source.url === source.url).map(f => f.label);
    const confirmed = data.fields?.filter(f => f.corroboratedBy?.some(s => s.url === source.url)).map(f => f.label);
    const role = [labels?.join(', '), confirmed?.length && 'Also confirms ' + confirmed.join(', ')].filter(Boolean).join(' · ');
    return { role: role || 'Catalog details', credit: source };
  });
}
