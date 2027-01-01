import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { newTimeline, timeline, type FakePost } from '../fixtures';

const POSTS: FakePost[] = [
  { id: '101', handle: 'goodfit', text: 'Kubernetes tips', followers: 5000, following: 300, likes: 40, has: 'image' },
  { id: '102', handle: 'tiny', text: 'hello', followers: 12, following: 80, likes: 20 },
  { id: '103', handle: 'huge', text: 'viral', followers: 9_000_000, following: 10, has: 'link', likes: 500 },
  { id: '104', handle: 'friend', text: 'small friend', followers: 20, following: 30, followed: true, likes: 30, has: 'quote' },
  { id: '105', handle: 'spammy', text: 'big giveaway today', followers: 5000, following: 300, likes: 4 },
  { id: '106', handle: 'brand', text: 'Buy now', followers: 5000, following: 300, likes: 90, ad: true },
  { id: '107', handle: 'writer', text: 'My long read', followers: 9_000_000, following: 10, likes: 2, article: 'own' },
];
const url = '/i/api/graphql/abc/HomeTimeline';

// Renders like X: requests the timeline by XHR, then draws one cell per post.
const page$ = `<!doctype html><title>mock</title>
<a data-testid="AppTabBar_Profile_Link" href="/tester">Me</a>
<div data-testid="primaryColumn"><div role="tablist">
<div role="tab" aria-selected="true" id="foryou">For you</div><div role="tab" aria-selected="false" id="following">Following</div><div role="tab" aria-selected="false" id="list1">A list</div></div>
<div id="list"></div></div>
<script>
const tabs=[...document.querySelectorAll('[role=tab]')];
tabs.forEach(t=>t.onclick=()=>tabs.forEach(o=>o.setAttribute('aria-selected',String(o===t))));
window.draw=(posts)=>{for(const p of posts){const d=document.createElement('div');d.dataset.testid='cellInnerDiv';d.id='p'+p.id;
d.innerHTML='<article data-testid="tweet"><div data-testid="User-Name"><a href="/'+p.handle+'">'+p.handle+'</a><a href="/'+p.handle+'/status/'+p.id+'"><time>1h</time></a></div><div data-testid="tweetText"></div></article>';
d.querySelector('[data-testid=tweetText]').textContent=p.text;list.append(d)}};
window.load=(u)=>{const x=new XMLHttpRequest();x.open('GET',u);x.onload=()=>{const j=JSON.parse(x.responseText);
draw(j.data.home.home_timeline_urt.instructions[0].entries.map(e=>{const r=e.content.itemContent.tweet_results.result;return{id:r.rest_id,handle:r.core.user_results.result.core.screen_name,text:r.legacy.full_text}}))};x.send()};
load('${url}');
</script>`;

// X's rebuilt site: fetch instead of XHR, list items, and no data-testid markers.
const newPage$ = `<!doctype html><title>mock</title><nav><a aria-label="Profile" href="/tester">Me</a></nav>
<div role="tablist"><button role="tab" aria-selected="true">For you</button><button role="tab" aria-selected="false">Following</button></div>
<ul id="list"></ul>
<script>
fetch('/graphql/abc/HomeTimeline?new=1').then(r=>r.json()).then(j=>{for(const {tweet_results:{result:t}} of j.data.posts){
const h=t.core.user_results.result.core.screen_name,li=document.createElement('li');li.id='p'+t.rest_id;
li.innerHTML='<article role="none"><div role="article" data-href="/'+h+'/status/'+t.rest_id+'"><div id="r'+t.rest_id+'-author"><a href="/'+h+'">'+h+'</a></div><span id="r'+t.rest_id+'-text"></span></div></article>';
li.querySelector('span').textContent=t.details.full_text;list.append(li)}
// Put the good post and the tiny account's reply in one item, like a thread.
p101.append(p102.firstChild);p102.remove();p101.lastChild.id='p102'});
</script>`;

let context: BrowserContext;
let x: Page;
let panel: Page;
let flood: FakePost[] = [];

test.beforeEach(async () => {
  const dir = resolve('.output/chrome-mv3');
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  // Nothing in this test reaches the real X.
  await context.route('https://x.com/**', (route) => {
    const u = route.request().url();
    if (u.includes('page=2')) return route.fulfill({ json: timeline(flood) });
    if (u.includes('page=3')) return route.fulfill({ json: timeline(POSTS.map((p) => ({ ...p, followers: 1, likes: 0 }))) });
    if (u.includes('new=1')) return route.fulfill({ json: newTimeline(POSTS) });
    if (u.endsWith('?layout=new')) return route.fulfill({ contentType: 'text/html', body: newPage$ });
    if (u.endsWith('?layout=unknown')) return route.fulfill({ contentType: 'text/html', body: '<p>Something new</p>' });
    if (u.includes('/graphql/')) return route.fulfill({ json: timeline(POSTS) });
    return route.fulfill({ contentType: 'text/html', body: page$ });
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/sidepanel.html`);
  // Most tests use this range. A new install starts without one.
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ agreed: true, settings: { minFollowers: 300, maxFollowers: 200_000 } }));
  x = await context.newPage();
  await x.goto('https://x.com/home');
  await expect(x.locator('#p101')).toBeVisible();
});
test.afterEach(() => context.close());

const visible = async (ids: number[], hidden: number[]) => {
  for (const id of ids) await expect(x.locator(`#p${id}`)).toBeVisible();
  for (const id of hidden) await expect(x.locator(`#p${id}`)).toBeHidden();
};
const fill = async (label: string, value: string) => {
  await panel.getByLabel(label).fill(value);
  await panel.getByLabel(label).blur();
};

test('reads and hides nothing until you agree in the panel, then starts by itself', async () => {
  const badge = () => panel.evaluate(() => (globalThis as any).chrome.action.getBadgeText({}));
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.clear());
  for (const layout of ['', '?layout=new']) {
    // Notes every timeline the reader hands over.
    await x.addInitScript(() => { (window as any).read = 0; document.addEventListener('social-cockpit:timeline', () => (window as any).read++); });
    await x.goto(`https://x.com/home${layout}`);
    await visible([101, 102, 103, 105, 106], []);
    await x.waitForTimeout(1_200);
    expect(await x.evaluate(() => (window as any).read)).toBe(0);
    await expect(x.locator('social-cockpit-notice')).toHaveCount(0);
    await expect(x.locator('[data-social-cockpit-hidden]')).toHaveCount(0);
  }
  await panel.setViewportSize({ width: 360, height: 700 });
  await panel.reload();
  await expect(panel.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await expect(panel.getByRole('switch')).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    await panel.emulateMedia({ colorScheme });
    await panel.screenshot({ path: `test-results/welcome-${colorScheme}.png` });
  }
  // An unsent post is never lost: the page waits for it.
  await x.goto('https://x.com/home');
  await x.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<textarea id="draft">my draft</textarea>'));
  await panel.getByRole('button', { name: 'Turn on filtering' }).click();
  await expect(panel.getByRole('switch', { name: 'Hide ads' })).toBeChecked();
  await x.waitForTimeout(1_500);
  await expect(x.locator('#draft')).toHaveValue('my draft');
  await x.locator('#draft').fill('');
  await visible([101, 102, 103], [106]);
  await expect.poll(badge).toBe('');
  // It asks only once.
  await panel.reload();
  await expect(panel.getByRole('switch', { name: 'Hide ads' })).toBeVisible();
  await x.reload();
  await visible([101], [106]);
});

test('a new install shows everything except ads, until you turn on a filter', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.remove('settings'));
  await panel.reload();
  await x.reload();
  await visible([101, 102, 103, 104, 105, 107], [106]);
  await expect(panel.getByRole('heading', { level: 1 })).toHaveText('Showing everyone.');
  for (const name of ['followers', 'following', 'follower ratio', 'likes']) await expect(panel.getByRole('switch', { name: `Filter by ${name}` })).not.toBeChecked();
  await expect(panel.getByRole('switch', { name: 'Hide ads' })).toBeChecked();
  // Turning a filter on changes nothing until it has a number.
  await panel.getByRole('switch', { name: 'Filter by followers' }).check();
  await visible([101, 102, 103], [106]);
  await fill('Maximum followers', '100');
  await visible([102, 104], [101, 103, 105, 106]);
});

test('Dim is on from the start, only in X\'s dark mode, and leaves the feed alone when switched', async () => {
  // Like X's own style sheet.
  await x.addStyleTag({ content: ':root[data-theme="dark"],[data-theme="dark"]{--x-bg-primary:#000}:root[data-theme="light"]{--x-bg-primary:#fff}html{background:#000}body{background:var(--x-bg-primary)}' });
  const theme = (name: string) => x.evaluate((n) => { document.documentElement.dataset.theme = n; }, name);
  const [body, html] = [x.locator('body'), x.locator('html')];
  await theme('dark');
  await expect(body).toHaveCSS('background-color', 'rgb(21, 32, 43)');
  await expect(html).toHaveCSS('background-color', 'rgb(21, 32, 43)');
  await theme('light');
  await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await theme('dark');
  // Filtering again would mark the page as busy.
  await x.evaluate(() => {
    (window as any).busy = false;
    new MutationObserver(() => { (window as any).busy = true; }).observe(document.documentElement, { attributeFilter: ['data-social-cockpit-busy'] });
  });
  const dim = panel.getByRole('switch', { name: 'Dim dark mode' });
  await expect(dim).toBeChecked();
  await dim.uncheck();
  await expect(body).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await x.waitForTimeout(400);
  expect(await x.evaluate(() => (window as any).busy)).toBe(false);
  await x.reload();
  await expect(x.locator('#p101')).toBeVisible();
  await expect(html).not.toHaveAttribute('data-social-cockpit-dim');
  await panel.emulateMedia({ colorScheme: 'dark' });
  await expect(panel.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await dim.check();
  await expect(html).toHaveAttribute('data-social-cockpit-dim');
  await expect(panel.locator('body')).toHaveCSS('background-color', 'rgb(21, 32, 43)');
});

test('applies the range to For You and Following, but not Lists', async () => {
  await visible([101, 105], [102, 103, 104]);
  await x.locator('#following').click();
  await visible([101, 105], [102, 103, 104]);
  await x.locator('#list1').click();
  await visible([101, 102, 103, 104, 105], []);
  await x.evaluate(() => document.querySelector('[role="tablist"]')!.remove());
  await x.waitForTimeout(300);
  await visible([101, 102, 103, 104, 105], []);
});

test('works on the rebuilt X layout, including threads', async () => {
  await x.goto('https://x.com/home?layout=new');
  await visible([101, 105], [102, 103, 104]);
});

test('updates without reloading, all posts at once, and keeps your place and draft', async () => {
  await x.evaluate(() => {
    const w = window as any;
    w.before = true;
    document.body.insertAdjacentHTML('beforeend', '<div role="textbox" contenteditable="true">my draft</div><div style="height:3000px"></div>');
    scrollTo(0, 40);
    // Each callback is one moment at which posts changed.
    w.moments = [];
    new MutationObserver((all) => w.moments.push(all.length)).observe(document.querySelector('#list')!, { subtree: true, attributeFilter: ['data-social-cockpit-hidden'] });
    w.messages = [];
    const box = document.querySelector('social-cockpit-notice')!.shadowRoot!.querySelector('.box') as HTMLElement;
    new MutationObserver(() => w.messages.push([box.hidden, box.querySelector('span')!.textContent, document.documentElement.hasAttribute('data-social-cockpit-busy')]))
      .observe(box, { attributes: true, attributeFilter: ['hidden'] });
  });
  await panel.evaluate(async () => {
    const save = (settings: object) => (globalThis as any).chrome.storage.local.set({ settings });
    await save({ minFollowers: 300, maxFollowers: 600 });
    await save({ minFollowers: 10, maxFollowers: 600 });
  });
  await visible([102, 104], [101, 103, 105]);
  const seen = await x.evaluate(() => ({ before: (window as any).before, moments: (window as any).moments, messages: (window as any).messages, top: scrollY }) as any);
  expect(seen.moments).toHaveLength(1);
  expect(seen.messages[0]).toEqual([false, 'Updating…', true]);
  expect(seen.messages.at(-1)[0]).toBe(true);
  await expect(x.locator('html')).not.toHaveAttribute('data-social-cockpit-busy');
  expect([seen.before, seen.top]).toEqual([true, 40]);
  await expect(x.getByText('my draft')).toBeVisible();
});

test('updates the feed by itself after typing, without leaving the box', async () => {
  await x.evaluate(() => ((window as any).before = true));
  await panel.getByLabel('Minimum followers').fill('10');
  await panel.getByLabel('Maximum followers').fill('600');
  await visible([102, 104], [101, 103, 105]);
  expect(await x.evaluate(() => (window as any).before)).toBe(true);
  await expect(panel.getByLabel('Minimum followers')).toHaveValue('10');
});

test('filters by following count, together with followers', async () => {
  await x.evaluate(() => ((window as any).before = true));
  await panel.getByLabel('Minimum followers').fill('');
  await panel.getByLabel('Maximum followers').fill('');
  await panel.getByLabel('Minimum following').fill('30');
  await panel.getByLabel('Maximum following').fill('80');
  await visible([102, 104], [101, 103, 105]);
  await fill('Minimum followers', '15');
  await visible([104], [101, 102, 103, 105]);
});

test('filters by follower ratio, with decimals, from typing and from the slider', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { useFollowers: false } }));
  await visible([101, 102, 103, 104], []);
  // Ratios: 101 has 16.7, 102 has 0.15, 103 has 900,000 and 104 has 0.67.
  await panel.getByRole('switch', { name: 'Filter by follower ratio' }).check();
  await fill('Minimum follower ratio', '.5');
  await visible([101, 103, 104], [102]);
  await expect(panel.getByRole('heading')).toContainText('a follower ratio of at least 0.5');
  await expect(panel.getByLabel('Minimum follower ratio')).toHaveValue('0.5');
  await fill('Maximum follower ratio', '20');
  await visible([101, 104], [102, 103]);
  await fill('Maximum follower ratio', '');
  await fill('Minimum follower ratio', '0.66');
  await visible([101, 103, 104], [102]);
  await panel.getByRole('slider', { name: 'Follower ratio, lower end' }).press('ArrowRight');
  await expect(panel.getByLabel('Minimum follower ratio')).toHaveValue('0.72');
  await visible([101, 103], [102, 104]);
  for (const colorScheme of ['dark', 'light'] as const) {
    await panel.setViewportSize({ width: 360, height: 900 });
    await panel.emulateMedia({ colorScheme });
    await panel.waitForTimeout(400);
    await panel.screenshot({ path: `test-results/ratio-${colorScheme}.png` });
  }
  await panel.getByRole('switch', { name: 'Filter by follower ratio' }).uncheck();
  await visible([101, 102, 103, 104], []);
});

test('keeps half-typed numbers when the panel refreshes', async () => {
  await panel.getByLabel('Maximum followers').fill('6');
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { maxFollowing: 7 } }));
  await expect(panel.getByLabel('Maximum following')).toHaveValue('7');
  await expect(panel.getByLabel('Maximum followers')).toHaveValue('6');
});

test('keeps the range saved by older versions', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({
    settings: { minFollowers: 1000, maxFollowers: 5000 },
  }));
  await panel.reload();
  await expect(panel.getByLabel('Minimum followers')).toHaveValue('1,000');
  await expect(panel.getByLabel('Maximum followers')).toHaveValue('5,000');
  await expect(panel.getByLabel('Minimum following')).toHaveValue('');
  await expect(panel.getByLabel('Maximum following')).toHaveValue('');
  await visible([101, 105], [102, 103, 104]);
});

test('keeps hiding when most posts are out of range, but keeps their space', async () => {
  flood = Array.from({ length: 350 }, (_, i) => ({ id: String(1000 + i), handle: `t${i}`, text: 'x', followers: 1, following: 1 }));
  await x.evaluate((u) => (window as any).load(u), `${url}?page=2`);
  await expect(x.locator('#p1349')).toBeAttached();
  await visible([101], [1000, 1349]);
  const height = (id: number) => x.locator(`#p${id}`).evaluate((e) => e.getBoundingClientRect().height);
  expect(await height(1000)).toBe(0);
  expect(await height(1349)).toBeGreaterThan(0);
  await expect(x.getByText('Only 2 of 357 posts fit. Try a lower followers minimum.')).toBeVisible();
  await x.bringToFront();
  await expect(panel.getByText('Stopped looking for more posts')).toBeVisible();
  for (const colorScheme of ['dark', 'light'] as const) {
    await x.evaluate((dark) => { document.body.style.cssText = dark ? 'background:#000;color:#fff' : ''; }, colorScheme === 'dark');
    await x.screenshot({ path: `test-results/notice-${colorScheme}.png`, clip: { x: 0, y: 0, width: 1280, height: 180 } });
  }
  await x.getByRole('button', { name: 'Look for more' }).click();
  await expect.poll(() => height(1349)).toBe(0);
  await expect(x.getByRole('button', { name: 'Look for more' })).toBeHidden();
  await expect(panel.getByText('Stopped looking for more posts')).toBeHidden();
  await visible([101], [1000, 1349]);
});

test('holds the post you are reading in place when posts above it change', async () => {
  // Every other post is tiny, so half of what is above comes and goes.
  flood = Array.from({ length: 60 }, (_, i) => ({ id: String(1000 + i), handle: `t${i}`, text: 'x', followers: i % 2 ? 900 : 1, following: 1 }));
  await x.evaluate((u) => (window as any).load(u), `${url}?page=2`);
  await expect(x.locator('#p1059')).toBeAttached();
  // Like X: rows are placed by script a little later, and the browser does not correct the scroll.
  await x.evaluate(() => {
    const list = document.getElementById('list')!;
    document.documentElement.style.overflowAnchor = 'none';
    list.style.cssText = 'position:relative;height:20000px';
    const layout = () => {
      let y = 0;
      for (const row of list.children as any) {
        row.style.cssText = `position:absolute;height:120px;top:${y}px`;
        y += row.offsetHeight;
      }
      setTimeout(layout, 50);
    };
    layout();
    // The topmost post in view
    document.getElementById('p1031')!.scrollIntoView();
    scrollBy(0, -50);
  });
  const top = () => x.locator('#p1031').evaluate((e) => Math.round(e.getBoundingClientRect().top));
  await x.waitForTimeout(200);
  const start = await top();
  await x.bringToFront();
  const save = (minFollowers: number) => panel.evaluate((n) => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: n } }), minFollowers);
  for (const min of [0, 300]) {
    // The second time, X also draws every post again in a new box, just after the change.
    if (min) await x.evaluate(() => {
      const list = document.getElementById('list')!;
      const redraw = new MutationObserver(() => {
        redraw.disconnect();
        for (const row of [...list.children]) row.replaceWith(row.cloneNode(true));
        (window as any).redrawn = true;
      });
      redraw.observe(list, { subtree: true, attributeFilter: ['data-social-cockpit-hidden'] });
    });
    await save(min);
    await expect(x.locator('#p1030')).toBeVisible({ visible: !min });
    await x.waitForTimeout(700);
    expect(Math.abs((await top()) - start)).toBeLessThanOrEqual(2);
  }
  expect(await x.evaluate(() => (window as any).redrawn)).toBe(true);
});

test('does not flash the looking message when a fitting post follows soon', async () => {
  await x.evaluate(() => {
    const box = document.querySelector('social-cockpit-notice')!.shadowRoot!.querySelector('.box') as HTMLElement;
    (window as any).shown = 0;
    new MutationObserver(() => box.hidden || (window as any).shown++).observe(box, { attributes: true, attributeFilter: ['hidden'] });
  });
  const misses = Array.from({ length: 20 }, (_, i) => ({ id: String(1000 + i), handle: `t${i}`, text: 'x', followers: 1, following: 1 }));
  flood = misses;
  await x.evaluate((u) => (window as any).load(u), `${url}?page=2`);
  await expect(x.locator('#p1019')).toBeAttached();
  flood = [{ id: '2000', handle: 'fits', text: 'x', followers: 900, following: 1 }];
  await x.evaluate((u) => (window as any).load(u), `${url}?page=2`);
  await visible([2000], [1000]);
  await x.waitForTimeout(1_500);
  expect(await x.evaluate(() => (window as any).shown)).toBe(0);
});

test('says which filter is in the way when nothing fits', async () => {
  flood = Array.from({ length: 60 }, (_, i) => ({ id: String(1000 + i), handle: `t${i}`, text: 'x', followers: 900, following: 1, likes: 3 }));
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { maxFollowers: 10 } }));
  await visible([], [101, 105]);
  await x.evaluate((u) => (window as any).load(u), `${url}?page=2`);
  const message = x.getByText('None of 67 posts fit. Try a higher followers maximum.');
  await expect(message).toBeVisible();
  await x.waitForTimeout(3_000);
  await expect(message).toBeVisible(); // it stays, unlike the looking message
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { articlesOnly: true, minFollowers: null, maxFollowers: null } }));
  await visible([107], [1000]);
  await expect(x.getByText(/posts fit\./)).toBeHidden();
});

test('says it is looking when many posts in a row do not fit, then goes quiet', async () => {
  flood = Array.from({ length: 40 }, (_, i) => ({ id: String(1000 + i), handle: `t${i}`, text: 'x', followers: 1, following: 1 }));
  await x.evaluate((u) => (window as any).load(u), `${url}?page=2`);
  const message = x.getByText('Looking…');
  await expect(message).toBeVisible();
  await expect(x.getByRole('button', { name: 'Look for more' })).toBeHidden();
  await expect(message).toBeHidden({ timeout: 6_000 });
  // Lists are never filtered, so they never show it.
  await x.locator('#list1').click();
  await expect(x.locator('social-cockpit-notice').getByRole('status')).toBeHidden();
});

/** Sends more posts, as if X had renamed some fields. */
const loadRenamed = async (from: number, posts: Partial<FakePost>[], ...fields: string[]) => {
  const all = posts.map((p, i) => ({ id: String(from + i), handle: `r${from + i}`, text: 'x', followers: 5000, following: 300, likes: 50, ...p }));
  await context.route('**/graphql/abc/HomeTimeline?renamed=*', (route) =>
    route.fulfill({ contentType: 'application/json', body: fields.reduce((raw, field) => raw.replaceAll(`"${field}":`, `"new_${field}":`), JSON.stringify(timeline(all))) }));
  await x.evaluate((u) => (window as any).load(u), `${url}?renamed=${from}`);
  await expect(x.locator(`#p${from + all.length - 1}`)).toBeAttached();
};

test('pauses only the likes filter when X stops giving likes, and says so', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: 300, minLikes: 30 } }));
  await visible([101], [102, 105]);
  await loadRenamed(2000, Array.from({ length: 25 }, (_, i) => (i === 3 ? { followers: 5 } : {})), 'favorite_count');
  // The followers filter still works, and so do likes we already know.
  await visible([101, 2000, 2024], [102, 105, 2003]);
  await x.bringToFront();
  await expect(panel.getByRole('status')).toContainText("Can't read likes from X right now, so that filter is paused", { timeout: 15_000 });
  // Once likes are back, the filter is too. The posts you may be reading stay.
  await loadRenamed(3000, Array.from({ length: 25 }, (_, i) => ({ likes: i ? 50 : 1 })));
  await visible([101, 2000, 2024, 3001], [2003, 3000]);
  await expect(panel.getByRole('status')).toBeHidden({ timeout: 15_000 });
});

test('shows posts it cannot read, keeps filtering the ones it could, and says so', async () => {
  await loadRenamed(2000, [{}, { followers: 5 }], '__typename');
  await visible([101, 2000, 2001], [102, 103]);
  await x.bringToFront();
  await expect(panel.getByRole('status')).toContainText('show without being filtered', { timeout: 15_000 });
  await loadRenamed(3000, [{}, { followers: 5 }]);
  await visible([101, 2000, 2001, 3000], [102, 3001]);
});

test('warns when the page is not recognised', async () => {
  await x.bringToFront();
  await x.goto('https://x.com/home?layout=unknown');
  await expect(panel.getByRole('status')).toContainText("Can't", { timeout: 15_000 });
});

test('refreshes open X pages after the extension is updated, and stays on For You', async () => {
  // Like X, the next load opens on Following.
  await x.addInitScript(() => addEventListener('DOMContentLoaded', () => document.getElementById('following')?.click()));
  await visible([101], [102]);
  await x.evaluate(() => ((window as any).before = true));
  // Without developer mode, Chrome turns an unpacked extension off when it reloads.
  const settings = await context.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(() => (globalThis as any).chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  await x.bringToFront();
  await panel.evaluate(() => (globalThis as any).chrome.runtime.reload()).catch(() => {});
  await expect.poll(() => x.evaluate(() => (window as any).before).catch(() => true), { timeout: 15_000 }).toBeUndefined();
  await visible([101, 105], [102, 103, 104]);
  await expect(x.locator('#foryou')).toHaveAttribute('aria-selected', 'true');
});

test('refreshes after an update once you are back on the feed without a draft', async () => {
  const settings = await context.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(() => (globalThis as any).chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  await x.bringToFront();
  await x.evaluate(() => {
    (window as any).before = true;
    history.pushState({}, '', '/explore');
  });
  const before = () => x.evaluate(() => (window as any).before).catch(() => undefined);
  await panel.evaluate(() => (globalThis as any).chrome.runtime.reload()).catch(() => {});
  await expect(x.locator('social-cockpit-notice')).toHaveCount(0, { timeout: 15_000 }); // the old copy is gone
  await x.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<textarea id="draft">my draft</textarea>');
    history.pushState({}, '', '/home');
  });
  await x.waitForTimeout(2_500);
  expect(await before()).toBe(true);
  await x.locator('#draft').fill('');
  await expect.poll(before, { timeout: 10_000 }).toBeUndefined();
  await visible([101, 105], [102, 103, 104]);
});

test('keeps filtering behind the composer, photos and videos, but not inside them', async () => {
  const go = (path: string) => x.evaluate((to) => {
    history.pushState({}, '', to);
    document.body.append(document.createElement('i'));
  }, path);
  await visible([101, 105], [102, 103, 104]);
  await x.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="window"></div>');
    const reply = document.querySelector('#p102')!.cloneNode(true) as HTMLElement;
    reply.id = 'reply';
    reply.removeAttribute('data-social-cockpit-hidden');
    document.querySelector('#window')!.append(reply);
  });
  for (const path of ['/compose/post', '/home', '/goodfit/status/101/photo/1', '/home', '/goodfit/status/101/mediaviewer']) {
    await go(path);
    await x.waitForTimeout(300);
    await visible([101, 105], [102, 103, 104]);
    await expect(x.locator('#reply')).toBeVisible();
  }
  // A photo opened from another page is not over the feed.
  await go('/goodfit/status/101');
  await visible([101, 102, 103, 104, 105], []);
  await go('/goodfit/status/101/photo/1');
  await x.waitForTimeout(300);
  await visible([101, 102, 103, 104, 105], []);
});

test('hidden posts do not flash by while X opens a post', async () => {
  await visible([101, 105], [102, 103, 104]);
  const during = await x.evaluate(async () => {
    const hidden = (id: number) => !!document.querySelector(`#p${id}`)!.closest('[data-social-cockpit-hidden]');
    history.pushState({}, '', '/goodfit/status/101');
    document.body.append(document.createElement('i'));
    await new Promise((done) => setTimeout(done, 300));
    const kept = [102, 103, 104].map(hidden);
    // X uses one of the boxes for a post on the next page.
    const box = document.querySelector('#p102')!;
    for (const a of box.querySelectorAll('a[href*="/status/"]')) a.setAttribute('href', '/someone/status/999');
    await new Promise((done) => setTimeout(done, 100));
    return { kept, reused: hidden(102), other: hidden(103) };
  });
  expect(during).toEqual({ kept: [true, true, true], reused: false, other: true });
  // If the posts are still there later, they belong to the new page.
  await visible([101, 102, 103, 104, 105], []);
});

test('hides an ad that shows no time, and is not misled by the post it quotes', async () => {
  await visible([101], [106]);
  await x.locator('#p106 article').evaluate((el) => {
    el.querySelector('time')!.closest('a')!.remove();
    el.insertAdjacentHTML('beforeend', '<div role="link"><a href="/brand/status/101/photo/1">quoted</a></div><a href="/brand/status/106/photo/1">photo</a>');
  });
  await x.waitForTimeout(300);
  await visible([101], [106]);
});

test('sliders are strictest at the far end, and arrow keys always move them', async () => {
  const low = panel.getByLabel('Likes, lower end');
  const high = panel.getByLabel('Likes, upper end');
  await panel.bringToFront();
  await low.focus();
  for (let i = 0; i < 5; i++) await panel.keyboard.press('ArrowRight');
  await expect(panel.getByLabel('Minimum likes')).toHaveValue('5');
  await panel.keyboard.press('End');
  await expect(panel.getByLabel('Minimum likes')).toHaveValue('100,000');
  await panel.keyboard.press('Home');
  await expect(panel.getByLabel('Minimum likes')).toHaveValue('');
  await high.focus();
  await panel.keyboard.press('Home');
  await expect(panel.getByLabel('Maximum likes')).toHaveValue('1');
  await visible([], [101, 105]);
});

test('panel accepts short numbers, ignores nonsense, and says what is shown', async () => {
  await panel.setViewportSize({ width: 360, height: 800 });
  await fill('Minimum followers', '300');
  await fill('Maximum followers', '1k');
  await fill('Maximum following', '2,000');
  await fill('Minimum likes', '10');
  await fill('Maximum likes', '500');
  await expect(panel.getByRole('heading', { level: 1 })).toHaveText('Showing posts with 10 to 500 likes from accounts with 300 to 1,000 followers, following at most 2,000.');
  await fill('Maximum followers', 'abc');
  await expect(panel.getByLabel('Maximum followers')).toHaveValue('1,000');
  await x.bringToFront();
  await expect(panel.locator('.live')).toHaveText('For You');
  for (const colorScheme of ['dark', 'light'] as const) {
    await panel.emulateMedia({ colorScheme });
    await panel.screenshot({ path: `test-results/panel-${colorScheme}.png` });
  }
});

test('dragging a slider sets the range and updates the feed', async () => {
  await x.evaluate(() => ((window as any).before = true));
  await panel.bringToFront();
  await panel.setViewportSize({ width: 360, height: 640 });
  await expect(panel.locator('.live')).toHaveText('Open or refresh X');
  await panel.getByLabel('Followers, upper end').scrollIntoViewIfNeeded();
  const upper = (await panel.getByLabel('Followers, upper end').boundingBox())!;
  const y = upper.y + upper.height / 2;
  const at = (count: number) => upper.x + 11 + (upper.width - 22) * (Math.log10(count / 10) / 5);
  // From 200,000 down to about 600 followers.
  await panel.mouse.move(at(200_000), y);
  await panel.mouse.down();
  await panel.mouse.move(at(600), y, { steps: 8 });
  await panel.mouse.up();
  await expect(panel.getByLabel('Maximum followers')).toHaveValue(/^(5[6-9]0|6[0-4]0)$/);
  // The lower end cannot be dragged past the upper one.
  await panel.mouse.move(at(300), y);
  await panel.mouse.down();
  await panel.mouse.move(at(100_000), y, { steps: 8 });
  await panel.mouse.up();
  await expect(panel.getByRole('heading', { level: 1 })).toContainText('exactly');
  await visible([], [101, 102, 103, 104, 105]);
  expect(await x.evaluate(() => (window as any).before)).toBe(true);
});

for (const layout of ['', '?layout=new'])
  test(`hides ads and posts outside the likes range ${layout}`, async () => {
    if (layout) await x.goto(`https://x.com/home${layout}`);
    await visible([101, 105], [106]);
    await panel.getByRole('switch', { name: 'Hide ads' }).uncheck();
    await visible([101, 105, 106], [102]);
    await fill('Minimum likes', '10');
    await visible([101, 106], [102, 105]);
    await fill('Maximum likes', '50');
    await visible([101], [102, 105, 106]);
  });

test('names the open feed', async () => {
  await x.bringToFront();
  await expect(panel.locator('.live')).toHaveText('For You');
  await x.locator('#following').click();
  await expect(panel.locator('.live')).toHaveText('Following');
  await x.locator('#list1').click();
  await expect(panel.locator('.live')).toHaveText('Not filtered');
  await panel.bringToFront();
  await expect(panel.locator('.live')).toHaveText('Open or refresh X');
});

test('filters can be used on their own, and keep their numbers when off', async () => {
  await fill('Minimum likes', '10');
  await visible([101], [102, 103, 104, 105]);
  await panel.getByRole('switch', { name: 'Filter by followers' }).uncheck();
  // Only likes counts now.
  await visible([101, 102, 103, 104], [105]);
  await expect(panel.getByRole('heading', { level: 1 })).toHaveText('Showing posts with at least 10 likes from everyone.');
  await expect(panel.getByLabel('Minimum followers')).toHaveCount(0);
  await panel.setViewportSize({ width: 360, height: 800 });
  await x.bringToFront();
  await expect(panel.locator('.live')).toHaveText('For You');
  await panel.emulateMedia({ colorScheme: 'dark' });
  await panel.screenshot({ path: 'test-results/panel-one-filter.png' });
  await panel.getByRole('switch', { name: 'Filter by followers' }).check();
  await expect(panel.getByLabel('Minimum followers')).toHaveValue('300');
  await visible([101], [102, 103, 104, 105]);
});

for (const layout of ['', '?layout=new'])
  test(`articles only hides everything else on both feeds ${layout}`, async () => {
    if (layout) await x.goto(`https://x.com/home${layout}`);
    await visible([101], [107]);
    const toggle = panel.getByRole('switch', { name: 'Articles only' });
    await toggle.check();
    await visible([107], [101, 102, 103, 104, 105, 106]);
    await expect(panel.getByRole('heading', { level: 1 })).toHaveText('Showing only X articles, from everyone.');
    await expect(panel.getByLabel('Minimum followers')).toHaveCount(0);
    await x.getByRole('tab', { name: 'Following' }).click();
    await visible([107], [101, 102, 103, 104, 105, 106]);
    if (!layout) {
      await panel.setViewportSize({ width: 360, height: 640 });
      await panel.emulateMedia({ colorScheme: 'dark' });
      await x.bringToFront();
      await expect(panel.locator('.live')).toHaveText('Following');
      await panel.screenshot({ path: 'test-results/panel-articles.png' });
    }
    await toggle.uncheck();
    await expect(panel.getByLabel('Minimum followers')).toHaveValue('300');
    await visible([101], [102, 107]);
  });

test('panel looks right with a busy feed', async () => {
  // Skewed like a real feed: many small accounts, a few huge ones.
  flood = Array.from({ length: 90 }, (_, i) => {
    const r = (k: number) => (i * k) % 1;
    return { id: `${3000 + i}`, handle: `u${i}`, text: 'post', followers: Math.round(10 ** (1.6 + (r(0.618) + r(0.414)) * 1.8)),
      has: ([undefined, 'image', 'quote', 'link', 'image', undefined] as const)[i % 6], following: Math.round(10 ** (1.5 + (r(0.755) + r(0.57)) * 1.1)), likes: Math.round(10 ** (r(0.33) * r(0.81) * 4)) };
  });
  await fill('Maximum followers', '3,000');
  await fill('Minimum likes', '2');
  await expect(x.locator('#p103')).toBeHidden();
  await x.evaluate(() => (window as any).load('/i/api/graphql/abc/HomeTimeline?page=2'));
  await expect(x.locator('#p3089')).toBeAttached();
  await x.bringToFront();
  await panel.setViewportSize({ width: 360, height: 960 });
  await expect(panel.locator('.live')).toHaveText('For You');
  await expect(panel.locator('.bird')).toHaveCount(48);
  for (const colorScheme of ['dark', 'light'] as const) {
    await panel.emulateMedia({ colorScheme });
    await panel.evaluate(() => scrollTo(0, 0));
    await panel.waitForTimeout(500);
    await panel.screenshot({ path: `test-results/busy-${colorScheme}.png` });
  }
  await panel.setViewportSize({ width: 360, height: 1120 });
  await panel.getByRole('button', { name: 'Links' }).click();
  await panel.evaluate(() => scrollTo(0, 0));
  await panel.emulateMedia({ colorScheme: 'dark' });
  await panel.waitForTimeout(500);
  await panel.screenshot({ path: 'test-results/busy-all.png' });
  for (const name of ['Filter by followers', 'Filter by following', 'Filter by likes', 'Hide ads'])
    await panel.getByRole('switch', { name }).uncheck();
  await panel.getByRole('button', { name: 'Links' }).click();
  await expect(x.locator('#p103')).toBeVisible();
  await x.evaluate(() => (window as any).load('/i/api/graphql/abc/HomeTimeline?page=2'));
  await expect(panel.locator('.live')).toHaveText('For You');
  await panel.emulateMedia({ colorScheme: 'dark' });
  await panel.setViewportSize({ width: 360, height: 700 });
  await panel.waitForTimeout(500);
  await panel.screenshot({ path: 'test-results/busy-off.png' });
});

for (const layout of ['', '?layout=new'])
  test(`shows any mix of text, image, link and quote posts ${layout}`, async () => {
    if (layout) await x.goto(`https://x.com/home${layout}`);
    // Leaves out the tiny account that shares a thread with the first post.
    await fill('Minimum followers', '15');
    await fill('Maximum followers', '');
    const type = (name: string) => panel.getByRole('button', { name });
    await visible([101, 103, 104, 105], []); // an image, a link, a quote and text
    await type('Quotes').click();
    await visible([101, 103, 105], [104]);
    await type('Links').click();
    await visible([101, 105], [103]);
    await type('Images and videos').click();
    await visible([105], [101, 103]);
    await type('Text only').click({ force: true }); // the last one stays on
    await expect(type('Text only')).toHaveAttribute('aria-pressed', 'true');
    await type('Links').click();
    await type('Text only').click();
    await visible([103], [101, 105]);
    await type('Quotes').click();
    await type('Links').click();
    await visible([104], [101, 103, 105]);
  });

for (const layout of ['', '?layout=new'])
  test(`never shows a hidden post, not even for one frame, and always decides the same ${layout}`, async () => {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const w = window as any;
      w.flashed = [];
      w.frames = 0;
      const look = () => {
        w.frames++;
        for (const id of [102, 103, 104, 106, 107]) {
          const el = document.getElementById(`p${id}`);
          if (el && (el as HTMLElement).offsetHeight > 0 && el.checkVisibility({ visibilityProperty: true })) w.flashed.push(id);
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    for (let i = 0; i < 8; i++) {
      await page.goto(`https://x.com/home${layout}`);
      await expect(page.locator('#p101')).toBeVisible();
      await expect(page.locator('#p105')).toBeVisible();
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => (window as any).frames)).toBeGreaterThan(3);
      expect(await page.evaluate(() => (window as any).flashed)).toEqual([]);
    }
  });

test('a post stays put when X sends new counts for it', async () => {
  await visible([101, 105], [102]);
  await x.evaluate((u) => fetch(u).then((r) => r.text()), `${url}?page=3`);
  await x.evaluate(() => document.body.append(document.createElement('i')));
  await x.waitForTimeout(300);
  await visible([101, 105], [102]);
});

test('checks again when X reuses a box for another post', async () => {
  await x.goto('https://x.com/home?layout=new');
  await visible([105], []);
  const reuse = (handle: string, id: number) =>
    x.locator('#p105 [role=article]').evaluate((el, [h, n]) => {
      el.querySelector('a')!.setAttribute('href', `/${h}`);
      el.setAttribute('data-href', `/${h}/status/${n}`);
    }, [handle, id] as const);
  await reuse('huge', 103);
  await visible([], [105]);
  await reuse('goodfit', 101);
  await visible([105], []);
});

// X's rebuilt list, with its rules as seen on x.com in December 2026: it places rows by measured height, ignores a row
// with content but no height, and loads more only when the end comes near or posts were added, never while loading.
const endless = `<!doctype html><title>mock</title><style>body{margin:0}</style>
<div role="tablist"><button role="tab" aria-selected="true">For you</button><button role="tab" aria-selected="false">Following</button></div>
<main style="width:600px"><div id="wait" role="status"><div class="motion-safe:x-skeleton-shimmer" style="height:600px;background:#888"></div></div>
<ul id="list" style="position:relative;margin:0;padding:0;list-style:none"></ul></main>
<script>
const sizes=new Map();let near=false,count=0,busy=false;window.pages=0;
const check=()=>{let y=0;for(const li of list.children){li.style.transform='translateY('+y+'px)';y+=sizes.get(li)??300}
list.style.height=y+'px';const now=document.documentElement.scrollHeight-scrollY-innerHeight<=innerHeight*1.75;
const ask=now&&(!near||count!==list.children.length);near=now;count=list.children.length;if(ask)load()};
const seen=new ResizeObserver(es=>{for(const {target:li} of es)if(li.offsetHeight>0||li.offsetWidth>0&&li.childElementCount===0)sizes.set(li,li.offsetHeight);check()});
const load=async()=>{if(busy)return;busy=true;const j=await(await fetch('/graphql/abc/HomeTimeline?endless='+window.pages++)).json();
document.getElementById('wait')?.remove();
for(const {tweet_results:{result:t}} of j.data.posts){const h=t.core.user_results.result.core.screen_name,li=document.createElement('li');li.id='p'+t.rest_id;li.style.cssText='position:absolute;top:0;width:100%';
li.innerHTML='<article role="none"><div role="article" data-href="/'+h+'/status/'+t.rest_id+'" style="height:150px"><a href="/'+h+'">'+h+'</a></div></article>';list.append(li);seen.observe(li)}
check();setTimeout(()=>{busy=false},300)};
addEventListener('scroll',check);load();
</script>`;
const openEndless = async (pages: number, held?: Promise<void>, size = 20) => {
  await context.route(/x\.com\/(home\?endless|graphql\/.*endless=)/, async (route) => {
    const page = Number(route.request().url().match(/endless=(\d+)/)?.[1] ?? -1);
    if (page < 0) return route.fulfill({ contentType: 'text/html', body: endless });
    await held;
    // One post in twenty fits, and it comes last.
    return route.fulfill({ json: newTimeline(page >= pages ? [] : Array.from({ length: size }, (_, i) => (
      { id: `${10_000 + page * size + i}`, handle: `e${page}x${i}`, text: 'x', followers: i === size - 1 && size === 20 ? 900 : 1, following: 1 }))) });
  });
  await x.bringToFront();
  await x.goto('https://x.com/home?endless');
};

test('keeps X loading when the posts that fit do not fill the screen, without a gap above them', async () => {
  await openEndless(99);
  // The sky fills the empty feed under the last post, and covers no post.
  const sky = x.locator('social-cockpit-notice .sky');
  await expect(sky).toContainText('Looking…');
  await expect(sky.locator('.bird')).toHaveCount(20);
  // It stays up while X is asked for more, without blinking.
  const gone = await x.evaluate(async () => {
    const box = document.querySelector('social-cockpit-notice')!.shadowRoot!.querySelector('.box') as HTMLElement;
    let missing = 0;
    for (const until = performance.now() + 4_000; performance.now() < until; await new Promise(requestAnimationFrame))
      if (box.hidden || !box.classList.contains('sky')) missing++;
    return missing;
  });
  expect(gone).toBe(0);
  for (const [name, color] of [['light', '#fff'], ['dark', '#000']] as const) {
    await x.evaluate((c) => { document.body.style.background = c; }, color);
    await x.waitForTimeout(600);
    await x.screenshot({ path: `test-results/sky-${name}.png`, clip: { x: 0, y: 0, width: 620, height: 560 } });
  }
  await expect.poll(() => x.locator('li:not([data-social-cockpit-hidden])').count(), { timeout: 25_000 }).toBeGreaterThanOrEqual(6);
  await expect(x.locator('[data-social-cockpit-stretch]')).toHaveCount(0);
  await expect.poll(() => x.evaluate(() => {
    const top = (e: Element) => e.getBoundingClientRect().top;
    return Math.round(top(document.querySelector('li:not([data-social-cockpit-hidden])')!) - top(document.getElementById('list')!));
  })).toBe(0);
});

test('the sky stays when you scroll past the last post that fits', async () => {
  await openEndless(99);
  const sky = x.locator('social-cockpit-notice .sky');
  await expect(sky).toBeVisible();
  await x.evaluate(() => { document.body.style.minHeight = '6000px'; scrollTo(0, 4000); });
  await x.waitForTimeout(1_000); // longer than a gap is remembered
  await expect(sky).toBeVisible();
  expect((await sky.boundingBox())!.y).toBe(0);
});

test('the sky comes and goes quickly when only the place of the posts changes', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { maxFollowers: 300 } }));
  await openEndless(2); // here all but one in twenty fit
  await expect(x.locator('#p10010')).toBeVisible();
  await x.waitForTimeout(1_000);
  await expect(x.locator('social-cockpit-notice .box')).toBeHidden();
  /** How long until the sky shows, or goes, after a change that the filter is not told about. */
  const wait = (shows: boolean) => x.evaluate(async (want) => {
    const box = document.querySelector('social-cockpit-notice')!.shadowRoot!.querySelector('.box') as HTMLElement;
    const start = performance.now();
    if (want) { document.body.style.minHeight = '20000px'; scrollTo(0, 12_000); }
    else document.getElementById('list')!.style.top = '12000px';
    while ((!box.hidden && box.classList.contains('sky')) !== want && performance.now() - start < 3_000) await new Promise(requestAnimationFrame);
    return performance.now() - start;
  }, shows);
  expect(await wait(true)).toBeLessThan(300);
  expect(await wait(false)).toBeLessThan(300);
});

/** Counts what happens on each frame while something is done: the sky over a post, and the sky coming, with or without its fade. */
const watchSky = () => x.evaluate(() => {
  const box = document.querySelector('social-cockpit-notice')!.shadowRoot!.querySelector('.box') as HTMLElement;
  const seen = ((window as any).seen = { over: 0, came: 0, faded: 0, words: [] as string[] });
  let was = !box.hidden && box.classList.contains('sky');
  const step = () => {
    const is = !box.hidden && box.classList.contains('sky');
    if (is && !was) { seen.came++; if (getComputedStyle(box).animationName !== 'none') seen.faded++; }
    was = is;
    const words = box.hidden ? '' : `${is ? 'sky' : 'bubble'}: ${box.querySelector('span')!.textContent}`;
    if (seen.words.at(-1) !== words) seen.words.push(words);
    const sky = box.getBoundingClientRect();
    if (is && [...document.querySelectorAll('li:not([data-social-cockpit-hidden]) [role="article"]')].some((post) => {
      const { top, bottom, height } = post.getBoundingClientRect();
      return height > 0 && bottom > sky.top + 2 && top < sky.bottom - 2;
    })) seen.over++;
  };
  // Changing the size of a box calls `step` after every animation callback, right before the frame is drawn: what you would see.
  const pulse = document.createElement('i');
  pulse.style.cssText = 'position:fixed;left:-9px;height:1px';
  document.body.append(pulse);
  new ResizeObserver(step).observe(pulse);
  let odd = false;
  const beat = () => { odd = !odd; pulse.style.width = odd ? '1px' : '2px'; requestAnimationFrame(beat); };
  beat();
});
const seen = () => x.evaluate(() => (window as any).seen as { over: number; came: number; faded: number; words: string[] });

test('the sky does not blink while the next post waits below the screen, and never covers it', async () => {
  await openEndless(99);
  const sky = x.locator('social-cockpit-notice .sky');
  await expect(sky).toContainText('Looking…');
  await x.evaluate(() => { document.body.style.minHeight = '9000px'; scrollTo(0, 3000); });
  await expect.poll(async () => (await sky.boundingBox())?.y).toBe(0);
  await watchSky();
  // A post that fits is far below, as after a quick scroll, and then moves into view.
  const place = (y: number) => x.evaluate((top) => {
    const li = (document.getElementById('late') ?? document.createElement('li')) as HTMLElement;
    li.id = 'late';
    li.style.cssText = `position:absolute;width:100%;top:${top}px`;
    if (!li.isConnected) {
      li.innerHTML = '<article role="none"><div role="article" data-href="/e0x19/status/10019" style="height:150px"><a href="/e0x19">e0x19</a></div></article>';
      document.getElementById('list')!.append(li);
    }
  }, y);
  await place(6000);
  await x.waitForTimeout(1_200); // longer than a gap is remembered
  await expect(sky).toBeVisible();
  expect((await seen()).came).toBe(0);
  await place(3050);
  await x.waitForTimeout(500);
  expect((await seen()).over).toBe(0);
  // The sky comes back without fading in again.
  await place(6000);
  await place(3050);
  await place(6000);
  await x.waitForTimeout(500);
  await expect(sky).toBeVisible(); // never just an empty screen
  // X's other boxes, such as accounts to follow, are not covered either.
  const covered = await x.evaluate(async () => {
    const li = document.createElement('li');
    li.style.cssText = 'position:absolute;width:100%;top:3050px;height:120px';
    li.innerHTML = '<a href="/someone">Someone to follow</a>';
    document.getElementById('list')!.append(li);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const [box, row] = [document.querySelector('social-cockpit-notice')!.shadowRoot!.querySelector('.box')!.getBoundingClientRect(), li.getBoundingClientRect()];
    return box.height > 0 && box.top < row.bottom - 2 && box.bottom > row.top + 2;
  });
  expect(covered).toBe(false);
  expect(await seen()).toMatchObject({ over: 0, faded: 0 });
});

test('changing a filter goes from updating to posts without a flash of sky', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: null } }));
  await openEndless(1); // one post in twenty will fit
  await expect(x.locator('#p10000')).toBeVisible();
  await x.waitForTimeout(500);
  await watchSky();
  // Nothing fits at first, and a post that does comes a moment later.
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: 300, maxFollowers: 800 } }));
  await x.waitForTimeout(350);
  const { came, words } = await seen();
  expect(came).toBe(0);
  expect(words).toContain('bubble: Updating…');
  await expect(x.locator('social-cockpit-notice .sky')).toBeVisible({ timeout: 2_000 }); // still nothing, so it says it is looking
});

test('says how it is going when X runs dry, and keeps asking', async () => {
  test.setTimeout(60_000);
  await openEndless(2);
  await expect(x.getByText('Only 2 of 40 posts fit. Try a lower followers minimum.')).toBeVisible({ timeout: 28_000 });
  await expect(x.locator('social-cockpit-notice .box')).not.toHaveClass(/still/);
  await expect(x.getByRole('button', { name: 'Look for more' })).toBeHidden();
  const before = await x.evaluate(() => (window as any).pages);
  await expect.poll(() => x.evaluate(() => (window as any).pages), { timeout: 20_000 }).toBeGreaterThan(before);
});

test('goes on by itself after a pause while you wait for posts', async () => {
  test.setTimeout(80_000);
  await openEndless(99, undefined, 110);
  const count = () => x.locator('li').count();
  await expect.poll(count, { timeout: 25_000 }).toBeGreaterThan(300);
  await x.waitForTimeout(4_000);
  const paused = await count();
  expect(paused).toBeLessThanOrEqual(440);
  await expect(x.locator('social-cockpit-notice .sky.still')).toContainText('Taking a short break.');
  await expect(x.getByRole('button', { name: 'Look for more' })).toBeHidden();
  await expect.poll(count, { timeout: 40_000 }).toBeGreaterThan(paused);
});

test('goes to the first posts that fit when nothing you were reading is left', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: null } }));
  await openEndless(3);
  await expect(x.locator('#p10010')).toBeVisible();
  await x.evaluate(() => scrollTo(0, 1500));
  await x.waitForTimeout(500);
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: 300 } }));
  await expect(x.locator('#p10019')).toBeInViewport();
  expect(await x.evaluate(() => scrollY)).toBe(0);
});

test('the looking bubble stays clear of X\'s button for new posts', async () => {
  flood = Array.from({ length: 40 }, (_, i) => ({ id: String(1000 + i), handle: `t${i}`, text: 'x', followers: 1, following: 1 }));
  await x.evaluate(() => {
    const bar = document.querySelector('[role="tablist"]')!.getBoundingClientRect();
    document.body.insertAdjacentHTML('beforeend', `<main><button id="more" aria-keyshortcuts="." style="position:fixed;left:0;width:100%;height:36px;top:${bar.bottom + 10}px">Show 35 posts</button></main>`);
  });
  await x.evaluate((u) => (window as any).load(u), `${url}?page=2`);
  const bubble = x.locator('social-cockpit-notice .box');
  await expect(bubble).toContainText('Looking…');
  const [a, b] = [(await bubble.boundingBox())!, (await x.locator('#more').boundingBox())!];
  expect(a.y).toBeGreaterThanOrEqual(b.y + b.height);
});

test('opens the new posts X holds back only while you wait for posts', async () => {
  const hold = () => x.evaluate(() => {
    document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<button aria-keyshortcuts="." onclick="window.opened=(window.opened||0)+1;this.remove()">35 Beitraege anzeigen</button>');
  });
  const opened = () => x.evaluate(() => (window as any).opened ?? 0);
  await openEndless(2);
  await expect(x.locator('social-cockpit-notice .sky')).toBeVisible();
  await hold();
  await expect.poll(opened).toBe(1);
  // With a full screen of posts, the button is yours.
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: null } }));
  await expect(x.locator('#p10000')).toBeVisible();
  await expect(x.locator('social-cockpit-notice .sky')).toBeHidden();
  await hold();
  await x.waitForTimeout(4_000);
  expect(await opened()).toBe(1);
});

test("replaces X's grey placeholder with the sky, until posts arrive", async () => {
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  await openEndless(99, held);
  const sky = x.locator('social-cockpit-notice .sky');
  await expect(sky).toContainText('Loading…');
  await expect(x.locator('#wait > *')).toHaveCSS('visibility', 'hidden');
  await x.screenshot({ path: 'test-results/sky-loading.png' });
  answer();
  await expect(sky).toContainText('Looking…');
});

test('never puts the loading sky over posts when X shows a grey placeholder among them', async () => {
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: null } }));
  await openEndless(1);
  await expect(x.locator('#p10000')).toBeVisible();
  const sky = x.locator('social-cockpit-notice .sky');
  await expect(sky).toBeHidden();
  const shape = '<div role="status" class="late"><div class="x-skeleton-shimmer" style="height:40px"></div></div>';
  // Inside a post, and beside the list.
  for (const [place, where] of [['#p10000 [role="article"]', 'beforeend'], ['main', 'afterbegin']] as const) {
    await x.evaluate(([p, w, html]) => document.querySelector(p!)!.insertAdjacentHTML(w as InsertPosition, html!), [place, where, shape]);
    await x.waitForTimeout(1_200);
    await expect(sky).toBeHidden();
    await expect(x.locator('.late > *')).toHaveCSS('visibility', 'visible');
    await x.evaluate(() => document.querySelector('.late')!.remove());
  }
});

test('in Following, a stranger\'s post goes when the reply that brought it is hidden', async () => {
  await x.goto('https://x.com/home?layout=new');
  await visible([101, 105], [102]);
  // friend is followed and too small for the range. goodfit and spammy fit, and are not followed.
  const post = (id: number, handle: string) => `<div role="article" data-href="/${handle}/status/${id}" id="t${id}">${handle}</div>`;
  await x.evaluate((html) => document.querySelector('#list')!.insertAdjacentHTML('afterbegin', html),
    `<li>${post(201, 'goodfit')}${post(202, 'friend')}</li><li>${post(203, 'goodfit')}${post(204, 'spammy')}</li><li>${post(205, 'goodfit')}${post(206, 'tester')}${post(207, 'friend')}</li>`);
  const shows = () => x.evaluate(() => [...document.querySelectorAll<HTMLElement>('[id^="t20"]')].filter((p) => p.offsetHeight > 1).map((p) => p.id));
  const all = ['t201', 't203', 't204', 't205', 't206'];
  // For You recommends the post itself, so it stays.
  await expect.poll(shows).toEqual(all);
  const open = (name: string) => x.evaluate((n) => { for (const t of document.querySelectorAll('[role=tab]')) t.setAttribute('aria-selected', String(t.textContent === n)); }, name);
  await open('Following');
  await expect.poll(shows).toEqual(['t203', 't204', 't205', 't206']);
  // The page's own thread is the same: goodfit, with a hidden reply from tiny.
  await visible([105], [101]);
  // It comes back with the reply.
  const save = (settings: object) => panel.evaluate((s) => (globalThis as any).chrome.storage.local.set({ settings: s }), settings);
  await save({ minFollowers: 15 });
  await expect.poll(shows).toEqual(['t201', 't202', 't203', 't204', 't205', 't206', 't207']);
  // A post by someone you follow belongs there by itself.
  await save({ maxFollowers: 100 });
  await x.evaluate((html) => document.querySelector('#list')!.insertAdjacentHTML('afterbegin', html), `<li>${post(208, 'friend')}${post(209, 'goodfit')}</li>`);
  await expect.poll(shows).toEqual(['t208', 't202', 't206', 't207']);
});

test('a thread with hidden posts does not look joined to the next post', async () => {
  // Three posts in one item, with X's lines between them, then a post on its own.
  const ids = [101, 102, 105];
  const post = (id: number, handle: string, i: number) => `<div role="article" data-href="/${handle}/status/${id}" id="t${id}"><article role="none"><div><div>
    ${i > 0 ? '<span class="absolute w-0.5 up">|</span>' : ''}<div>face</div>${i < 2 ? '<span class="w-0.5 flex-1 down">|</span>' : ''}</div><div>${handle}</div></div></article></div>`;
  await x.goto('https://x.com/home?layout=new');
  await visible([101, 105], [102]);
  await x.evaluate((html) => { document.querySelector('#list')!.insertAdjacentHTML('afterbegin', `<li id="thread">${html}</li>`); },
    ids.map((id, i) => post(id, ['goodfit', 'tiny', 'spammy'][i]!, i)).join(''));
  const lines = () => x.evaluate(() => Object.fromEntries([...document.querySelectorAll('#thread [role="article"]')].map((p) => [p.id, {
    seen: (p as HTMLElement).offsetHeight > 0,
    lines: [...p.querySelectorAll('span')].filter((l) => l.offsetHeight > 0 && getComputedStyle(l).visibility === 'visible').map((l) => l.className.split(' ').at(-1)).join(),
    divider: getComputedStyle(p).borderBottomWidth,
    label: getComputedStyle(p.querySelector('article')!, '::before').content,
  }])));
  const post101 = { seen: true, lines: '', divider: '1px', label: 'none' };
  await expect.poll(lines).toEqual({
    t101: post101,
    t102: { seen: false, lines: '', divider: '0px', label: 'none' },
    t105: { seen: true, lines: '', divider: '0px', label: '"Replying to @tiny"' },
  });
  // X sometimes says who a reply is to. Once is enough.
  await x.evaluate(() => document.querySelector('#t105 article > div > div:last-child')!.insertAdjacentHTML('beforeend', '<div><div id="r1-reply">Antwort an @tiny</div></div>'));
  await expect.poll(async () => (await lines()).t105!.label).toBe('none');
  // A whole thread keeps X's own lines.
  await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ settings: { minFollowers: null } }));
  await expect.poll(lines).toEqual({
    t101: { seen: true, lines: 'down', divider: '0px', label: 'none' },
    t102: { seen: true, lines: 'up,down', divider: '0px', label: 'none' },
    t105: { seen: true, lines: 'up', divider: '0px', label: 'none' },
  });
});
