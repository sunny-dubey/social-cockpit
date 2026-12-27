export interface FakePost { id: string; handle: string; text: string; followers: number; following: number; followed?: boolean; likes?: number; ad?: boolean; article?: 'own' | 'quoted'; has?: 'image' | 'link' | 'long link' | 'quote link' | 'quote' | 'deleted quote' }

export const user = (p: FakePost) => ({
  __typename: 'User', rest_id: `u-${p.handle}`,
  core: { screen_name: p.handle, name: `${p.handle} name` },
  legacy: { followers_count: p.followers, friends_count: p.following },
  relationship_perspectives: { following: p.followed ?? false },
});
const ARTICLE = { article: { article_results: { result: { __typename: 'ArticleEntity' } } } };
const url = (to: string) => [{ url: 'https://t.co/x', expanded_url: to }];
const links = (p: FakePost) =>
  p.has === 'link' ? url('https://example.com/a') : p.has === 'quote link' ? url('https://x.com/someone/status/1') : [];
const image = (p: FakePost) => (p.has === 'image' ? [{ media_url_https: 'https://pbs.twimg.com/a.jpg' }] : []);
const longPost = (p: FakePost) =>
  p.has === 'long link' && { note_tweet: { note_tweet_results: { result: { entity_set: { urls: url('https://example.com/b') } } } } };
const quote = (p: FakePost) =>
  p.has === 'quote' && { quoted_tweet_results: { result: { __typename: 'Tweet', rest_id: `8${p.id}`, media_entities2: [{}] } } };
const isQuote = (p: FakePost) => p.has === 'deleted quote' && { is_quote_status: true };
const articleParts = (p: FakePost) => ({
  ...(p.article === 'own' && ARTICLE),
  ...(p.article === 'quoted' && { quoted_tweet_results: { result: { __typename: 'Tweet', rest_id: `9${p.id}`, ...ARTICLE } } }),
});
export const tweet = (p: FakePost) => ({
  __typename: 'Tweet', rest_id: p.id,
  core: { user_results: { result: user(p) } },
  ...articleParts(p),
  legacy: { full_text: p.text, created_at: 'Sat Dec 26 10:00:00 +0000 2026', favorite_count: p.likes, ...isQuote(p), entities: { urls: links(p), ...(p.has === 'image' && { media: image(p) }) } },
  ...longPost(p), ...quote(p),
});
/** The format X's rebuilt site uses, as seen on x.com in December 2026. */
export const newTweet = (p: FakePost) => ({
  __isTweetResult: 'Tweet', __typename: 'Tweet', rest_id: p.id,
  core: { user_results: { result: {
    __typename: 'User', core: { screen_name: p.handle, name: `${p.handle} name` },
    relationship_counts: { followers: p.followers, following: p.following },
    relationship_perspectives: { following: p.followed ?? false },
  } } },
  details: { full_text: p.text, created_at_ms: 1798110035000 },
  legacy: { lang: 'en', ...isQuote(p) },
  media_entities2: image(p), url_entities: links(p),
  ...longPost(p), ...quote(p),
  counts: { favorite_count: p.likes },
  ...articleParts(p),
});
export const newTimeline = (posts: FakePost[]) => ({ data: { posts: posts.map((p) => ({ tweet_results: { id: 'x', result: newTweet(p) }, promoted_metadata: p.ad ? { advertiser_results: {} } : null })) } });
export const timeline = (posts: FakePost[]) => ({
  data: { home: { home_timeline_urt: { instructions: [{ type: 'TimelineAddEntries', entries: posts.map((p) => ({
    entryId: `tweet-${p.id}`, content: { itemContent: { tweet_results: { result: tweet(p) }, ...(p.ad && { promotedMetadata: { impressionId: 'x' } }) } },
  })) }] } } },
});
