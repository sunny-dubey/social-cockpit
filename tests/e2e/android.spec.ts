import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { newTimeline, timeline, type FakePost } from '../fixtures';

/** Runs the Android app's own bundles at phone size. This file plays the part of MainActivity.java. */
const assets = resolve('android/app/src/main/assets');
const feedScript = readFileSync(`${assets}/feed.js`, 'utf8');
const POSTS: FakePost[] = [
  { id: '101', handle: 'goodfit', text: 'Kubernetes tips', followers: 5000, following: 300, likes: 40 },
  { id: '102', handle: 'tiny', text: 'hello', followers: 12, following: 80, likes: 20 },
  { id: '105', handle: 'quiet', text: 'few likes', followers: 5000, following: 300, likes: 4 },
  { id: '106', handle: 'brand', text: 'Buy now', followers: 5000, following: 300, likes: 90, ad: true },
  { id: '108', handle: 'tester', text: 'my own post', followers: 3, following: 3, likes: 0 },
];
// X on a phone: the profile link is in a closed menu, so only the menu's button names you.
const html = `<!doctype html><meta name="viewport" content="width=device-width"><title>mock</title>
<button data-testid="DashButton_ProfileIcon_Link"><div data-testid="UserAvatar-Container-Tester">Me</div></button>
<div data-testid="primaryColumn"><div role="tablist"><div role="tab" aria-selected="true">For you</div><div role="tab" aria-selected="false">Following</div></div><div id="list"></div></div>
<script>
const x=new XMLHttpRequest();x.open('GET','/i/api/graphql/abc/HomeTimeline');x.onload=()=>{for(const p of ${JSON.stringify(POSTS)}){
const d=document.createElement('div');d.dataset.testid='cellInnerDiv';d.id='p'+p.id;
d.innerHTML='<article data-testid="tweet"><div data-testid="User-Name"><a href="/'+p.handle+'">'+p.handle+'</a><a href="/'+p.handle+'/status/'+p.id+'"><time>1h</time></a></div><p>'+p.text+'</p></article>';list.append(d)}};x.send();
</script>`;

test.use({ viewport: { width: 393, height: 780 }, hasTouch: true, isMobile: true });

const open = async (x: Page, settings: object | null = null) => {
  await x.route('https://x.com/**', (route) =>
    route.request().url().includes('/graphql/')
      ? route.fulfill({ json: timeline(POSTS) })
      // Strict about styles, so the app's own must not depend on what X allows.
      : route.fulfill({ contentType: 'text/html', body: html, headers: { 'content-security-policy': "style-src 'self'" } }));
  await x.addInitScript(`window.__socialCockpitSettings=${JSON.stringify(settings)};\n${feedScript}`);
  await x.goto('https://x.com/home');
  await expect(x.locator('#p101')).toBeAttached();
};
const visible = async (x: Page, ids: number[], hidden: number[]) => {
  for (const id of ids) await expect(x.locator(`#p${id}`)).toBeVisible();
  for (const id of hidden) await expect(x.locator(`#p${id}`)).toBeHidden();
};

test('android: filters from the first load, with saved settings, and never hides your own posts', async ({ page }) => {
  await open(page, { minFollowers: 300 });
  await visible(page, [101, 105, 108], [102, 106]);
  expect(await page.evaluate(() => '__socialCockpitSettings' in window)).toBe(false);
});

test('android: a new install only hides ads', async ({ page }) => {
  await open(page);
  await visible(page, [101, 102, 105, 108], [106]);
});

test('android: Dim is on for a new install, and stays off once turned off', async ({ page, context }) => {
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('data-social-cockpit-dim');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(21, 32, 43)');
  const other = await context.newPage();
  await open(other, { dim: false });
  await visible(other, [101], []);
  await expect(other.locator('html')).not.toHaveAttribute('data-social-cockpit-dim');
});

test('android: starts with the settings you saved', async ({ page }) => {
  await open(page, { minFollowers: null, maxFollowers: 100, hideAds: true });
  await visible(page, [102, 108], [101, 105, 106]);
});

test('android: the panel changes the feed, counts posts, and saves', async ({ page: x, context }) => {
  await open(x, { minFollowers: 300 });
  const panel = await context.newPage();
  const errors: string[] = [];
  panel.on('pageerror', (e) => errors.push(e.message));
  let saved = '';
  await panel.exposeFunction('toApp', async (kind: 'save' | 'count', value: any) => {
    if (kind === 'save') {
      saved = value;
      await x.evaluate(`window.__socialCockpit&&window.__socialCockpit.set(${value})`);
    } else {
      const answer = await x.evaluate('window.__socialCockpit?window.__socialCockpit.count():null');
      await panel.evaluate(`socialCockpitReply(${value},${JSON.stringify(answer)})`);
    }
  });
  await panel.addInitScript(() => {
    const w = window as any;
    w.open = false;
    w.asked = 0;
    w.Cockpit = { isOpen: () => w.open, load: () => '{"minFollowers":300}', version: () => '1.2.3', save: (json: string) => void w.toApp('save', json), count: (id: number) => { w.asked++; void w.toApp('count', id); } };
  });
  await panel.setViewportSize({ width: 393, height: 546 });
  await panel.goto(pathToFileURL(`${assets}/panel.html`).href);
  // A closed panel leaves the feed alone.
  await panel.waitForTimeout(2_500);
  expect(await panel.evaluate(() => (window as any).asked)).toBe(0);
  await panel.evaluate(() => { (window as any).open = true; });
  await expect(panel.getByRole('switch', { name: 'Hide ads' })).toBeChecked();
  await expect(panel.locator('.live')).toHaveText('For You');
  await expect(panel.locator('.types')).not.toContainText(/\d/);
  await panel.getByLabel('Minimum likes').fill('10');
  await panel.getByLabel('Minimum likes').blur();
  await visible(x, [101, 108], [102, 105, 106]);
  await panel.getByRole('switch', { name: 'Hide ads' }).tap();
  await visible(x, [101, 106, 108], [102, 105]);
  expect(JSON.parse(saved)).toMatchObject({ minLikes: 10, hideAds: false });
  // Nothing is wider than the phone.
  expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  await expect(panel.getByText('1.2.3')).toBeAttached();
  expect(errors).toEqual([]);
  await panel.screenshot({ path: 'test-results/android-panel.png' });
});

// X's rebuilt list: it draws only the rows near the screen, puts each at a place worked out from the heights it has
// measured, and does not believe a row that has content but no size (seen on x.com in December 2026).
const listHtml = `<!doctype html><meta name="viewport" content="width=device-width"><title>mock</title><style>body{margin:0}</style>
<div role="tablist"><div role="tab" aria-selected="true">For you</div><div role="tab" aria-selected="false">Following</div></div>
<ul id="list" style="position:relative;margin:0;padding:0;list-style:none"></ul>
<script>
const sizes=new Map(),rows=new Map();let posts=[];
const measure=(els)=>{let changed=false;for(const li of els){const h=li.offsetHeight,w=li.offsetWidth,i=+li.dataset.index;
if((h>0||w>0&&li.childElementCount===0)&&sizes.get(i)!==h){sizes.set(i,h);changed=true}}return changed};
const seen=new ResizeObserver((es)=>{if(measure(es.map(e=>e.target)))draw()});
const draw=()=>{let y=0;const top=scrollY-list.offsetTop,fresh=[],keep=new Set();
posts.forEach((t,i)=>{const h=sizes.get(i)??300;if(y+h>=top-400&&y<=top+innerHeight+400){keep.add(i);let li=rows.get(i);
if(!li){const u=t.core.user_results.result.core.screen_name;li=document.createElement('li');li.dataset.index=i;li.id='p'+t.rest_id;li.style.cssText='position:absolute;top:0;left:0;width:100%';
li.innerHTML='<article role="none"><div role="article" data-href="/'+u+'/status/'+t.rest_id+'" style="height:200px;border-bottom:1px solid"><div id="r'+t.rest_id+'-author"><a href="/'+u+'">'+u+'</a></div></div></article>';
rows.set(i,li);list.append(li);seen.observe(li);fresh.push(li)}li.style.transform='translateY('+y+'px)'}y+=h});
for(const [i,li] of rows)if(!keep.has(i)){seen.unobserve(li);li.remove();rows.delete(i)}
list.style.height=y+'px';if(measure(fresh))draw()};
addEventListener('scroll',draw);
fetch('/graphql/abc/HomeTimeline').then(r=>r.json()).then(j=>{posts=j.data.posts.map(p=>p.tweet_results.result);draw()});
</script>`;

test('android: hidden posts leave no gaps in a list that X lays out itself', async ({ page: x }) => {
  // One post that fits, then a run of posts that do not.
  const posts: FakePost[] = Array.from({ length: 120 }, (_, i) => (
    { id: String(1000 + i), handle: `user${i}`, text: 'hi', followers: i % 6 ? 5 : 5000, following: 10, likes: 1 }));
  await x.route('https://x.com/**', (route) =>
    route.request().url().includes('/graphql/')
      ? route.fulfill({ json: newTimeline(posts) })
      : route.fulfill({ contentType: 'text/html', body: listHtml }));
  await x.addInitScript(`window.__socialCockpitSettings={"minFollowers":300};\n${feedScript}`);
  await x.goto('https://x.com/home');
  await expect(x.locator('#p1000')).toBeVisible();
  const look = () => x.evaluate(() => {
    const boxes = [...document.querySelectorAll('#list [role="article"]')].map((el) => el.getBoundingClientRect())
      .filter((b) => b.height > 0).sort((a, b) => a.top - b.top);
    const gaps = boxes.slice(1).map((b, i) => b.top - boxes[i]!.bottom);
    return boxes.length > 2 && gaps.every((gap) => gap >= 0 && gap <= 10) ? 'close together' : `${boxes.length} posts, gaps ${gaps}`;
  });
  for (const top of [0, 700, 1400, 300]) {
    await x.evaluate((y) => scrollTo(0, y), top);
    await expect.poll(look, { timeout: 3_000 }).toBe('close together');
  }
  await expect(x.locator('#p1001 [role="article"]')).toBeHidden();
});

test('android: the sky fills an empty feed, above X\'s bottom bar, and opens new posts', async ({ page: x }) => {
  const posts: FakePost[] = Array.from({ length: 60 }, (_, i) => ({ id: String(1000 + i), handle: `user${i}`, text: 'hi', followers: i ? 5 : 5000, following: 10, likes: 1 }));
  const extra = `<div id="bar" style="position:fixed;bottom:0;width:100%;height:53px;background:#eee"></div>`;
  await x.route('https://x.com/**', (route) =>
    route.request().url().includes('/graphql/')
      ? route.fulfill({ json: newTimeline(posts) })
      : route.fulfill({ contentType: 'text/html', body: listHtml.replace('<ul', `<main></main><section><div role="status"><svg class="animate-spin"></svg></div></section>${extra}<ul`), headers: { 'content-security-policy': "style-src-elem 'self'" } }));
  await x.addInitScript(`window.__socialCockpitSettings={"minFollowers":300};\n${feedScript}`);
  await x.goto('https://x.com/home');
  const sky = x.locator('social-cockpit-notice .sky');
  await expect(sky).toBeVisible();
  await expect(sky).toHaveCSS('position', 'fixed');
  const [box, bar] = [(await sky.boundingBox())!, (await x.locator('#bar').boundingBox())!];
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
  expect(box.width).toBe((await x.locator('#list').boundingBox())!.width);
  // X's loading sign must not cover the words, and must come back once the sky goes.
  const sign = () => x.evaluate(() => getComputedStyle(document.querySelector('section [role="status"]')!, '::before').visibility);
  expect(await sign()).toBe('hidden');
  expect(await x.evaluate(() => {
    const page = document.documentElement;
    page.removeAttribute('data-social-cockpit-sky');
    const without = getComputedStyle(document.querySelector('section [role="status"]')!, '::before').visibility;
    page.setAttribute('data-social-cockpit-sky', '');
    return without;
  })).toBe('visible');
  await x.waitForTimeout(500);
  await x.screenshot({ path: 'test-results/android-sky.png' });
  await x.evaluate(() => {
    // As X makes it on a phone: no shortcut, only profile pictures and words.
    const place = document.createElement('section');
    place.innerHTML = '<div role="status"><div><button type="button"><img alt="">35 Beiträge anzeigen</button></div></div>';
    place.querySelector('button')!.onclick = () => { (window as any).opened = true; place.remove(); };
    document.querySelector('main')!.append(place);
  });
  await expect.poll(() => x.evaluate(() => (window as any).opened)).toBe(true);
  await expect(sky).toContainText('Only 1 of 60 posts fits.', { timeout: 28_000 });
  await x.screenshot({ path: 'test-results/android-sky-few.png' });
});

test('android: a message stays on the screen and clear of X\'s button at the top of the list', async ({ page: x }) => {
  const posts: FakePost[] = Array.from({ length: 60 }, (_, i) => ({ id: String(1000 + i), handle: `user${i}`, text: 'hi', followers: 5, following: 10, likes: 1 }));
  // As X makes it on a phone: tabs with a button beside them, new posts held back in the first row, and accounts to follow.
  const rows = `<li data-key="leading-row" style="height:60px"><button type="button" id="more" style="display:block;margin:12px auto;height:36px;width:200px"><img alt="">35 Beiträge anzeigen</button></li>
<li id="who" data-key="leading-row" style="height:700px"><a href="/someone">Someone</a><button type="button" id="other"><img alt=""></button></li>`;
  await x.route('https://x.com/**', (route) =>
    route.request().url().includes('/graphql/')
      ? route.fulfill({ json: newTimeline(posts) })
      : route.fulfill({ contentType: 'text/html', body: listHtml.replace('role="tablist"', 'role="tablist" style="width:345px"')
        .replace(/<ul id="list".*<\/ul>/, (list) => `<main>${list.replace('></ul>', `>${rows}</ul>`)}</main>`) }));
  await x.addInitScript(`window.__socialCockpitSettings={"minFollowers":300};\n${feedScript}`);
  await x.goto('https://x.com/home');
  const message = x.locator('social-cockpit-notice .box:not(.sky)');
  await expect(message).toContainText('None of 60 posts fit.');
  const [box, more] = [(await message.boundingBox())!, (await x.locator('#more').boundingBox())!];
  expect(box.y).toBeGreaterThanOrEqual(more.y + more.height);
  expect(box.x).toBeGreaterThanOrEqual(12);
  expect(box.x + box.width).toBeLessThanOrEqual(393 - 12);
  // Once the feed has room, the held-back posts open, and nothing else is pressed.
  await x.evaluate(() => {
    for (const id of ['more', 'other']) document.getElementById(id)!.onclick = (e) => { ((window as any).pressed ??= []).push(id); if (id === 'more') (e.currentTarget as Element).closest('li')!.remove(); };
    document.getElementById('who')!.style.height = '200px';
  });
  await expect.poll(() => x.evaluate(() => (window as any).pressed)).toEqual(['more']);
  await x.waitForTimeout(3_500); // past the wait before it opens more
  expect(await x.evaluate(() => (window as any).pressed)).toEqual(['more']);
});

test('android: says when there is something to see, so the loading screen can go', async ({ page: x }) => {
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  await x.route('https://x.com/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/graphql/')) await held;
    if (url.includes('/graphql/')) return route.fulfill({ json: timeline(POSTS) });
    return route.fulfill({ contentType: 'text/html', body: url.endsWith('/empty') ? '<p>X</p>' : url.endsWith('/login') ? '<input>' : html });
  });
  await x.addInitScript(feedScript);
  const look = () => x.evaluate(() => (window as any).__socialCockpit.look());
  await x.goto('https://x.com/empty');
  expect(await look()).toBe('');
  await x.goto('https://x.com/login');
  expect(await look()).toBe('ready');
  await x.goto('https://x.com/home');
  expect(await look()).toBe('page');
  answer();
  await expect.poll(look).toBe('ready');
});

test('android: filters a post that X puts in a box already on the page', async ({ page: x }) => {
  await open(x, { minFollowers: 300 });
  await visible(x, [101], [102]);
  // First a change that cannot matter, then the row gets another post.
  await x.evaluate(() => {
    const row = document.querySelector('#p101')!;
    row.querySelector('p')!.append(document.createElement('i'));
    row.replaceChildren(...document.querySelector('#p102')!.cloneNode(true).childNodes);
  });
  await expect(x.locator('#p101')).toBeHidden();
});

test('android: checks the feed again for a link in a post, but not for links elsewhere', async ({ page: x }) => {
  await open(x, { minFollowers: 300 });
  await x.waitForTimeout(300);
  const lookups = (where: string) => x.evaluate(async (selector) => {
    const original = Document.prototype.querySelectorAll;
    let count = 0;
    Document.prototype.querySelectorAll = function (this: Document, query: string) {
      if (query === 'article[data-testid="tweet"]') count++;
      return original.call(this, query);
    } as typeof original;
    const link = document.createElement('a');
    link.href = '/someone';
    document.querySelector(selector)!.append(link);
    await Promise.resolve(); // the filter hears of changes here, before anything is drawn
    Document.prototype.querySelectorAll = original;
    return count;
  }, where);
  expect(await lookups('body')).toBe(0);
  expect(await lookups('#p101 article')).toBeGreaterThan(0);
});

test('android: pulling down never reloads over an unsent post or another page', async ({ page: x }) => {
  await open(x);
  const can = () => x.evaluate(() => (window as any).__socialCockpit.canRefresh());
  expect(await can()).toBe(true);
  await x.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<textarea id="draft">Hello</textarea>'));
  expect(await can()).toBe(false);
  await x.evaluate(() => { document.querySelector('#draft')!.remove(); document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="photo"></div>'); });
  expect(await can()).toBe(false);
  await x.evaluate(() => { document.querySelector('#photo')!.remove(); history.pushState({}, '', '/goodfit/status/101'); });
  expect(await can()).toBe(false);
});
