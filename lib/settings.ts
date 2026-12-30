import { browser } from 'wxt/browser';

export interface Counts {
  followers?: number;
  following?: number;
}

/** A post with none of these is text only. */
export interface Content {
  media: boolean;
  link: boolean;
  quote: boolean;
}

/** X can send a post twice, once with less detail, so details only ever add up. */
export const addContent = (a: Content, b?: Content): Content => ({
  media: a.media || !!b?.media, link: a.link || !!b?.link, quote: a.quote || !!b?.quote,
});

export const TYPE_KEYS = ['showText', 'showMedia', 'showLinks', 'showQuotes'] as const;
export type TypeKey = (typeof TYPE_KEYS)[number];
export const TYPE_NAMES: Record<TypeKey, string> = {
  showText: 'Text only', showMedia: 'Images and videos', showLinks: 'Links', showQuotes: 'Quotes',
};

/** A post quoting another one is a quote, whatever else it has. Other posts can be both media and link. */
export function typesOf({ media, link, quote }: Content): TypeKey[] {
  if (quote) return ['showQuotes'];
  if (!media && !link) return ['showText'];
  return [...(media ? ['showMedia' as const] : []), ...(link ? ['showLinks' as const] : [])];
}

/** null means "no limit" */
export interface Range {
  minFollowers: number | null;
  maxFollowers: number | null;
  minFollowing: number | null;
  maxFollowing: number | null;
  /** Followers divided by following */
  minRatio: number | null;
  maxRatio: number | null;
  minLikes: number | null;
  maxLikes: number | null;
  /** A filter that is off keeps its numbers but hides nothing. */
  useFollowers: boolean;
  useFollowing: boolean;
  useRatio: boolean;
  useLikes: boolean;
  /** Post types to show. A post with an image and a link shows if either is on. */
  showText: boolean;
  showMedia: boolean;
  showLinks: boolean;
  showQuotes: boolean;
  hideAds: boolean;
  /** Shows articles from anyone and nothing else. The other filters wait until it is off. */
  articlesOnly: boolean;
  /** X's old Dim colors in place of black, while X is in its dark mode. */
  dim: boolean;
}

export const DEFAULT_RANGE: Range = {
  minFollowers: null,
  maxFollowers: null,
  minFollowing: null,
  maxFollowing: null,
  minRatio: null,
  maxRatio: null,
  minLikes: null,
  maxLikes: null,
  useFollowers: false,
  useFollowing: false,
  useRatio: false,
  useLikes: false,
  showText: true,
  showMedia: true,
  showLinks: true,
  showQuotes: true,
  hideAds: true,
  articlesOnly: false,
  dim: true,
};

export const FILTERS = ['Followers', 'Following', 'Ratio', 'Likes'] as const;
export type Filter = (typeof FILTERS)[number];
export const FILTER_NAMES = { Followers: 'followers', Following: 'following', Ratio: 'follower ratio', Likes: 'likes' } as const;

/** How many followers someone has for each account they follow. 2 means twice as many follow them as they follow. */
export function ratioOf({ followers, following }: Counts = {}): number | undefined {
  if (followers === undefined || following === undefined) return undefined;
  return followers === 0 ? 0 : followers / following; // when they follow nobody, this is above any limit
}

/** The range with the numbers of switched-off filters taken out. */
export function activeRange(range: Range): Range {
  const active = { ...range };
  for (const kind of FILTERS) if (range.articlesOnly || !range[`use${kind}`]) active[`min${kind}`] = active[`max${kind}`] = null;
  return active;
}

/** With a limit set, a count X did not give does not pass: what you see always fits your range. */
const within = (n: number | undefined, min: number | null, max: number | null) =>
  n === undefined ? !min && max === null : (min === null || n >= min) && (max === null || n <= max);

/** Checks an account against its number ranges. */
export const inRange = (counts: Counts | undefined, r: Range) =>
  within(counts?.followers, r.minFollowers, r.maxFollowers) &&
  within(counts?.following, r.minFollowing, r.maxFollowing) &&
  within(ratioOf(counts), r.minRatio, r.maxRatio);

/** Reads "5000", "5,000", "5k" or "1.2m", and "0.5" or ".5" if decimals are kept. Empty means no limit; undefined means not a number. */
export function parseCount(text: string, decimals = 0): number | null | undefined {
  const clean = text.replace(/[\s,]/g, '').toLowerCase();
  if (!clean) return null;
  const match = clean.match(/^(\d+(?:\.\d+)?|\.\d+)([km]?)$/);
  if (!match) return undefined;
  const unit = 10 ** decimals;
  return Math.round(Number(match[1]) * (match[2] === 'm' ? 1e6 : match[2] === 'k' ? 1e3 : 1) * unit) / unit;
}

function span(min: number | null, max: number | null): string | null {
  const n = (value: number) => value.toLocaleString('en-US');
  if (min === 0) min = null; // the same as no minimum
  if (min !== null && max !== null) return min === max ? `exactly ${n(min)}` : `${n(min)} to ${n(max)}`;
  if (min !== null) return `at least ${n(min)}`;
  return max === null ? null : `at most ${n(max)}`;
}

/** The current setting as a sentence. */
export function describeRange(range: Range): string {
  if (range.articlesOnly) return 'Showing only X articles, from everyone.';
  const r = activeRange(range);
  for (const kind of FILTERS) {
    const min = r[`min${kind}`];
    const max = r[`max${kind}`];
    if (min !== null && max !== null && min > max)
      return `Nobody fits: the ${FILTER_NAMES[kind]} minimum is above the maximum.`;
  }
  const followers = span(r.minFollowers, r.maxFollowers);
  const following = span(r.minFollowing, r.maxFollowing);
  const ratio = span(r.minRatio, r.maxRatio);
  const likes = span(r.minLikes, r.maxLikes);
  const allTypes = TYPE_KEYS.every((key) => r[key]);
  const types = [r.showText && 'text', r.showMedia && 'image', r.showMedia && 'video', r.showLinks && 'link', r.showQuotes && 'quote'].filter(Boolean);
  const posts =
    allTypes ? 'posts'
    : types.join() === 'text' ? 'text-only posts'
    : `${types.join(', ').replace(/, (\w+)$/, ' and $1')} posts`;
  const counts =
    followers && following ? `accounts with ${followers} followers, following ${following}`
    : followers ? `accounts with ${followers} followers`
    : following ? `accounts following ${following}`
    : '';
  const who = ratio ? `${counts ? `${counts},` : 'accounts'} with a follower ratio of ${ratio}` : counts;
  if (likes || !allTypes) return `Showing ${posts}${likes ? ` with ${likes} likes` : ''} from ${who || 'everyone'}.`;
  return `Showing ${who || 'everyone'}.`;
}

export interface PostFacts {
  author?: Counts;
  likes?: number;
  isAd: boolean;
  isArticle: boolean;
  /** undefined when X gave no details about the post */
  content?: Content;
}

const typeIsOn = (content: Content | undefined, r: Range) =>
  TYPE_KEYS.every((key) => r[key]) || (!!content && typesOf(content).some((key) => r[key]));

/** The one place that decides. The same facts and settings always give the same answer. */
export function shouldShow({ author, likes, isAd, isArticle, content }: PostFacts, range: Range): boolean {
  if (isAd && range.hideAds) return false;
  if (range.articlesOnly) return isArticle;
  const r = activeRange(range);
  return typeIsOn(content, r) && within(likes, r.minLikes, r.maxLikes) && inRange(author, r);
}

/** The range without the filters that need a count X did not give for this post, for counts we currently cannot read. */
export function withoutMissing(range: Range, { author, likes }: PostFacts, missing: readonly Filter[]): Range {
  const counts = { Followers: author?.followers, Following: author?.following, Ratio: ratioOf(author), Likes: likes };
  const rest = { ...range };
  for (const kind of missing) if (counts[kind] === undefined) rest[`use${kind}`] = false;
  return rest;
}

/** Says which of the filters you use are paused, or undefined if none is. */
export function describePaused(range: Range, missing: readonly Filter[]): string | undefined {
  const r = activeRange(range);
  const paused = missing.filter((kind) => r[`min${kind}`] !== null || r[`max${kind}`] !== null).map((kind) => FILTER_NAMES[kind]);
  if (!paused.length) return undefined;
  const names = paused.join(', ').replace(/, (\w+)$/, ' and $1');
  return `Can't read ${names} from X right now, so ${paused.length > 1 ? 'those filters are' : 'that filter is'} paused. X may have changed something.`;
}

/** The one change that would let the most of these posts through, or null if no single change helps. */
export function suggestChange(posts: PostFacts[], range: Range): string | null {
  if (range.articlesOnly) return null;
  const r = activeRange(range);
  const options: [Partial<Range>, string][] = [];
  for (const kind of FILTERS) {
    if (r[`max${kind}`] !== null) options.push([{ [`max${kind}`]: null }, `Try a higher ${FILTER_NAMES[kind]} maximum.`]);
    if (r[`min${kind}`] !== null) options.push([{ [`min${kind}`]: null }, `Try a lower ${FILTER_NAMES[kind]} minimum.`]);
  }
  for (const key of TYPE_KEYS) if (!r[key]) options.push([{ [key]: true }, `Try turning on ${TYPE_NAMES[key]}.`]);
  const fits = (patch: Partial<Range>) => posts.filter((post) => shouldShow(post, { ...range, ...patch })).length;
  let best = fits({});
  let tip: string | null = null;
  for (const [patch, text] of options) {
    const count = fits(patch);
    if (count > best) [best, tip] = [count, text];
  }
  return tip;
}

/** What the panel asks the open X page for. */
export const COUNT_REQUEST = 'social-cockpit:count';
export interface LiveCount {
  /** null when the page you are on is not filtered */
  feed: 'for-you' | 'following' | null;
  shown: number;
  total: number;
  warning?: string;
  /** The newest posts, oldest first */
  posts: MetPost[];
}
export interface MetPost extends Counts {
  shown: boolean;
  likes?: number;
  content?: Content;
}

const KEYS = Object.keys(DEFAULT_RANGE) as (keyof Range)[];

/** Whether both show the same posts. Dim only changes colors. */
export const sameRange = (a: Range, b: Range) => KEYS.every((k) => k === 'dim' || a[k] === b[k]);

function toRange(stored: unknown): Range {
  const saved = (stored ?? {}) as Partial<Range>;
  const known = KEYS.filter((k) => saved[k] !== undefined).map((k) => [k, saved[k]]);
  // Settings saved before each filter had its own switch were always on.
  const older = stored ? { useFollowers: true, useFollowing: true, useLikes: true } : {};
  return { ...DEFAULT_RANGE, ...older, ...Object.fromEntries(known) };
}

export const loadRange = async () => toRange((await browser.storage.local.get('settings')).settings);
export const saveRange = (range: Range) => browser.storage.local.set({ settings: range });

/** Whether you agreed to let the extension read your feed. Until then it reads nothing. The Android app does not ask. */
export const hasAgreed = async () => !!import.meta.env.PHONE || (await browser.storage.local.get('agreed')).agreed === true;
export const agree = () => browser.storage.local.set({ agreed: true });
export function onAgreed(cb: () => void) {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'local' || changes.agreed?.newValue !== true) return;
    browser.storage.onChanged.removeListener(listener);
    cb();
  };
  browser.storage.onChanged.addListener(listener);
}

/** Calls back when the settings change, in any part of the extension. */
export function onRange(cb: (range: Range) => void) {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes.settings) cb(toRange(changes.settings.newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
