import './style.css';
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createFacts } from '../../lib/facts';
import { createPacer } from '../../lib/pacer';
import {
  currentFeed, findNewPosts, findPlaceholder, findPosts, hasDraft, matters, MAY_READ_EVENT, openForYou, READER_EVENT, readMe, readTimeline, stillShows, type ShownPost,
} from '../../lib/x-adapter';
import {
  COUNT_REQUEST, DEFAULT_RANGE, describePaused, FILTERS, hasAgreed, loadRange, onAgreed, onRange, sameRange, shouldShow, suggestChange, withoutMissing, type LiveCount, type MetPost, type PostFacts, type Range,
} from '../../lib/settings';
import { createNotice, PHONE_WIDTH, type Notice, type Room } from './notice';

type How = 'gone' | 'space'; // 'space' hides a post but keeps its height

const HIDDEN = 'data-social-cockpit-hidden';
const BUSY = 'data-social-cockpit-busy';
const STRETCH = 'data-social-cockpit-stretch';
const FEED = 'data-social-cockpit-feed';
const DIM = 'data-social-cockpit-dim';
// On a post that shows, in a thread where the post right after or before it is hidden.
const LAST = 'data-social-cockpit-last';
const REPLY_TO = 'data-social-cockpit-reply-to';
const MAX_REMOVED_PER_MINUTE = 300;
const RETURN_KEY = 'social-cockpit:return-to-for-you';
// Gathers quick changes, so the feed changes once and not post by post.
const APPLY_DELAY_MS = 150;
// This many hidden posts in a row count as searching, until no new post has come for a while.
const SEARCH_AFTER = 10;
const SEARCH_QUIET_MS = 2_500;
// After this many posts with none that fit, say which filter is in the way, so the feed is never just empty.
const EMPTY_AFTER = 50;
// The message waits a moment, and then stays long enough to read, so it never just flashes.
const SEARCH_WAIT_MS = 500;
const SEARCH_STAY_MS = 1_500;
// After the sky goes, the small bubble waits this long, so one does not turn into the other.
const BUBBLE_AFTER_SKY_MS = 1_500;
// X loads more only when the end of its list comes near, or posts are added. When the few posts that fit all fit on
// the screen, neither happens again. Making the last row tall for a moment moves the end away and back.
const NUDGE_AFTER_MS = 1_500; // without a new post; longer after each try that brings nothing
const NUDGE_FOR_MS = 200;
const FAST_NUDGES = 4;
// When those bring nothing, X has run out for now. It keeps being asked, but gently, as new posts can always arrive.
const SLOW_NUDGE_MS = 10_000;
const SLOWEST_NUDGE_MS = 30_000;
// After a pause for loading a lot at once, go on by itself if you are still waiting for posts.
const REST_MS = 30_000;
const OPEN_NEW_EVERY_MS = 3_000;
const NEAR_TOP = 100;
const NEAR_END_SCREENS = 1.75; // X's own number
// The sky needs this much empty feed. With less, X's own loading sign is enough.
const MIN_ROOM = 150;
// On a phone, X's own bar covers the bottom of the screen.
const PHONE_BAR = 60;
// X first puts a new row far down the page, and moves it up a moment later. The sky waits for that.
const ROOM_STAYS_MS = 400;
// The screen can be empty with the next post waiting below it. A moment of that is normal while you scroll fast.
const BLANK_MS = 150;
// X moves its rows over several frames after posts change.
const HOLD_MS = 600;
// X also moves rows without changing anything we listen for. While the sky shows, or you scroll, look this often, so the
// sky neither covers posts that arrive nor comes late to an empty screen.
const LOOK_AGAIN_MS = 100;
// After you change a filter, "Updating…" stays this long if no post shows yet, so the sky does not flash before the first one.
const SETTLE_MS = 500;
// Working out the tip goes through every post met, which adds up on a long scroll.
const TIP_EVERY_MS = 1_000;
// When you open a post, X keeps the feed on the screen until the next page is ready. Hidden posts stay hidden that long.
const LEAVE_MS = 2_000;
const RETURN_WINDOW_MS = 8_000;
const HEALTH_CHECK_MS = 5_000;
const REFRESH_RETRY_MS = 1_000;
const WARN_UNREADABLE = "Can't read account counts from X right now, so posts may not be filtered. X may have changed something.";
const WARN_STOPPED = "Can't read some posts from X right now, so those show without being filtered. X may have changed something.";
const WARN_NO_POSTS = "Can't find posts on this page, so nothing is being filtered. X may have changed its layout.";
const WARN_PAUSED = 'Stopped looking for more posts, so X is not overloaded. Use the button on your feed to go on.';

/** Returns false when now is not a good time: another page, an open window or an unsent post. */
const refreshFeed = () => {
  const feed = currentFeed(location.pathname, document);
  if (!feed || location.pathname !== '/home' || hasDraft(document)) return false;
  if (feed === 'for-you') sessionStorage.setItem(RETURN_KEY, '1');
  location.reload();
  return true;
};

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  runAt: 'document_start',
  async main(ctx) {
    const agreed = await hasAgreed();
    if (!agreed) {
      // Leave X as it is. Once you agree, open the page again, because what it already loaded was not read.
      document.dispatchEvent(new CustomEvent(MAY_READ_EVENT, { detail: false }));
      onAgreed(() => {
        const retry = ctx.setInterval(() => {
          if (refreshFeed()) clearInterval(retry);
        }, REFRESH_RETRY_MS);
        if (refreshFeed()) clearInterval(retry);
      });
      return;
    }
    let range = DEFAULT_RANGE;
    let ready = false;
    let readOk = false;
    let warning: string | undefined; // shown in the panel
    const pacer = createPacer();
    const facts = createFacts();
    // Posts that show because we could not tell. They stay, so they do not vanish while you read once X can be read again.
    const unsure = new Set<string>();
    let me: string | undefined;
    // Posts met on the current feed since it was opened or the settings changed.
    const met = new Map<string, { post: MetPost; facts: PostFacts }>();
    let shownCount = 0; // how many of them are showing
    let tip: { at: number; text: string } | undefined;
    let missed = 0; // hidden posts since the last one that fit
    let lastNew = 0;
    let updating = false;
    let nudges = 0; // since the last new post
    let lastNudge = 0;
    let pausedAt = 0;
    let lastOpened = 0;
    let searchSince = 0;
    let searchShown = 0; // when the message appeared, 0 while it is away
    let metFeed: LiveCount['feed'] = null;
    let leftAt = -Infinity; // when you last went from the feed to another page
    const hiddenFor = new WeakMap<Element, ShownPost>(); // a post each hidden box was hidden for

    const howToHide = ({ id, handle }: ShownPost): How | null => {
      // Nothing shows until your settings are loaded, so a hidden post cannot flash by.
      if (!ready) return 'space';
      // If X's data has never made sense, show everything and say so.
      if (!facts.everRead()) return null;
      const about = facts.about(id, handle);
      const key = id || handle;
      if ((handle === me && !range.articlesOnly) || shouldShow(about, range) || unsure.has(key)) return null;
      const canTell = (readOk || facts.knows(id)) && !shouldShow(about, withoutMissing(range, about, readOk ? facts.missing() : FILTERS));
      if (canTell) return pacer.place(key, Date.now(), MAX_REMOVED_PER_MINUTE);
      unsure.add(key);
      return null;
    };

    /** How to hide each post, with null for the ones that show. */
    const decide = (posts: ShownPost[], feed: LiveCount['feed']) => {
      const hows = new Map(posts.map((shown) => [shown, howToHide(shown)]));
      // Articles come from anyone, so there a hidden reply changes nothing.
      if (!ready || feed !== 'following' || range.articlesOnly) return hows;
      // Following shows a stranger's post because someone you follow replied to it. With the reply hidden, the post goes too.
      const below = new Map<Element, { author: string; shows: boolean }>(); // the end of each thread, and whether any later post shows
      for (const shown of [...posts].reverse()) {
        const { cell, id, handle } = shown;
        const thread = below.get(cell);
        const belongs = !thread || thread.shows || handle === thread.author || handle === me || facts.follows(handle);
        if (!belongs && !hows.get(shown)) hows.set(shown, pacer.place(id || handle, Date.now(), MAX_REMOVED_PER_MINUTE));
        below.set(cell, { author: thread?.author ?? handle, shows: !!thread?.shows || !hows.get(shown) });
      }
      return hows;
    };

    /** Starts counting, and looking, from the beginning. */
    const startOver = () => {
      met.clear();
      for (const id of unsure) if (facts.knows(id)) unsure.delete(id);
      shownCount = 0;
      tip = undefined;
      missed = searchSince = searchShown = roomSince = bubbleFrom = nudges = pausedAt = 0;
      skyUp = false;
      settleUntil = blankSince = 0;
      pacer.reset();
    };

    let roomSince = 0; // 0 while there is no room
    let bubbleFrom = 0;
    let skyUp = false; // the looking message is showing as the sky
    let lastRoom: { at: number; room: Room } | undefined;
    let blankSince = 0; // 0 while a row is on the screen
    let settleUntil = 0; // when "Updating…" gives way to the sky
    let updatingSky = false; // the sky was up when you changed a filter, so it stays
    // A row being stretched still ends where its post does.
    const end = (row: Element) => ((row.hasAttribute(STRETCH) && row.firstElementChild) || row).getBoundingClientRect().bottom;
    /** Whether a row with something in it, such as a post or accounts to follow, is in this part of the screen. */
    const isTaken = (rows: Element[], top: number, bottom: number) =>
      rows.some((row) => {
        if (row.hasAttribute(HIDDEN)) return false;
        const box = row.getBoundingClientRect();
        return box.height > 0 && box.top < bottom - 1 && end(row) > top + 1 && !!row.querySelector('a, button, [role="article"]');
      });
    /** The empty part of the feed below the last post that shows, if there is enough of it. Only in X's rebuilt layout. */
    const findRoom = (placeholder = findPlaceholder(document)): Room | null => {
      const list = placeholder ?? document.querySelector(`li[${HIDDEN}]`)?.parentElement;
      if (!metFeed || !list) return null;
      const { left, width, top: start } = list.getBoundingClientRect();
      const rows = placeholder ? [] : [...list.children].filter((row) => !row.hasAttribute(HIDDEN));
      const last = rows.reduce((low, row) => Math.max(low, end(row)), start);
      const tabs = Math.max(document.querySelector('[role="tablist"]')?.getBoundingClientRect().bottom ?? 0, 0);
      // Scrolled past the last post, the whole screen is empty, so the room starts right under the tabs.
      const now = performance.now();
      const bottom = innerHeight - (innerWidth < PHONE_WIDTH ? PHONE_BAR : 0);
      const blank = !placeholder && !pacer.paused() && !rows.some((row) => {
        const box = row.getBoundingClientRect();
        return box.height > 0 && box.bottom > tabs && box.top < bottom;
      });
      blankSince = blank ? blankSince || now : 0;
      // The next post can wait below the screen while you scroll. The sky fills the screen until it comes into view, and does not blink.
      const fill = blank && ((!!lastRoom && now - lastRoom.at < ROOM_STAYS_MS) || now - blankSince >= BLANK_MS);
      const top = Math.max(fill ? start : last, tabs);
      const height = bottom - top;
      const fits = height >= MIN_ROOM;
      if (!fits && (!lastRoom || now - lastRoom.at >= ROOM_STAYS_MS)) return null;
      // Menus and windows open over the feed. Checked last, because looking for one searches the whole page.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return null;
      if (fits) lastRoom = { at: now, room: { left, top, width, height } };
      if (!lastRoom || now - lastRoom.at >= ROOM_STAYS_MS) return null;
      // Something has taken the place already.
      const { room } = lastRoom;
      if (lastRoom.at !== now && isTaken(rows, room.top, room.top + room.height)) lastRoom = undefined;
      return lastRoom ? room : null;
    };
    const currentTip = () => {
      const now = Date.now();
      if (!tip || now - tip.at >= TIP_EVERY_MS) {
        const change = suggestChange([...met.values()].map((m) => m.facts), range);
        tip = { at: now, text: change ?? (range.articlesOnly ? 'Articles are rare. Turn off Articles only to see the rest.' : 'Try turning off a filter.') };
      }
      return tip.text;
    };
    const currentNotice = (placeholder: Element | null, space: Room | null): Notice | null => {
      if (!metFeed) return null;
      if (placeholder) return space && { kind: 'loading' };
      if (!ready) return null;
      if (updating) return { kind: 'updating', sky: updatingSky };
      if (Date.now() < settleUntil && !inView().length) return { kind: 'updating', sky: false };
      const counts = { found: shownCount, checked: met.size };
      const room = !!space;
      // Near the top it goes on by itself. Further down it waits for the button.
      if (pacer.paused()) return room && scrollY <= NEAR_TOP ? { kind: 'resting', tip: currentTip() } : { kind: 'paused', ...counts, tip: currentTip() };
      if (!shownCount && met.size >= EMPTY_AFTER) return { kind: 'empty', checked: met.size, tip: currentTip() };
      const now = Date.now();
      if (room && nudges >= FAST_NUDGES) {
        // Say how it is going, unless most posts fit and this is simply the end of the feed.
        return shownCount * 5 < met.size ? { kind: 'few', ...counts, tip: currentTip() } : null;
      }
      if (room) {
        roomSince ||= now;
        searchSince ||= now;
        searchShown = 0;
        // X moves its rows for a moment after a change, so a gap must last. With no posts at all, there is nothing to wait for.
        skyUp ||= now - roomSince >= SEARCH_WAIT_MS || !inView().length;
        return skyUp ? { kind: 'searching', sky: true } : null;
      }
      if (skyUp) bubbleFrom = now + BUBBLE_AFTER_SKY_MS;
      if (roomSince) searchSince = 0;
      roomSince = 0;
      skyUp = false;
      const searching = missed >= SEARCH_AFTER && now - lastNew < SEARCH_QUIET_MS;
      searchSince = searching ? searchSince || now : 0;
      if (searching && now - searchSince >= SEARCH_WAIT_MS && now >= bubbleFrom) searchShown ||= now;
      else if (!searching && now - searchShown >= SEARCH_STAY_MS) searchShown = 0;
      return searchShown ? { kind: 'searching', sky: false } : null;
    };
    /** The posts you can see, from the top. */
    const inView = () =>
      findPosts(document)
        .filter(({ post }) => !post.closest(`[${HIDDEN}]`))
        .map((shown) => ({ ...shown, box: shown.post.getBoundingClientRect() }))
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
      /** Where a post is now, if it shows. */
      const topOf = (post: Element) => {
        const box = post.getBoundingClientRect();
        return box.height > 0 && !post.closest(`[${HIDDEN}]`) ? box.top : undefined;
      };
      const step = () => {
        if (signal.signal.aborted) return;
        if (performance.now() > until || ctx.isInvalid) return release();
        let kept = before.find((shown) => stillShows(shown) && topOf(shown.post) !== undefined);
        if (!kept) {
          // X may have drawn the posts again in other boxes, so look for them once more.
          const boxes = new Map(findPosts(document).map(({ id, post }) => [id, post]));
          for (const shown of before) shown.post = boxes.get(shown.id) ?? shown.post;
          kept = before.find(({ id, post }) => boxes.has(id) && topOf(post) !== undefined);
        }
        const moved = kept ? topOf(kept.post)! - kept.box.top : 0;
        if (Math.abs(moved) >= 1) scrollBy({ top: moved, behavior: 'instant' });
        requestAnimationFrame(step);
      };
      step();
    };
    const lookForMore = () => holdPlace(() => {
      pacer.reset();
      tip = undefined;
      nudges = pausedAt = 0;
      scan();
      nudge();
    });
    const notice = createNotice(lookForMore, findRoom);
    let noticeTimer: number | undefined;
    let skyFrame = 0;
    /** Looks at every frame while the sky shows, so it is gone before anything under it is drawn. This only measures X's few rows. */
    const watchSky = () => {
      cancelAnimationFrame(skyFrame);
      const list = document.querySelector(`li[${HIDDEN}]`)?.parentElement;
      if (!list || ctx.isInvalid) return;
      skyFrame = requestAnimationFrame(() => {
        const sky = notice.sky();
        if (!sky) return;
        if (isTaken([...list.children], sky.top, sky.bottom)) updateNotice();
        else watchSky();
      });
    };
    const updateNotice = () => {
      // Measuring makes the browser lay out the page, so do it once and share the answer.
      const placeholder = metFeed && findPlaceholder(document);
      const room = metFeed && (ready || placeholder) ? findRoom(placeholder) : null;
      notice.show(currentNotice(placeholder, room), room);
      clearTimeout(noticeTimer);
      noticeTimer = undefined;
      if (notice.sky()) watchSky();
      if (room || blankSince || Date.now() < settleUntil) noticeTimer = ctx.setTimeout(updateNotice, LOOK_AGAIN_MS);
      else if (searchSince || searchShown) noticeTimer = ctx.setTimeout(updateNotice, 250);
    };

    const scan = () => {
      const hide = new Map<Element, How>();
      const last = new Set<Element>();
      const replyTo = new Map<Element, string>();
      const feed = currentFeed(location.pathname, document);
      if (feed !== metFeed) {
        startOver();
        if (!feed && location.pathname !== '/home') {
          leftAt = performance.now();
          ctx.setTimeout(scan, LEAVE_MS + 50);
        }
        lastRoom = undefined;
        metFeed = feed;
        document.documentElement.toggleAttribute(FEED, !!feed);
      }
      if (feed) {
        me = readMe(document) ?? me;
        const keep = new Set<Element>();
        const failed: (ShownPost & { how: How })[] = [];
        const posts = findPosts(document);
        for (const [shown, how] of decide(posts, feed)) {
          const about = facts.about(shown.id, shown.handle);
          const key = shown.id || shown.handle;
          if (ready && !met.has(key)) {
            missed = how ? missed + 1 : 0;
            lastNew = Date.now();
            nudges = 0;
          }
          if (ready) shownCount += Number(!how) - Number(met.get(key)?.post.shown ?? false);
          if (ready) met.set(key, { post: { shown: !how, likes: about.likes, content: about.content, ...about.author }, facts: about });
          if (how) failed.push({ ...shown, how });
          else keep.add(shown.cell);
        }
        // In a thread, hide only the posts outside the range, unless all of them are.
        for (const { how, ...shown } of failed) {
          const { cell, post } = shown;
          const target = keep.has(cell) ? post : cell;
          hiddenFor.set(target, shown);
          if (hide.get(target) !== 'space') hide.set(target, how);
        }
        // X joins the posts of a thread with a line. Without its neighbor, a post would seem joined to an unrelated one.
        let before: ShownPost | undefined;
        for (const shown of posts) {
          if (before?.cell === shown.cell && keep.has(shown.cell)) {
            const [above, below] = [hide.has(before.post), hide.has(shown.post)];
            if (below && !above) last.add(before.post);
            // The words go on the part inside, which is where the style can read them.
            const inside = shown.post.querySelector('article');
            if (above && !below && inside) replyTo.set(inside, `Replying to @${before.handle}`);
          }
          before = shown;
        }
      }
      const leaving = !feed && performance.now() - leftAt < LEAVE_MS;
      /** Whether this is still the feed you are leaving, and not a box X now uses for the next page. */
      const stays = (el: Element) => {
        const shown = leaving && hiddenFor.get(el);
        return !!shown && stillShows(shown);
      };
      for (const el of document.querySelectorAll(`[${HIDDEN}]`)) if (!hide.has(el) && !stays(el)) el.removeAttribute(HIDDEN);
      for (const [el, how] of hide) if (el.getAttribute(HIDDEN) !== how) el.setAttribute(HIDDEN, how);
      for (const el of document.querySelectorAll(`[${LAST}]`)) if (!last.has(el) && !leaving) el.removeAttribute(LAST);
      for (const el of last) el.toggleAttribute(LAST, true);
      for (const el of document.querySelectorAll(`[${REPLY_TO}]`)) if (!replyTo.has(el) && !leaving) el.removeAttribute(REPLY_TO);
      for (const [el, words] of replyTo) if (el.getAttribute(REPLY_TO) !== words) el.setAttribute(REPLY_TO, words);
      updateNotice();
    };

    /** Gets X to load more when hiding posts has left too little to scroll. */
    const nudge = () => {
      const { scrollHeight } = document.documentElement;
      if (!ready || !metFeed || updating || pacer.paused() || document.hidden) return;
      if (scrollHeight - scrollY - innerHeight > innerHeight * NEAR_END_SCREENS) return;
      const row = [...document.querySelectorAll(`li[${HIDDEN}='gone']`)].at(-1)?.parentElement?.lastElementChild;
      const now = Date.now();
      const wait = nudges < FAST_NUDGES ? NUDGE_AFTER_MS * (nudges + 1) : Math.min(SLOW_NUDGE_MS * (nudges - FAST_NUDGES + 1), SLOWEST_NUDGE_MS);
      if (!row || now - Math.max(lastNew, lastNudge) < wait) return;
      nudges++;
      lastNudge = now;
      row.setAttribute(STRETCH, '');
      ctx.setTimeout(() => row.removeAttribute(STRETCH), NUDGE_FOR_MS);
    };
    /** While you wait for posts, does what you would do: opens the new posts X holds back, and goes on after a pause. */
    const goOn = () => {
      const now = Date.now();
      pausedAt = pacer.paused() ? pausedAt || now : 0;
      if (updating || !findRoom() || scrollY > NEAR_TOP) return;
      if (pausedAt && now - pausedAt >= REST_MS) return lookForMore();
      const button = pausedAt || now - lastOpened < OPEN_NEW_EVERY_MS ? null : findNewPosts(document);
      if (!button) return;
      lastOpened = now;
      button.click();
    };
    ctx.setInterval(() => {
      if (!ready || !metFeed || document.hidden) return;
      nudge();
      goOn();
      updateNotice();
    }, 500);

    // Say so when filtering stops working, instead of just showing everything.
    let badChecks = 0;
    ctx.setInterval(() => {
      if (!ready || document.hidden) return;
      if (!currentFeed(location.pathname, document)) return;
      const problem = !facts.everRead() ? WARN_UNREADABLE : describePaused(range, facts.missing()) ?? (!readOk ? WARN_STOPPED : undefined) ?? (!findPosts(document).length ? WARN_NO_POSTS : undefined);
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
    document.dispatchEvent(new CustomEvent(MAY_READ_EVENT, { detail: true }));

    const onMessage = (message: unknown, _sender: unknown, respond: (count: LiveCount) => void) => {
      if (message !== COUNT_REQUEST) return;
      respond({
        feed: metFeed, warning: pacer.paused() && !findRoom() ? WARN_PAUSED : warning,
        shown: shownCount, total: met.size, posts: [...met.values()].slice(-400).map((m) => m.post),
      });
    };
    browser.runtime.onMessage.addListener(onMessage);

    let dim = false;
    /** In the Android app this can run before the page has its first element, so the observer calls it again. */
    const paint = (on = dim) => {
      dim = on;
      const page = document.documentElement;
      if (page && page.hasAttribute(DIM) !== dim) page.toggleAttribute(DIM, dim);
    };

    let lastPath = location.pathname;
    const observer = new MutationObserver((changes) => {
      paint();
      const moved = location.pathname !== lastPath;
      lastPath = location.pathname;
      if (moved || changes.some(matters)) scan();
    });
    observer.observe(document, {
      childList: true, subtree: true, attributes: true, // X can reuse a post's box for another post, which only changes its links.
      attributeFilter: ['aria-selected', 'data-href', 'href'],
    });

    for (const type of ['scroll', 'resize'] as const) ctx.addEventListener(window, type, notice.place, { passive: true });
    let scrollTimer: number | undefined;
    ctx.addEventListener(window, 'scroll', () => {
      if (scrollTimer !== undefined) return;
      scrollTimer = ctx.setTimeout(() => {
        scrollTimer = undefined;
        updateNotice();
      }, LOOK_AGAIN_MS);
    }, { passive: true });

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
      const reading = scrollY > innerHeight ? inView().map(({ id }) => id) : [];
      holdPlace(() => {
        startOver();
        if (!updatingSky) settleUntil = Date.now() + SETTLE_MS;
        scan();
      });
      // Far down, with nothing left of what you were reading, there would only be a gap. The first posts that fit are at the top.
      if (reading.length && !findPosts(document).some(({ id, post }) => reading.includes(id) && !post.closest(`[${HIDDEN}]`))) {
        release();
        scrollTo({ top: 0, behavior: 'instant' });
      }
      document.documentElement.removeAttribute(BUSY);
    };
    const stopWatching = onRange((changed) => {
      paint(changed.dim);
      if (!updating && sameRange(changed, range)) return;
      next = changed;
      if (!ready) return; // applied once the first settings are in
      // The old settings stay in force until all posts can change together.
      if (!updating) updatingSky = !!notice.sky();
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
      document.documentElement.removeAttribute(FEED);
      document.documentElement.removeAttribute(DIM);
      document.querySelector(`[${STRETCH}]`)?.removeAttribute(STRETCH);
      document.removeEventListener(READER_EVENT, onTimeline);
      try {
        stopWatching();
      } catch { /* the extension is already gone */ }
      // Updating the extension cuts it off from open pages. Refresh, so filtering does not silently stop.
      if (refreshFeed()) return;
      // Timers from `ctx` no longer run here, so this one is the page's own.
      const retry = setInterval(() => {
        if (refreshFeed()) clearInterval(retry);
      }, REFRESH_RETRY_MS);
    });

    try {
      const saved = await loadRange();
      range = next ?? saved;
      paint(range.dim);
    } finally {
      ready = true;
      scan();
    }
  },
});
