/**
 * Everything that depends on how X works internally lives in this file.
 * If X changes and the extension stops working, this is the place to fix.
 */
import { addContent, type Content, type Counts } from './settings';

export const READER_EVENT = 'social-cockpit:timeline';
/** Tells the reader, with true or false, whether it may read. It reads nothing before it hears true. */
export const MAY_READ_EVENT = 'social-cockpit:may-read';

/** Timeline-style responses only. Messages and notifications are never read. */
export function isTimelineUrl(url: string): boolean {
  const op = url.match(/\/graphql\/[^/]+\/(\w+)/)?.[1];
  if (!op || /DM|Message|Inbox|Notification/i.test(op)) return false;
  return /Timeline|^TweetDetail$|^UserTweets/.test(op);
}

type Json = Record<string, any>;

export interface ReadResult {
  /** Follower and following counts by lowercase handle */
  accounts: Map<string, Counts>;
  /** Lowercase handles of people you follow */
  follows: Set<string>;
  /** Like count by post id */
  likes: Map<string, number>;
  /** Ids of promoted posts */
  ads: Set<string>;
  /** Whether each post is, or quotes, an X article */
  articles: Map<string, boolean>;
  /** Whether each post has images, videos, links or a quoted post */
  contents: Map<string, Content>;
  /** The lowercase handle behind each post in the feed, if we could find it. Quoted posts are left out, as X can send less about those. */
  authors: Map<string, string | undefined>;
  /** The response had posts, but we could not read them or found no follower counts. */
  unreadable: boolean;
}

/** Every link inside a piece of X's data. */
function linksIn(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const url = (value as Json).expanded_url;
  return [...(typeof url === 'string' ? [url] : []), ...Object.values(value).flatMap(linksIn)];
}

/** What a post itself contains. The post it quotes does not count. */
function contentOf(post: Json): Content {
  const media = post.media_entities2 ?? post.legacy?.extended_entities?.media ?? post.legacy?.entities?.media;
  // Long posts keep their links in `note_tweet`.
  const links = linksIn([post.url_entities, post.legacy?.entities?.urls, post.note_tweet]).filter(
    (url) => !/^https?:\/\/(\w+\.)?(x|twitter)\.com\/\w+\/status\//.test(url),
  );
  return {
    media: !!media?.length,
    link: links.length > 0 || !!post.article?.article_results,
    // The last two still say so when the quoted post was deleted.
    quote: !!(post.quoted_tweet_results?.result || post.legacy?.quoted_status_permalink || post.legacy?.is_quote_status),
  };
}

export function readTimeline(raw: string): ReadResult {
  const accounts = new Map<string, Counts>();
  const follows = new Set<string>();
  const likes = new Map<string, number>();
  const ads = new Set<string>();
  const articles = new Map<string, boolean>();
  const contents = new Map<string, Content>();
  const authors = new Map<string, string | undefined>();
  const quotes = new Set<string>();
  let expected = false; // whether there should be posts
  let root: unknown;
  try {
    root = JSON.parse(raw);
  } catch {
    return { accounts, follows, likes, ads, articles, contents, authors, unreadable: true };
  }
  const stack: unknown[] = [root];
  while (stack.length) {
    const o = stack.pop() as Json | null;
    if (typeof o !== 'object' || o === null) continue;
    // X wraps some posts, such as those with limited replies. The post inside may not say what it is.
    if (o.__typename === 'TweetWithVisibilityResults' && o.tweet) {
      stack.push({ ...o.tweet, __typename: 'Tweet' });
      continue;
    }
    if (o.__typename === 'User') {
      // X has two formats: the older one keeps everything in `legacy`.
      const handle = o.core?.screen_name ?? o.legacy?.screen_name;
      const followers = o.relationship_counts?.followers ?? o.legacy?.followers_count;
      const following = o.relationship_counts?.following ?? o.legacy?.friends_count;
      if (typeof handle === 'string' && (o.relationship_perspectives?.following ?? o.legacy?.following)) follows.add(handle.toLowerCase());
      // X often sends partial profiles with no counts. Those are skipped.
      if (typeof handle === 'string' && (typeof followers === 'number' || typeof following === 'number'))
        accounts.set(handle.toLowerCase(), {
          followers: typeof followers === 'number' ? followers : undefined,
          following: typeof following === 'number' ? following : undefined,
        });
    }
    if (o.__typename === 'Tweet' && typeof o.rest_id === 'string') {
      const count = o.counts?.favorite_count ?? o.legacy?.favorite_count;
      if (typeof count === 'number') likes.set(o.rest_id, count);
      const quoted = o.quoted_tweet_results?.result ?? o.quoted_status_result?.result;
      const quotedId = quoted?.rest_id ?? quoted?.tweet?.rest_id;
      if (typeof quotedId === 'string') quotes.add(quotedId);
      const author = o.core?.user_results?.result;
      const handle = author?.core?.screen_name ?? author?.legacy?.screen_name;
      authors.set(o.rest_id, typeof handle === 'string' ? handle.toLowerCase() : undefined);
      const isArticle = [o, quoted, quoted?.tweet].some((post) => post?.article?.article_results);
      // The same post can come twice, once with less detail.
      if (isArticle || !articles.has(o.rest_id)) articles.set(o.rest_id, isArticle);
      contents.set(o.rest_id, addContent(contentOf(o), contents.get(o.rest_id)));
    }
    // Deleted and withheld posts have nothing to read.
    if (o.tweet_results?.result && !/Tombstone|Unavailable/.test(o.tweet_results.result.__typename)) expected = true;
    // X marks an ad beside the post, not inside it.
    if (o.promoted_metadata || o.promotedMetadata) {
      const post = o.tweet_results?.result;
      const id = post?.rest_id ?? post?.tweet?.rest_id;
      if (typeof id === 'string') ads.add(id);
    }
    for (const value of Object.values(o)) stack.push(value);
  }
  const hasPosts = /"__typename":"Tweet"|"tweet_results":\{"result"/.test(raw);
  const counted = [...accounts.values()].some(({ followers }) => followers !== undefined);
  const unreadable = (hasPosts && !counted) || (expected && !authors.size);
  for (const id of quotes) authors.delete(id);
  return { accounts, follows, likes, ads, articles, contents, authors, unreadable };
}

// ---- Page structure ----

export interface ShownPost {
  /** The feed item. A thread can put several posts in one item. */
  cell: Element;
  /** This post alone */
  post: Element;
  id: string;
  handle: string;
}

const postId = (href?: string | null) => href?.match(/\/status\/(\d+)/)?.[1] ?? '';
const handleFrom = (href?: string | null) =>
  (href?.replace(/^https?:\/\/[^/]+/, '').split('/')[1] ?? '').toLowerCase();

/** The id of a post in X's older layout. Ads show no time, so their other links to themselves are used. */
function olderPostId(post: Element, handle: string): string {
  const links = [...post.querySelectorAll('a[href*="/status/"]')].filter((a) => {
    const quoted = a.parentElement?.closest('[role="link"]');
    return !quoted || !post.contains(quoted);
  });
  const link = links.find((a) => a.querySelector('time')) ?? links.find((a) => handleFrom(a.getAttribute('href')) === handle);
  return postId(link?.getAttribute('href'));
}

/** Posts in a window over the page, like the replies beside a photo, are not part of the feed. */
const inDialog = (post: Element) => !!post.closest('[role="dialog"]');

/** Finds feed posts on the page, in both X's older layout and its rebuilt one. */
export function findPosts(doc: Document): ShownPost[] {
  const found: ShownPost[] = [];

  for (const post of doc.querySelectorAll('article[data-testid="tweet"]')) {
    if (inDialog(post)) continue;
    const cell = post.closest('[data-testid="cellInnerDiv"]');
    const handle = handleFrom(post.querySelector('[data-testid="User-Name"] a[href]')?.getAttribute('href'));
    if (cell && handle) found.push({ cell, post, handle, id: olderPostId(post, handle) });
  }

  for (const post of doc.querySelectorAll('[role="article"][data-href*="/status/"]')) {
    if (post.parentElement?.closest('[role="article"]')) continue; // quoted post
    if (inDialog(post)) continue;
    const href = post.getAttribute('data-href');
    const handle =
      handleFrom(post.querySelector('[id$="-author"] a[href]')?.getAttribute('href')) || handleFrom(href);
    if (handle) found.push({ cell: post.closest('li') ?? post.closest('article') ?? post, post, handle, id: postId(href) });
  }
  return found;
}

/** Whether a box still holds the same post. X can remove it, or reuse it for another post. */
export const stillShows = ({ post, id, handle }: Pick<ShownPost, 'post' | 'id' | 'handle'>) =>
  post.isConnected && !!id && (post.hasAttribute('data-href') ? postId(post.getAttribute('data-href')) : olderPostId(post, handle)) === id;

const LANDMARKS = '[role="status"], article, [role="article"], [role="tablist"], [role="tab"], [role="dialog"], [role="menu"], '
  + 'a[data-testid="AppTabBar_Profile_Link"], nav a[aria-label="Profile"], [data-testid^="UserAvatar-Container-"]';

/** Whether a change to the page can affect what is a post, whose it is, or which feed is open.
 * Pictures, counts and players change all the time, and so do links outside posts. Those do not count. */
export function matters({ type, target, addedNodes, removedNodes }: MutationRecord): boolean {
  const inPost = target instanceof Element && !!target.closest('article, [role="article"]');
  if (type === 'attributes') return inPost || (target as Element).matches(LANDMARKS);
  const wanted = inPost ? `${LANDMARKS}, a[href]` : LANDMARKS;
  return [...addedNodes, ...removedNodes].some((node) => node instanceof Element && (node.matches(wanted) || !!node.querySelector(wanted)));
}

/** The grey shapes X shows until the first posts arrive. X also uses them later, inside or beside posts: those do not count. */
export const findPlaceholder = (doc: Document) => {
  // Usually there are posts. Finding the first is quick, while finding no placeholder searches the whole page.
  const first = doc.querySelector('article[data-testid="tweet"], [role="article"][data-href*="/status/"]');
  if (first && !inDialog(first)) return null;
  const shape = doc.querySelector('main [role="status"] [class*="x-skeleton-shimmer"]');
  return shape && !findPosts(doc).length ? shape.closest('[role="status"]') : null;
};

/** X's "Show 35 posts" button, which holds back new posts until you press it. Found without its words, so any language works:
 * by its shortcut or, on a phone, where it has none, by the profile pictures on it. There it floats over the feed while you
 * read, and is the first row of the list at the top. That row must hold nothing else, because we press the button. */
const NEW_POSTS = [
  'main button[aria-keyshortcuts="."]',
  'main section [role="status"] button:has(img)',
  'main li[data-key="leading-row"]:not(:has(a, article)) button:has(img)',
].join();
export const findNewPosts = (doc: Document) =>
  [...doc.querySelectorAll<HTMLElement>(NEW_POSTS)].find((b) => !b.closest('article, [role="dialog"]')) ?? null;

/** Your own handle, so your own posts are never hidden. */
export const readMe = (doc: Document) =>
  handleFrom(
    doc
      .querySelector('a[data-testid="AppTabBar_Profile_Link"], nav a[aria-label="Profile"][href]')
      ?.getAttribute('href'),
  ) ||
  // On a phone the profile link is in a closed menu, but the menu's button carries your handle.
  doc
    .querySelector('[data-testid="DashButton_ProfileIcon_Link"] [data-testid^="UserAvatar-Container-"]')
    ?.getAttribute('data-testid')
    ?.slice('UserAvatar-Container-'.length)
    .toLowerCase() ||
  undefined;

function feedTabs(doc: Document): HTMLElement[] {
  const bar = doc.querySelector('[data-testid="primaryColumn"] [role="tablist"]') ?? doc.querySelector('[role="tablist"]');
  return [...(bar?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
}
const selectedTab = (doc: Document) =>
  feedTabs(doc).findIndex((t) => t.getAttribute('aria-selected') === 'true');

const FOR_YOU = 0;
const FOLLOWING = 1;
// X sometimes removes the tab bar for a moment, so remember which tab was open.
let lastTab = FOR_YOU;
// The composer, photos and videos have their own address, but open over the page you were on.
const OVERLAY = /^\/compose\/(post|tweet)(\/|$)|^\/\w+\/status\/\d+\/((photo|video)\/\d+|mediaviewer(\/|$))/;
let onHome = false;

/** The home feed you are looking at. Lists and other pages are left alone. */
export function currentFeed(path: string, doc: Document): 'for-you' | 'following' | null {
  const overlay = OVERLAY.test(path);
  if (!overlay) onHome = path === '/home';
  if (!onHome) return null;
  const selected = overlay ? -1 : selectedTab(doc);
  if (selected >= 0) lastTab = selected;
  return lastTab === FOR_YOU ? 'for-you' : lastTab === FOLLOWING ? 'following' : null;
}

/** Switches back to For You if X opened another feed. */
export function openForYou(doc: Document) {
  if (selectedTab(doc) > FOR_YOU) feedTabs(doc)[FOR_YOU]!.click();
}

/** True when there is an unsent post on the page, which a reload would lose. */
export const hasDraft = (doc: Document) =>
  [...doc.querySelectorAll('[role="textbox"][contenteditable="true"], textarea')].some((el) =>
    (el instanceof HTMLTextAreaElement ? el.value : el.textContent ?? '').trim(),
  );
