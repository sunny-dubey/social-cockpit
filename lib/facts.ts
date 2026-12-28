import { addContent, FILTERS, ratioOf, type Content, type Counts, type Filter, type PostFacts } from './settings';
import type { ReadResult } from './x-adapter';

// A count is missing for good, and not just now and then, when hardly any of the latest posts have it.
const LATEST = 20;
const ENOUGH = 5;
const HARDLY = 0.1;

/**
 * Everything X has told us about posts and people since the page loaded. The first number for a
 * post or person is kept, so a post never appears or vanishes while you read. A page reload
 * starts over with fresh numbers.
 */
export function createFacts() {
  const accounts = new Map<string, Counts>();
  const follows = new Set<string>();
  const likes = new Map<string, number>();
  const ads = new Set<string>();
  const articles = new Set<string>();
  const contents = new Map<string, Content>();
  /** For each count, whether X gave it for the latest posts. */
  const given: Record<Filter, boolean[]> = { Followers: [], Following: [], Ratio: [], Likes: [] };
  let everRead = false;
  return {
    /** False until X has sent something we understand. */
    everRead: () => everRead,
    learn(r: ReadResult) {
      if (!r.unreadable && r.accounts.size) everRead = true;
      for (const [handle, next] of r.accounts) {
        const known = accounts.get(handle);
        accounts.set(handle, {
          followers: known?.followers ?? next.followers,
          following: known?.following ?? next.following,
        });
      }
      for (const handle of r.follows) follows.add(handle);
      for (const [id, count] of r.likes) if (!likes.has(id)) likes.set(id, count);
      for (const id of r.ads) ads.add(id);
      for (const [id, isArticle] of r.articles) if (isArticle) articles.add(id);
      for (const [id, content] of r.contents) contents.set(id, addContent(content, contents.get(id)));
      for (const [id, handle] of r.authors) {
        given.Likes.push(likes.has(id));
        // Without a handle there is no telling whether the author's counts came.
        if (!handle) continue;
        given.Followers.push(accounts.get(handle)?.followers !== undefined);
        given.Following.push(accounts.get(handle)?.following !== undefined);
        given.Ratio.push(ratioOf(accounts.get(handle)) !== undefined);
      }
      for (const kind of FILTERS) given[kind] = given[kind].slice(-LATEST);
    },
    /** The counts X has stopped giving, or gives in a way we cannot read. */
    missing: (): Filter[] => FILTERS.filter((kind) => given[kind].length >= ENOUGH && given[kind].filter(Boolean).length < given[kind].length * HARDLY),
    /** Whether X has sent this post in a way we understand. */
    knows: (id: string) => contents.has(id),
    follows: (handle: string) => follows.has(handle),
    about: (id: string, handle: string): PostFacts => ({
      author: accounts.get(handle), likes: likes.get(id), content: contents.get(id),
      isAd: ads.has(id), isArticle: articles.has(id),
    }),
  };
}
