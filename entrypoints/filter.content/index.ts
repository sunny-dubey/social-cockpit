import './style.css';
import { createFacts } from '../../lib/facts';
import { createPacer } from '../../lib/pacer';
import {
  currentFeed, findPosts, hasDraft, openForYou, READER_EVENT, readMe, readTimeline, type ShownPost,
} from '../../lib/x-adapter';
import {
  COUNT_REQUEST, DEFAULT_RANGE, loadRange, onRange, sameRange, shouldShow, suggestChange, type LiveCount, type MetPost, type PostFacts, type Range,
} from '../../lib/settings';
import { createNotice, type Notice } from './notice';

type How = 'gone' | 'space'; // 'space' hides a post but keeps its height

const HIDDEN = 'data-social-cockpit-hidden';
const BUSY = 'data-social-cockpit-busy';
const MAX_REMOVED_PER_MINUTE = 300;
const RETURN_KEY = 'social-cockpit:return-to-for-you';
// Gathers quick changes, so the feed changes once and not post by post.
const APPLY_DELAY_MS = 350;
// This many hidden posts in a row count as searching, until no new post has come for a while.
const SEARCH_AFTER = 10;
const SEARCH_QUIET_MS = 2_500;
// The message waits a moment, and then stays long enough to read, so it never just flashes.
const SEARCH_WAIT_MS = 500;
const SEARCH_STAY_MS = 1_500;
// X moves its rows over several frames after posts change.
const HOLD_MS = 600;
const RETURN_WINDOW_MS = 8_000;
const HEALTH_CHECK_MS = 5_000;
const REFRESH_RETRY_MS = 1_000;
const WARN_UNREADABLE = "Can't read account counts from X right now, so posts may not be filtered. X may have changed something.";
const WARN_STOPPED = "Can't read new posts from X right now, so they stay hidden. Refresh the page, or turn your filters off to see them.";
const WARN_NO_POSTS = "Can't find posts on this page, so nothing is being filtered. X may have changed its layout.";
const WARN_PAUSED = 'Stopped looking for more posts, so X is not overloaded. Use the button on your feed to go on.';

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  runAt: 'document_start',
  async main(ctx) {
    let range = DEFAULT_RANGE;
    let ready = false;
    let readOk = false;
    let warning: string | undefined; // shown in the panel
    const pacer = createPacer();
    const facts = createFacts();
    let me: string | undefined;
    // Posts met on the current feed since it was opened or the settings changed.
    const met = new Map<string, { post: MetPost; facts: PostFacts }>();
    let missed = 0; // hidden posts since the last one that fit
    let lastNew = 0;
    let updating = false;
    let searchSince = 0;
    let searchShown = 0; // when the message appeared, 0 while it is away
    let metFeed: LiveCount['feed'] = null;

    const howToHide = ({ id, handle }: ShownPost): How | null => {
      // Nothing shows until your settings are loaded, so a hidden post cannot flash by.
      if (!ready) return 'space';
      // If X's data has never made sense, show everything and say so.
      if (!facts.everRead()) return null;
      if ((handle === me && !range.articlesOnly) || shouldShow(facts.about(id, handle), range)) return null;
      const now = Date.now();
      return pacer.place(id || handle, now, MAX_REMOVED_PER_MINUTE);
    };

    /** Starts counting, and looking, from the beginning. */
    const startOver = () => {
      met.clear();
      missed = searchSince = searchShown = 0;
      pacer.reset();
    };

    const shownCount = () => [...met.values()].filter((m) => m.post.shown).length;
    const currentNotice = (): Notice | null => {
      if (!ready || !metFeed) return null;
      if (updating) return { kind: 'updating' };
      const counts = { found: shownCount(), checked: met.size };
      if (pacer.paused()) return { kind: 'paused', ...counts, tip: suggestChange([...met.values()].map((m) => m.facts), range) };
      const now = Date.now();
      const searching = missed >= SEARCH_AFTER && now - lastNew < SEARCH_QUIET_MS;
      searchSince = searching ? searchSince || now : 0;
      if (searching && now - searchSince >= SEARCH_WAIT_MS) searchShown ||= now;
      else if (!searching && now - searchShown >= SEARCH_STAY_MS) searchShown = 0;
      return searchShown ? { kind: 'searching', ...counts } : null;
    };
    /** The posts you can see, from the top. */
    const inView = () =>
      findPosts(document)
        .filter(({ post }) => !post.closest(`[${HIDDEN}]`))
        .map(({ id, post }) => ({ id, box: post.getBoundingClientRect() }))
        .filter(({ box }) => box.height > 0 && box.bottom > 60 && box.top < innerHeight)
        .sort((a, b) => a.box.top - b.box.top);
    let release = () => {};
    /** Makes a change while the post you are reading stays where it is, unless you scroll. */
    const holdPlace = (change: () => void) => {
      release();
      const before = scrollY > 0 ? inView() : [];
      change();
      if (!before.length) return;
      const until = performance.now() + HOLD_MS;
      const signal = new AbortController();
      release = () => signal.abort();
      for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'])
        addEventListener(type, release, { passive: true, capture: true, signal: signal.signal });
      const step = () => {
        if (signal.signal.aborted) return;
        if (performance.now() > until || ctx.isInvalid) return release();
        const tops = new Map<string, number>();
        for (const { id, post } of findPosts(document)) {
          const box = post.getBoundingClientRect();
          if (box.height > 0 && !post.closest(`[${HIDDEN}]`)) tops.set(id, box.top);
        }
        const kept = before.find(({ id }) => tops.has(id));
        const moved = kept ? tops.get(kept.id)! - kept.box.top : 0;
        if (Math.abs(moved) >= 1) scrollBy({ top: moved, behavior: 'instant' });
        requestAnimationFrame(step);
      };
      step();
    };
    const notice = createNotice(() => holdPlace(() => {
      pacer.reset();
      scan();
    }));
    let noticeTimer: number | undefined;
    const updateNotice = () => {
      notice.show(currentNotice());
      clearTimeout(noticeTimer);
      if (searchSince || searchShown) noticeTimer = ctx.setTimeout(updateNotice, 250);
    };

    const scan = () => {
      const hide = new Map<Element, How>();
      const feed = currentFeed(location.pathname, document);
      if (feed !== metFeed) {
        startOver();
        metFeed = feed;
      }
      if (feed) {
        me = readMe(document) ?? me;
        const keep = new Set<Element>();
        const failed: (ShownPost & { how: How })[] = [];
        for (const shown of findPosts(document)) {
          const how = howToHide(shown);
          const about = facts.about(shown.id, shown.handle);
          const key = shown.id || shown.handle;
          if (ready && !met.has(key)) {
            missed = how ? missed + 1 : 0;
            lastNew = Date.now();
          }
          if (ready) met.set(key, { post: { shown: !how, likes: about.likes, content: about.content, ...about.author }, facts: about });
          if (how) failed.push({ ...shown, how });
          else keep.add(shown.cell);
        }
        // In a thread, hide only the posts outside the range, unless all of them are.
        for (const { cell, post, how } of failed) {
          const target = keep.has(cell) ? post : cell;
          if (hide.get(target) !== 'space') hide.set(target, how);
        }
      }
      for (const el of document.querySelectorAll(`[${HIDDEN}]`)) if (!hide.has(el)) el.removeAttribute(HIDDEN);
      for (const [el, how] of hide) if (el.getAttribute(HIDDEN) !== how) el.setAttribute(HIDDEN, how);
      updateNotice();
    };

    // Say so when filtering stops working, instead of just showing everything.
    let badChecks = 0;
    ctx.setInterval(() => {
      if (!ready || document.hidden) return;
      if (!currentFeed(location.pathname, document)) return;
      const problem = !readOk ? (facts.everRead() ? WARN_STOPPED : WARN_UNREADABLE) : !findPosts(document).length ? WARN_NO_POSTS : undefined;
      badChecks = problem ? badChecks + 1 : 0;
      // Two checks in a row, so a slow page load does not raise a warning.
      if (!problem || badChecks >= 2) warning = problem;
    }, HEALTH_CHECK_MS);

    const onTimeline = (event: Event) => {
      const raw = (event as CustomEvent).detail;
      if (typeof raw !== 'string') return;
      const result = readTimeline(raw);
      facts.learn(result);
      if (result.unreadable) readOk = false;
      else if (result.accounts.size) readOk = true;
      scan();
    };
    // Listen before anything async, so the first timeline is not missed.
    document.addEventListener(READER_EVENT, onTimeline);

    const onMessage = (message: unknown, _sender: unknown, respond: (count: LiveCount) => void) => {
      if (message !== COUNT_REQUEST) return;
      respond({
        feed: metFeed, warning: pacer.paused() ? WARN_PAUSED : warning,
        shown: shownCount(), total: met.size, posts: [...met.values()].slice(-400).map((m) => m.post),
      });
    };
    browser.runtime.onMessage.addListener(onMessage);

    const observer = new MutationObserver(scan);
    observer.observe(document, {
      childList: true, subtree: true, attributes: true, // X can reuse a post's box for another post, which only changes its links.
      attributeFilter: ['aria-selected', 'data-href', 'href'],
    });

    for (const type of ['scroll', 'resize'] as const) ctx.addEventListener(window, type, notice.place, { passive: true });

    /** Returns false when now is not a good time: another page, an open window or an unsent post. */
    const refresh = () => {
      const feed = currentFeed(location.pathname, document);
      if (!feed || location.pathname !== '/home' || hasDraft(document)) return false;
      if (feed === 'for-you') sessionStorage.setItem(RETURN_KEY, '1');
      location.reload();
      return true;
    };
    // After our own reload, X may reopen on Following. Go back, unless you click something first.
    if (sessionStorage.getItem(RETURN_KEY)) {
      sessionStorage.removeItem(RETURN_KEY);
      const timer = ctx.setInterval(() => openForYou(document), 250);
      const stop = () => clearInterval(timer);
      ctx.setTimeout(stop, RETURN_WINDOW_MS);
      document.addEventListener('pointerdown', stop, { once: true, capture: true });
    }

    let next: Range | undefined;
    let applyTimer: number | undefined;
    const apply = () => {
      range = next!;
      updating = false;
      holdPlace(() => {
        startOver();
        scan();
      });
      document.documentElement.removeAttribute(BUSY);
    };
    const stopWatching = onRange((changed) => {
      if (!updating && sameRange(changed, range)) return;
      next = changed;
      if (!ready) return; // applied once the first settings are in
      // The old settings stay in force until all posts can change together.
      updating = true;
      if (metFeed) document.documentElement.setAttribute(BUSY, '');
      updateNotice();
      clearTimeout(applyTimer);
      applyTimer = ctx.setTimeout(apply, APPLY_DELAY_MS);
    });
    ctx.onInvalidated(() => {
      observer.disconnect();
      notice.remove();
      document.documentElement.removeAttribute(BUSY);
      document.removeEventListener(READER_EVENT, onTimeline);
      try {
        stopWatching();
      } catch { /* the extension is already gone */ }
      // Updating the extension cuts it off from open pages. Refresh, so filtering does not silently stop.
      if (refresh()) return;
      // Timers from `ctx` no longer run here, so this one is the page's own.
      const retry = setInterval(() => {
        if (refresh()) clearInterval(retry);
      }, REFRESH_RETRY_MS);
    });

    try {
      const saved = await loadRange();
      range = next ?? saved;
    } finally {
      ready = true;
      scan();
    }
  },
});
