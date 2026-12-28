import { createFacts } from '../../lib/facts';
import { createPacer } from '../../lib/pacer';
import { describe, expect, it, vi } from 'vitest';
vi.mock('wxt/browser', () => ({ browser: {} }));
import { DEFAULT_RANGE, describePaused, describeRange, inRange, parseCount, shouldShow, suggestChange, typesOf, withoutMissing, type Range } from '../../lib/settings';
import { nudge, toCount, toPosition } from '../../lib/scale';
import { isTimelineUrl, readTimeline } from '../../lib/x-adapter';
import { newTimeline, timeline, tweet, type FakePost } from '../fixtures';

const p: FakePost = { id: '1', handle: 'Alice', text: 'hi', followers: 443, following: 2 };
const read = (data: unknown) => readTimeline(JSON.stringify(data));

const none = { minFollowers: null, maxFollowers: null, minFollowing: null, maxFollowing: null, minRatio: null, maxRatio: null, useRatio: true, minLikes: null, maxLikes: null, useFollowers: true, useFollowing: true, useLikes: true, showText: true, showMedia: true, showLinks: true, showQuotes: true, hideAds: false, articlesOnly: false, dim: true };

describe('range', () => {
  it('includes both ends, for followers and following', () => {
    const at = [299, 300, 443, 600, 601];
    const expected = [false, true, true, true, false];
    expect(at.map((followers) => inRange({ followers, following: 1 }, { ...none, minFollowers: 300, maxFollowers: 600 }))).toEqual(expected);
    expect(at.map((following) => inRange({ followers: 1, following }, { ...none, minFollowing: 300, maxFollowing: 600 }))).toEqual(expected);
  });
  it('needs both counts to fit', () => {
    const r = { ...none, minFollowers: 300, maxFollowers: 600, minFollowing: 50, maxFollowing: 100 };
    expect(inRange({ followers: 443, following: 75 }, r)).toBe(true);
    expect(inRange({ followers: 443, following: 101 }, r)).toBe(false);
    expect(inRange({ followers: 601, following: 75 }, r)).toBe(false);
  });
  it('treats an empty box as no limit, and never passes an unknown count through a limit', () => {
    expect(inRange({ followers: 9e6, following: 0 }, none)).toBe(true);
    expect(inRange(undefined, none)).toBe(true);
    expect(inRange(undefined, { ...none, minFollowers: 0 })).toBe(true);
    expect(inRange(undefined, { ...none, minFollowers: 300 })).toBe(false);
    expect(inRange({ followers: 400 }, { ...none, maxFollowing: 5 })).toBe(false);
  });
});

describe('follower ratio', () => {
  const fits = (followers: number | undefined, following: number | undefined, r: Partial<Range>) => inRange({ followers, following }, { ...none, ...r });
  it('is followers divided by following, and includes both ends', () => {
    expect([[2_000, 100], [2_000, 1_000], [1_999, 1_000], [500, 1_000], [499, 1_000]].map(([a, b]) => fits(a, b, { minRatio: 0.5, maxRatio: 2 })))
      .toEqual([false, true, true, true, false]);
  });
  it('copes with accounts that have no followers or follow nobody', () => {
    expect([fits(50, 0, { maxRatio: 100 }), fits(50, 0, { minRatio: 100 }), fits(0, 0, { maxRatio: 1 }), fits(0, 9, { maxRatio: 1 }), fits(0, 9, { minRatio: 0.01 })])
      .toEqual([false, true, true, true, false]);
  });
  it('needs both counts, and hides nothing without a limit or while off', () => {
    expect([fits(undefined, 5, { maxRatio: 2 }), fits(5, undefined, { maxRatio: 2 }), fits(undefined, 5, {})]).toEqual([false, false, true]);
    const post = { author: { followers: 500, following: 1 }, isAd: false, isArticle: false };
    expect([true, false].map((useRatio) => shouldShow(post, { ...none, maxRatio: 2, useRatio }))).toEqual([false, true]);
  });
  it('is said in words, and suggested when it is in the way', () => {
    const say = (r: Partial<Range>) => describeRange({ ...none, ...r });
    expect(say({ maxRatio: 1.5 })).toBe('Showing accounts with a follower ratio of at most 1.5.');
    expect(say({ minFollowers: 300, minRatio: 0.1, maxRatio: 2 })).toBe('Showing accounts with at least 300 followers, with a follower ratio of 0.1 to 2.');
    expect(say({ minRatio: 3, maxRatio: 2 })).toBe('Nobody fits: the follower ratio minimum is above the maximum.');
    expect(suggestChange([{ author: { followers: 1, following: 9 }, isAd: false, isArticle: false }], { ...none, minRatio: 2 })).toBe('Try a lower follower ratio minimum.');
  });
  it('keeps decimals when typed, dragged or moved with the arrow keys', () => {
    expect(['0.5', '.25', '1.234', '2', '1k', ''].map((text) => parseCount(text, 2))).toEqual([0.5, 0.25, 1.23, 2, 1_000, null]);
    const scale = { bottom: 0.01, top: 100, step: 0.01 };
    expect([0, 25, 50, 57.5, 75, 100].map((x) => toCount(x, scale, 'low'))).toEqual([null, 0.1, 1, 2, 10, 100]);
    expect(toPosition(1, scale)).toBeCloseTo(50);
    for (const [end, by, edge] of [['low', 1, 100], ['high', -1, 0.01]] as const) {
      let count = nudge(null, by, scale, end)!;
      for (let i = 0; i < 300 && count !== edge; i++) {
        const next = nudge(count, by, scale, end)!;
        expect((next - count) * by).toBeGreaterThan(0);
        expect(`${next}`.length).toBeLessThanOrEqual(4);
        count = next;
      }
      expect(count).toBe(edge);
    }
  });
});

describe('likes and ads', () => {
  it('keeps likes in range, and hides posts with an unknown count', () => {
    const r = { ...none, minLikes: 10, maxLikes: 50 };
    expect([9, 10, 50, 51, undefined].map((likes) => shouldShow({ likes, isAd: false, isArticle: false }, r))).toEqual([false, true, true, false, false]);
  });
  it('uses each filter on its own', () => {
    const r = { ...none, minFollowers: 300, maxFollowing: 100, minLikes: 10 };
    const popular = { author: { followers: 5, following: 9_000 }, likes: 50, isAd: false, isArticle: false };
    expect(shouldShow(popular, r)).toBe(false);
    const likesOnly = { ...r, useFollowers: false, useFollowing: false };
    expect(shouldShow(popular, likesOnly)).toBe(true);
    expect(shouldShow({ ...popular, likes: 9 }, likesOnly)).toBe(false);
    expect(describeRange(likesOnly)).toBe('Showing posts with at least 10 likes from everyone.');
    expect(describeRange({ ...likesOnly, useLikes: false })).toBe('Showing everyone.');
  });
  it('hides ads by default, unless turned off', () => {
    expect(shouldShow({ isAd: true, isArticle: false }, DEFAULT_RANGE)).toBe(false);
    expect(shouldShow({ isAd: true, isArticle: false }, none)).toBe(true);
  });
  it('reads likes and ads in both X formats', () => {
    const posts = [{ ...p, likes: 7 }, { ...p, id: '2', likes: 0, ad: true }];
    for (const data of [timeline(posts), newTimeline(posts)]) {
      const r = read(data);
      expect([...r.likes].sort()).toEqual([['1', 7], ['2', 0]]);
      expect([...r.ads]).toEqual(['2']);
    }
  });
});

describe('posts X wraps', () => {
  it('reads one that does not say it is a post', () => {
    const { __typename, ...inner } = tweet({ ...p, likes: 90, article: 'own', has: 'image' });
    const r = read({ tweet_results: { result: { __typename: 'TweetWithVisibilityResults', tweet: inner } }, promotedMetadata: {} });
    expect(r.likes.get('1')).toBe(90);
    expect(r.articles.get('1')).toBe(true);
    expect(r.contents.get('1')?.media).toBe(true);
    expect(r.accounts.get('alice')?.followers).toBe(443);
    expect([...r.ads]).toEqual(['1']);
  });
});

describe('articles', () => {
  it('finds articles and posts quoting one, in both X formats', () => {
    const posts = [p, { ...p, id: '2', article: 'own' as const }, { ...p, id: '3', article: 'quoted' as const }];
    for (const data of [timeline(posts), newTimeline(posts)]) {
      const { articles } = read(data);
      expect(['1', '2', '3'].map((id) => articles.get(id))).toEqual([false, true, true]);
    }
  });
  it('shows articles from anyone and nothing else, but still hides ads', () => {
    const r = { ...none, minFollowers: 300, minLikes: 10, hideAds: true, articlesOnly: true };
    const small = { author: { followers: 5 }, likes: 0, isAd: false };
    expect(shouldShow({ ...small, isArticle: true }, r)).toBe(true);
    expect(shouldShow({ ...small, isArticle: true, isAd: true }, r)).toBe(false);
    expect(shouldShow({ author: { followers: 500 }, likes: 50, isAd: false, isArticle: false }, r)).toBe(false);
    expect(describeRange(r)).toBe('Showing only X articles, from everyone.');
  });
});

describe('post types', () => {
  it('tells text, images, links and quotes apart in both X formats', () => {
    const kinds = ['image', 'link', 'long link', 'quote link', 'quote', 'deleted quote', undefined] as const;
    const posts = kinds.map((has, i) => ({ ...p, id: `${i}`, has }));
    for (const data of [timeline(posts), newTimeline(posts)]) {
      const { contents } = read(data);
      const seen = kinds.map((_, i) => typesOf(contents.get(`${i}`)!).join());
      expect(seen).toEqual(['showMedia', 'showLinks', 'showLinks', 'showText', 'showQuotes', 'showQuotes', 'showText']);
    }
  });
  it('shows any mix of types', () => {
    const quote = false;
    const text = { media: false, link: false, quote }, image = { media: true, link: false, quote };
    const link = { media: false, link: true, quote }, both = { media: true, link: true, quote };
    const check = (r: typeof none) => [text, image, link, both, undefined].map((content) => shouldShow({ content, isAd: false, isArticle: false }, r));
    expect(check(none)).toEqual([true, true, true, true, true]);
    expect(check({ ...none, showMedia: false, showLinks: false })).toEqual([true, false, false, false, false]);
    expect(check({ ...none, showText: false, showMedia: false })).toEqual([false, false, true, true, false]);
    expect(check({ ...none, showLinks: false })).toEqual([true, true, false, true, false]);
  });
  it('lets the Quotes button alone decide about quotes', () => {
    const quotes = [false, true].map((media) => ({ media, link: false, quote: true }));
    const check = (r: Partial<Range>) =>
      [...quotes, { media: true, link: false, quote: false }].map((content) => shouldShow({ content, isAd: false, isArticle: false }, { ...none, ...r }));
    expect(check({ showQuotes: false })).toEqual([false, false, true]);
    expect(check({ showText: false, showMedia: false, showLinks: false })).toEqual([true, true, false]);
  });
  it('says which types are shown', () => {
    const say = (r: Partial<Range>) => describeRange({ ...none, ...r });
    expect(say({ showMedia: false, showLinks: false, showQuotes: false })).toBe('Showing text-only posts from everyone.');
    expect(say({ showText: false, showLinks: false, showQuotes: false })).toBe('Showing image and video posts from everyone.');
    expect(say({ showLinks: false, minLikes: 10 })).toBe('Showing text, image, video and quote posts with at least 10 likes from everyone.');
  });
});

describe('facts', () => {
  const learn = (...posts: FakePost[]) => {
    const facts = createFacts();
    for (const post of posts) facts.learn(read(newTimeline([post])));
    return facts;
  };
  it('keeps the first counts, so a post never changes while you read', () => {
    const later = { ...p, followers: 9e6, following: 9e6, likes: 900 };
    expect(learn({ ...p, likes: 7 }, later).about('1', 'alice')).toMatchObject({ author: { followers: 443, following: 2 }, likes: 7 });
  });
  it('is never undone by a less detailed copy of the same post, in either order', () => {
    const full = { ...p, has: 'image' as const, article: 'own' as const };
    for (const facts of [learn(full, p), learn(p, full)])
      expect(facts.about('1', 'alice')).toMatchObject({ content: { media: true, link: true, quote: false }, isArticle: true });
  });
  it('knows when X has never sent anything readable', () => {
    const facts = createFacts();
    facts.learn(readTimeline('not json'));
    expect(facts.everRead()).toBe(false);
    facts.learn(read(newTimeline([p])));
    facts.learn(readTimeline('not json'));
    expect(facts.everRead()).toBe(true);
  });
});

describe('counts X stops giving', () => {
  const posts = (from: number, count: number): FakePost[] =>
    Array.from({ length: count }, (_, i) => ({ id: `${from + i}`, handle: `h${from + i}`, text: 'x', followers: 500, following: 50, likes: 5 }));
  /** The same response after X renames a field. */
  const renamed = (data: unknown, ...fields: string[]) =>
    readTimeline(fields.reduce((raw, field) => raw.replaceAll(`"${field}":`, `"new_${field}":`), JSON.stringify(data)));
  const FIELDS = { Followers: ['followers', 'followers_count'], Following: ['following', 'friends_count'], Likes: ['favorite_count'] } as const;

  it('names the one that went missing, in both X formats, and notices when it is back', () => {
    for (const make of [timeline, newTimeline])
      for (const [kind, fields] of Object.entries(FIELDS)) {
        const facts = createFacts();
        facts.learn(read(make(posts(0, 30))));
        expect(facts.missing()).toEqual([]);
        facts.learn(renamed(make(posts(100, 25)), ...fields));
        // The ratio needs both of the author's counts.
        expect(facts.missing()).toEqual(kind === 'Likes' ? ['Likes'] : [kind, 'Ratio']);
        facts.learn(read(make(posts(200, 25))));
        expect(facts.missing()).toEqual([]);
      }
  });
  it('is not misled by a few posts without a count, or by quoted posts', () => {
    const facts = createFacts();
    facts.learn(renamed(newTimeline(posts(0, 4)), 'favorite_count'));
    expect(facts.missing()).toEqual([]);
    facts.learn(read(newTimeline(posts(10, 20).map((post, i) => ({ ...post, has: 'quote' as const, likes: i % 3 ? undefined : 5 })))));
    expect(facts.missing()).toEqual([]);
  });
  it('pauses only the filter that cannot be read, and only for posts without that count', () => {
    const r = { ...none, minFollowers: 300, minLikes: 10 };
    const post = (followers: number, likes?: number) => ({ author: { followers, following: 1 }, likes, isAd: false, isArticle: false });
    const show = (facts: ReturnType<typeof post>) => shouldShow(facts, withoutMissing(r, facts, ['Likes']));
    expect([post(500), post(5), post(500, 3), post(500, 30)].map(show)).toEqual([true, false, false, true]);
  });
  it('says which filters are paused, if you use them', () => {
    const r = { ...none, minFollowers: 300, minLikes: 10 };
    expect(describePaused(r, ['Likes'])).toBe("Can't read likes from X right now, so that filter is paused. X may have changed something.");
    expect(describePaused(r, ['Followers', 'Likes'])).toContain('followers and likes from X right now, so those filters are paused');
    expect(describePaused(r, ['Following'])).toBeUndefined();
    expect(describePaused({ ...r, useLikes: false }, ['Likes'])).toBeUndefined();
  });
  it('flags posts it cannot recognise, but not deleted ones', () => {
    const user = { __typename: 'User', core: { screen_name: 'a' }, legacy: { followers_count: 1, friends_count: 1 } };
    expect(read([user, { tweet_results: { result: { __typename: 'Post', post_id: '1' } } }]).unreadable).toBe(true);
    expect(read([user, { tweet_results: { result: { __typename: 'TweetTombstone' } } }]).unreadable).toBe(false);
  });
});

describe('pacer', () => {
  it('pauses past the limit, keeping space, until you ask for more', () => {
    const pacer = createPacer();
    expect(['a', 'b', 'c'].map((key) => pacer.place(key, 0, 2))).toEqual(['gone', 'gone', 'space']);
    expect([pacer.paused(), pacer.place('c', 90_000, 2), pacer.place('d', 90_000, 2)]).toEqual([true, 'space', 'space']);
    pacer.reset();
    expect([pacer.paused(), pacer.place('c', 90_000, 2), pacer.place('e', 90_000, 2)]).toEqual([false, 'gone', 'gone']);
  });
  it('does not pause when the same number is spread over more than a minute', () => {
    const pacer = createPacer();
    expect(['a', 'b', 'c'].map((key, i) => pacer.place(key, i * 40_000, 2))).toEqual(['gone', 'gone', 'gone']);
  });
});

describe('suggestion', () => {
  const post = (followers: number, media = false) => ({
    author: { followers, following: 1 }, likes: 5, isAd: false, isArticle: false, content: { media, link: false, quote: false },
  });
  it('names the one change that lets the most posts through', () => {
    const posts = [post(50), post(5_000), post(6_000), post(7_000, true)];
    expect(suggestChange(posts, { ...none, minFollowers: 100, maxFollowers: 1_000 })).toBe('Try a higher followers maximum.');
    expect(suggestChange(posts, { ...none, minFollowers: 6_500 })).toBe('Try a lower followers minimum.');
    expect(suggestChange([post(50, true)], { ...none, showMedia: false })).toBe('Try turning on Images and videos.');
  });
  it('stays quiet when no single change helps', () => {
    expect(suggestChange([post(50, true)], { ...none, minFollowers: 100, showMedia: false })).toBeNull();
    expect(suggestChange([post(50)], { ...none, minFollowers: 100, useFollowers: false })).toBeNull();
    expect(suggestChange([post(50)], { ...none, articlesOnly: true })).toBeNull();
  });
});

describe('panel', () => {
  it('reads counts the way people write them', () => {
    expect(['5000', '5,000', ' 5k ', '1.2M', '0', ''].map(parseCount)).toEqual([5000, 5000, 5000, 1_200_000, 0, null]);
    expect(['abc', '-5', '5kk', '1.2.3'].map(parseCount)).toEqual([undefined, undefined, undefined, undefined]);
  });
  it('maps slider positions to tidy counts and back', () => {
    const scale = { bottom: 10, top: 1e6 };
    expect([0, 20, 40, 60, 80, 100].map((x) => toCount(x, scale, 'low'))).toEqual([null, 100, 1_000, 10_000, 100_000, 1e6]);
    expect([0, 100].map((x) => toCount(x, scale, 'high'))).toEqual([10, null]);
    expect(toPosition(1_000, scale)).toBeCloseTo(40);
    expect([toPosition(0, scale), toPosition(9e9, scale)]).toEqual([0, 100]);
    expect(toCount(29.6, scale, 'low')).toBe(300);
  });
  it('moves the count with every arrow key press, up to the ends of the track', () => {
    const scale = { bottom: 1, top: 1e5 };
    for (const [end, by, edge] of [['low', 1, 1e5], ['high', -1, 1]] as const) {
      let count = nudge(null, by, scale, end);
      for (let i = 0; i < 200 && count !== edge; i++) {
        const next = nudge(count, by, scale, end)!;
        expect((next - count!) * by).toBeGreaterThan(0);
        count = next;
      }
      expect(count).toBe(edge);
      expect(nudge(count, by, scale, end)).toBe(edge);
    }
    expect(nudge(1, -1, scale, 'low')).toBeNull();
    expect(nudge(1e5, 1, scale, 'high')).toBeNull();
  });
  it('describes the range in words', () => {
    const say = (r: object) => describeRange({ ...none, ...r });
    expect(say({})).toBe('Showing everyone.');
    expect(say({ minFollowers: 300, maxFollowers: 1000 })).toBe('Showing accounts with 300 to 1,000 followers.');
    expect(say({ maxFollowing: 2000 })).toBe('Showing accounts following at most 2,000.');
    expect(say({ minFollowers: 300, maxFollowing: 2000 })).toBe('Showing accounts with at least 300 followers, following at most 2,000.');
    expect(say({ minLikes: 10 })).toBe('Showing posts with at least 10 likes from everyone.');
    expect(say({ minLikes: 0 })).toBe('Showing everyone.');
    expect(say({ minLikes: 10, maxLikes: 500, maxFollowers: 600 })).toBe('Showing posts with 10 to 500 likes from accounts with at most 600 followers.');
    expect(say({ minFollowers: 9, maxFollowers: 3 })).toContain('Nobody fits');
  });
});

describe('X adapter', () => {
  it('reads timelines but not messages', () => {
    const url = (op: string) => `https://x.com/i/api/graphql/a-b_c/${op}?variables=1`;
    expect(['HomeTimeline', 'HomeLatestTimeline', 'TweetDetail', 'UserTweets'].every((o) => isTimelineUrl(url(o)))).toBe(true);
    expect(['DMInboxTimeline', 'NotificationsTimeline', 'CreateTweet'].some((o) => isTimelineUrl(url(o)))).toBe(false);
  });
  it('reads both counts in both X formats', () => {
    for (const data of [timeline([p]), newTimeline([p])])
      expect(read(data)).toEqual({ accounts: new Map([['alice', { followers: 443, following: 2 }]]), follows: new Set(), likes: new Map(), ads: new Set(), articles: new Map([['1', false]]), contents: new Map([['1', { media: false, link: false, quote: false }]]), authors: new Map([['1', 'alice']]), unreadable: false });
  });
  it('skips partial profiles, and flags formats it cannot read', () => {
    expect(read({ __typename: 'User', core: { screen_name: 'Alice' } }).accounts.size).toBe(0);
    expect(read({ tweet_results: { result: { new_shape: 1 } } }).unreadable).toBe(true);
    expect(read(timeline([])).unreadable).toBe(false);
    expect(readTimeline('nope').unreadable).toBe(true);
  });
});
