import { boundedEditDistance } from './spelling';

// Search evidence only. Preview, import and deduplication use the identity returned by each source.
function words(value: string) {
  return value.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function similarity(a: string, b: string) {
  if (a === b) return 100;
  if (Math.min(a.length, b.length) < 3 || Math.max(a.length, b.length) > 48 || /\d/.test(a + b)) return 0;
  const limit = Math.min(a.length, b.length) >= 6 ? 2 : 1;
  const gap = Math.abs(a.length - b.length);
  // A partial artist or title is common on a phone. Short initials are too ambiguous.
  const prefix = a.length >= 4 && b.startsWith(a) && b.length <= a.length * 2 ? 65 : 0;
  if (gap > limit) {
    if (prefix) return prefix;
    if (a.length >= 5 && b.length > a.length && b.length <= a.length * 2) {
      for (const end of [a.length, a.length + 1, a.length - 1]) {
        if (boundedEditDistance(a, b.slice(0, end), 1) <= 1) return 55;
      }
    }
    return 0;
  }
  const distance = boundedEditDistance(a, b, limit);
  return distance <= limit ? 100 - 15 * distance : prefix;
}

export class MusicQuery {
  private tokens: string[];
  private folded: string;
  private comparisons = new Map<string, number>();
  constructor(private term: string) {
    this.tokens = words(term);
    this.folded = this.tokens.join(' ');
  }
  // Channel text is a ranking hint only. An upload's title can also contain
  // the artist name, so it alone cannot distinguish a repost from the artist.
  channelHint(channel: string, correction?: string): number {
    const credit = words(channel.slice(0, 512));
    if (credit.at(-1) === 'topic') credit.pop();
    if (!credit.length || credit.length >= this.tokens.length) return 0;
    const matched = correction ?? this.folded;
    return (' ' + matched + ' ').includes(' ' + credit.join(' ') + ' ') ? 0.5 : 0;
  }
  match(...fields: (string | undefined)[]): {score: number; correction?: string} {
    const labels = fields.filter((value): value is string => !!value).map(value => words(value.slice(0, 512)));
    if (!this.tokens.length) return {score: 0};
    if (labels.some(label => label.join(' ') === this.folded)) return {score: 120};
    const joined = this.tokens.join('');
    if (labels.some(label => label.join('') === joined)) return {score: 105};
    const available = labels.flat();
    if (this.tokens.length > 16) return {score: this.tokens.every(t => available.includes(t)) ? 100 : 0};
    const used = new Set<number>();
    const chosen = this.tokens.map(token => {
      const index = available.findIndex((word, i) => !used.has(i) && word === token);
      if (index >= 0) used.add(index);
      return index;
    });
    let total = 0;
    for (let i = 0; i < this.tokens.length; i++) {
      if (chosen[i]! >= 0) { total += 100; continue; }
      let best = 0;
      for (let j = 0; j < available.length; j++) {
        if (used.has(j)) continue;
        const key = i + '/' + available[j]!;
        let score = this.comparisons.get(key);
        if (score === undefined) {
          score = similarity(this.tokens[i]!, available[j]!);
          if (this.comparisons.size >= 1024) this.comparisons.clear();
          this.comparisons.set(key, score);
        }
        if (score > best) { best = score; chosen[i] = j; }
      }
      if (!best) return {score: 0};
      used.add(chosen[i]!);
      total += best;
    }
    const correction = chosen.map(index => available[index]).join(' ');
    return {score: total / chosen.length, correction: correction !== this.folded ? correction : undefined};
  }
  fragments(): string[] {
    if (this.tokens.length === 1) {
      const token = this.tokens[0]!;
      return token.length >= 7 && /^\p{L}+$/u.test(token) ? [token.slice(0, -2)] : [];
    }
    if (this.tokens.length < 2 || this.tokens.length > 16) return [];
    // A written artist/title separator is better evidence than an estimated midpoint.
    const separated = this.term.split(/\s+[-–—|/]\s+|\s*[|–—]\s*/u).map(part => words(part).join(' ')).filter(Boolean);
    const mid = Math.ceil(this.tokens.length / 2);
    const halves = separated.length === 2 ? separated : [this.tokens.slice(0, mid).join(' '), this.tokens.slice(mid).join(' ')];
    return [...new Set(halves.filter(value => value.length >= 3 && /\p{L}/u.test(value)))].sort((a,b) => b.length - a.length);
  }
}
