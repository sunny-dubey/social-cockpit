/**
 * Checks the extension on the real X, with a browser and sign-in of its own. It never likes, follows or posts.
 *
 *   npm run check:x -- --sign-in        opens the browser so you can sign in, once
 *   npm run check:x                     runs the checks
 *   npm run check:x -- --save           also saves a cleaned sample of X's data for the unit tests
 *   npm run check:x -- --clean <file>   cleans a response you saved yourself
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { runnerImport } from 'vite';

const project = fileURLToPath(new URL('../..', import.meta.url));
const samples = join(project, 'tests/real');
// Holds your X login, so it stays outside the project.
const profile = join(homedir(), '.social-cockpit/chrome');
const load = async (path) => (await runnerImport(join(project, path), { configFile: false, logLevel: 'error' })).module;
const { isTimelineUrl, readTimeline } = await load('lib/x-adapter.ts');
const { clean } = await load('tests/live/clean.ts');

const ensure = (ok, problem) => { if (!ok) throw new Error(problem); };
const sizes = (raw) => {
  const { accounts, likes, ads, articles, contents } = readTimeline(raw);
  return [accounts, likes, ads, articles, contents].map((part) => part.size).join();
};

/** Saves a cleaned copy, once it is sure the filter reads as much from it as from the real one. */
export function save(raw, name, folder = samples) {
  const safe = clean(raw);
  ensure(sizes(safe) === sizes(raw), 'Cleaning changed what the filter can read, so nothing was saved.');
  ensure(readTimeline(safe).likes.size, 'There are no readable posts in it, so nothing was saved.');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${name}.json`);
  writeFileSync(file, `${safe}\n`);
  return file;
}

/** Runs every check in a browser that has the extension. Returns the timelines X sent. */
export async function check(context, say = console.log) {
  let failed = 0;
  const step = async (name, run) => {
    try {
      say(`ok    ${name}: ${await run()}`);
    } catch (e) {
      failed++;
      say(`FAIL  ${name}: ${e.message.split('\n')[0]}`);
    }
  };
  const timelines = [];
  context.on('response', async (response) => {
    if (!isTimelineUrl(response.url()) || !response.ok()) return;
    try { timelines.push(await response.text()); } catch { /* the page moved on */ }
  });

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/sidepanel.html`);
  const set = (settings) => panel.evaluate((next) => chrome.storage.local.set({ settings: next }), settings);
  const off = { useFollowers: false, useFollowing: false, useLikes: false, hideAds: false };
  await set(off);

  const x = await context.newPage();
  const tab = await panel.evaluate(async () => (await chrome.tabs.query({})).at(-1).id);
  await x.goto('https://x.com/home');
  await x.bringToFront(); // X and the filter rest in a tab you cannot see
  const count = () => panel.evaluate((to) => chrome.tabs.sendMessage(to, 'social-cockpit:count').catch(() => null), tab);
  const until = async (fits, problem, ms = 20_000) => {
    for (const end = Date.now() + ms; ; await x.waitForTimeout(250)) {
      const now = await count();
      if (now && fits(now)) return now;
      ensure(Date.now() < end, `${problem}${now?.warning ? ` (${now.warning})` : ''}`);
    }
  };

  let posts = [];
  await step('finds posts', async () => {
    await until((now) => now.feed, 'The home feed was not recognised. Are you signed in? Run with --sign-in first.');
    await until((now) => now.total > 0, 'No posts were found on the page. Are you signed in? If not, run with --sign-in first.');
    // Far enough to meet a fair number of posts.
    for (let i = 0; i < 4; i++) {
      await x.mouse.move(400, 400);
      await x.mouse.wheel(0, 1_200);
      await x.waitForTimeout(700);
    }
    ({ posts } = await until((now) => now.total >= 5, 'Fewer than 5 posts were found.'));
    return `${posts.length} posts`;
  });
  await step("reads X's data", async () => {
    ensure(timelines.length, 'X sent no timeline we recognise. Its address may have changed.');
    const bad = timelines.filter((raw) => readTimeline(raw).unreadable).length;
    ensure(!bad, `${bad} of ${timelines.length} timelines could not be read.`);
    return `${timelines.length} timelines`;
  });
  await step('knows the counts', async () => {
    ensure(posts.length, 'There were no posts to look at.');
    const known = Object.fromEntries(['followers', 'following', 'likes'].map((key) => [key, posts.filter((post) => post[key] !== undefined).length]));
    const said = Object.entries(known).map(([key, n]) => `${key} ${n}/${posts.length}`).join(', ');
    // X can leave out a number now and then.
    ensure(Object.values(known).every((n) => n >= posts.length * 0.9), `Too many are missing: ${said}`);
    return said;
  });
  await step('hides posts outside the range', async () => {
    const all = posts.map((post) => post.followers).filter((n) => n !== undefined).sort((a, b) => a - b);
    ensure(all.length && all[0] !== all.at(-1), 'The posts met do not differ in followers, so this could not be checked.');
    const middle = all[Math.floor(all.length / 2)];
    // From the middle up, unless that would be everyone.
    const minFollowers = middle > all[0] ? middle : middle + 1;
    await set({ ...off, useFollowers: true, minFollowers });
    await x.waitForTimeout(1_000);
    const now = await until((c) => c.posts.some((post) => !post.shown), 'Nothing was hidden.');
    const small = now.posts.filter((post) => post.shown && !(post.followers >= minFollowers)).length;
    // Your own posts always show.
    ensure(small <= 1, `${small} posts outside the range are showing.`);
    const tall = await x.evaluate(() => [...document.querySelectorAll('[data-social-cockpit-hidden]')].filter((el) => getComputedStyle(el).visibility === 'visible' && el.getBoundingClientRect().height > 1).length);
    ensure(!tall, `${tall} posts are marked as hidden but can still be seen.`);
    return `${now.posts.filter((post) => !post.shown).length} hidden, ${now.shown} showing`;
  });
  await step('hides ads', async () => {
    const ads = [...new Set(timelines.flatMap((raw) => [...readTimeline(raw).ads]))];
    if (!ads.length) return 'NOT CHECKED, as X sent no ads this time';
    await set({ ...off, hideAds: true });
    await x.waitForTimeout(1_000);
    const seen = await x.evaluate((ids) => {
      const found = ids.map((id) => document.querySelector(`[data-href*="/status/${id}"], article a[href*="/status/${id}"]`)).filter(Boolean);
      return { found: found.length, showing: found.filter((el) => !el.closest('[data-social-cockpit-hidden]')).length };
    }, ads);
    ensure(!seen.showing, `${seen.showing} of ${seen.found} ads on the page are showing.`);
    return seen.found ? `${seen.found} hidden` : `NOT CHECKED, as none of the ${ads.length} ads X sent is on the page now`;
  });
  await set(off);
  return { failed, timelines };
}

async function main(args) {
  if (args[0] === '--clean') {
    ensure(args[1], 'Say which file to clean.');
    console.log(`Saved ${save(readFileSync(resolve(args[1]), 'utf8'), 'saved')}`);
    return;
  }
  const signIn = args.includes('--sign-in');
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  if (signIn) {
    console.log('Sign in to X in the window that opens, then quit that browser.');
    // An ordinary window that nothing controls. The two options keep the sign-in readable for the checks later.
    const browser = spawn(chromium.executablePath(), [`--user-data-dir=${profile}`, '--use-mock-keychain', '--password-store=basic', '--no-first-run', 'https://x.com/login'], { stdio: 'ignore' });
    await new Promise((done, fail) => browser.on('exit', done).on('error', fail));
    return;
  }
  const extension = join(project, '.output/chrome-mv3');
  ensure(existsSync(extension), 'Run "npm run build" first.');
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: false, viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const { failed, timelines } = await check(context);
    if (args.includes('--save')) {
      // The one with the most to test: ads first, then posts.
      const worth = (raw) => { const { ads, likes } = readTimeline(raw); return (ads.size ? 1_000 : 0) + likes.size; };
      const best = timelines.sort((a, b) => worth(b) - worth(a))[0];
      ensure(best, 'X sent no timeline to save.');
      console.log(`Saved ${save(best, 'home')}. Look through it before you commit it.`);
    }
    process.exitCode = failed ? 1 : 0;
  } finally {
    await context.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
