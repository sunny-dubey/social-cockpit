import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
vi.mock('wxt/browser', () => ({ browser: {} }));
import { readTimeline } from '../../lib/x-adapter';
import { newTimeline, timeline, type FakePost } from '../fixtures';
import { clean } from '../live/clean';

const POSTS: FakePost[] = [
  { id: '7001234567', handle: 'SecretPerson', text: 'private words', followers: 48_213, following: 731, followed: true, likes: 5_377, has: 'link' },
  { id: '7001234568', handle: 'OtherPerson', text: 'more words', followers: 91_442, following: 652, likes: 6_481, ad: true, has: 'quote' },
  { id: '7001234569', handle: 'ThirdPerson', text: 'an article', followers: 77_123, following: 843, likes: 9_214, article: 'own', has: 'quote link' },
];

describe('cleaning a real response', () => {
  for (const [name, data] of [['older', timeline(POSTS)], ['new', newTimeline(POSTS)]] as const) {
    it(`leaves nothing personal in the ${name} format`, () => {
      const raw = JSON.stringify({ data, SecretPerson: { note: 'x' }, '7001234567': 1, added_by_x: 'SecretPerson lives here', type: 'SecretPerson', email: 'a@b.co' });
      const safe = clean(raw);
      expect(safe).not.toMatch(/person|words|lives|a@b|someone|70012345|48213|91442|77123|731|5377|6481|9214|t\.co|twimg|"following":true/i);
    });
    it(`keeps what the filter reads in the ${name} format`, () => {
      const [before, after] = [JSON.stringify(data), clean(JSON.stringify(data))].map(readTimeline);
      expect(after!.unreadable).toBe(false);
      expect([...after!.contents.values()]).toEqual([...before!.contents.values()]);
      expect([...after!.articles.values()]).toEqual([...before!.articles.values()]);
      for (const part of ['accounts', 'likes', 'ads'] as const) expect(after![part].size).toBe(before![part].size);
      // An ad still points to its own post.
      expect([...after!.ads].every((id) => after!.likes.has(id))).toBe(true);
    });
  }
});

/** Cleaned samples of what X really sent. Make one with `npm run check:x -- --save`. */
const folder = new URL('../real/', import.meta.url);
const samples = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.json')) : [];

describe('real samples', () => {
  it.skipIf(samples.length)('has none yet: run "npm run check:x -- --save"', (test) => test.skip());
  it.each(samples)('reads every post in %s', (file) => {
    const raw = readFileSync(new URL(file, folder), 'utf8').trim();
    const { accounts, likes, ads, contents, unreadable } = readTimeline(raw);
    expect(unreadable).toBe(false);
    expect(likes.size).toBeGreaterThan(0);
    expect(accounts.size).toBeGreaterThan(0);
    expect([...accounts.values()].every(({ following }) => following !== undefined)).toBe(true);
    // Every post has a like count.
    expect([...contents.keys()].filter((id) => !likes.has(id))).toEqual([]);
    // Looser than the filter, so an ad marked in a new way is noticed.
    if (/"promoted\w*":\{/i.test(raw)) expect(ads.size).toBeGreaterThan(0);
  });
});
