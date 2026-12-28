import { addContent, type Content, type Counts, type PostFacts } from './settings';
import type { ReadResult } from './x-adapter';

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
    },
    follows: (handle: string) => follows.has(handle),
    about: (id: string, handle: string): PostFacts => ({
      author: accounts.get(handle), likes: likes.get(id), content: contents.get(id),
      isAd: ads.has(id), isArticle: articles.has(id),
    }),
  };
}
