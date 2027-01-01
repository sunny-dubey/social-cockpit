/**
 * Tests the installed debug app against the live X feed: real taps through adb, real panel controls, real posts.
 * It never posts, likes, follows or signs in or out, and puts your settings back at the end.
 *   node .claude/skills/test-android/check.mjs [--shots <folder>] [--only <word in a check's name>] [--part 1/2]
 * All of it takes about two minutes on one phone. `--part 1/2` and `--part 2/2` take about one each.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const APP = 'app.socialcockpit';
const PORT = 9333;
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const shots = arg('--shots') ?? join(tmpdir(), 'social-cockpit-shots');
const only = arg('--only')?.toLowerCase();
const [part, parts] = (arg('--part') ?? '1/1').split('/').map(Number);
mkdirSync(shots, { recursive: true });
const sdk = [process.env.ANDROID_HOME, join(homedir(), 'Library/Android/sdk'), join(homedir(), 'Android/Sdk')].find((p) => p && existsSync(join(p, 'platform-tools')));
const adbPath = sdk ? join(sdk, 'platform-tools/adb') : 'adb';
const list = execFileSync(adbPath, ['devices'], { encoding: 'utf8' }).split('\n').slice(1).filter((l) => l.endsWith('\tdevice')).map((l) => l.split('\t')[0]);
// Only the virtual phone, unless you name another: some checks switch its network and theme.
const serial = process.env.ANDROID_SERIAL ?? list.find((id) => id.startsWith('emulator-'));
if (!serial) { console.error('No virtual phone is running. Start it with: npm run android:phone -- --window'); process.exit(2); }
const adb = (...a) => execFileSync(adbPath, ['-s', serial, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 5e7 });
const sh = (cmd) => adb('shell', cmd).trim();
const quiet = (cmd) => { try { return sh(cmd); } catch { return ''; } };
const shot = (name) => writeFileSync(join(shots, `${name}.png`), execFileSync(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 5e7 }));

async function until(what, test, ms = 15_000, every = 200) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { const got = await test(); if (got) return got; last = got; } catch (e) { last = e.message; }
    await wait(every);
  }
  throw new Error(`timed out waiting for ${what}${typeof last === 'string' ? ` (${last})` : ''}`);
}

/** Runs code in one of the app's two pages. */
async function connect(match) {
  const target = await until(`the ${match} page`, async () => (await (await fetch(`http://localhost:${PORT}/json`)).json()).find((t) => t.url.includes(match)));
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { socket.onopen = ok; socket.onerror = () => bad(new Error('no connection')); });
  let id = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  return {
    close: () => socket.close(),
    run: (code) => new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(new Error('the page did not answer')), 8_000);
      waiting.set(++id, (m) => {
        clearTimeout(timer);
        const problem = m.error?.message ?? m.result?.exceptionDetails?.exception?.description;
        problem ? bad(new Error(problem)) : ok(m.result.result.value);
      });
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } }));
    }),
  };
}

let feed, panel;
async function attach() {
  feed?.close(); panel?.close();
  const pid = await until('the app to start', () => quiet(`pidof ${APP}`));
  await until('the app\'s pages', () => { adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`); return true; });
  feed = await connect('x.com');
  await until('the feed', () => feed.run('window.__socialCockpit?.look()==="ready"'), 30_000);
  panel = await connect('panel.html');
  await until('the panel', () => panel.run('!!document.querySelector("h1")'));
}
const launch = () => sh(`am start -n ${APP}/.MainActivity`);
const count = () => feed.run('window.__socialCockpit.count()');
const saved = () => panel.run('JSON.parse(Cockpit.load())');
const isOpen = () => panel.run('Cockpit.isOpen()');

const [width, height] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
const dp = Number(sh('wm density').match(/(\d+)\s*$/)[1]) / 160;
const tap = (x, y) => sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
const swipe = (x1, y1, x2, y2, ms) => sh(`input swipe ${[x1, y1, x2, y2, ms].map(Math.round).join(' ')}`);
const swipeUp = () => swipe(width / 2, height * 0.7, width / 2, height * 0.35, 250);
const swipeDown = () => swipe(width / 2, height * 0.35, width / 2, height * 0.7, 250);
/** Where something of the app's own is on the screen, or undefined. */
function find(description) {
  quiet('uiautomator dump /sdcard/social-cockpit-ui.xml');
  const node = quiet('cat /sdcard/social-cockpit-ui.xml').match(new RegExp(`content-desc="${description}[^>]*bounds="\\[(-?\\d+),(-?\\d+)\\]\\[(-?\\d+),(-?\\d+)\\]"`));
  if (!node) return;
  const [l, t, r, b] = node.slice(1).map(Number);
  return { l, t, r, b, x: (l + r) / 2, y: (t + b) / 2 };
}
const button = () => { const b = find('Filters'); return b && b.r > 0 && b.l >= 0 ? b : undefined; };
async function openPanel() {
  if (await isOpen()) return;
  await feed.run('scrollTo(0,0)');
  const b = await until('the logo button', button);
  tap(b.x, b.y);
  await until('the panel to open', isOpen, 4_000);
}
async function closePanel() {
  if (await isOpen()) { sh('input keyevent BACK'); await until('the panel to close', async () => !(await isOpen()), 4_000); }
  await wait(300); // the slide
}

// Presses the panel's own controls, not its insides.
const control = (label) => `document.querySelector('[aria-label=${JSON.stringify(label)}]')`;
const press = (label, on) => panel.run(`(()=>{const el=${control(label)};if(!el)throw Error('no control: '+${JSON.stringify(label)});const now=el.type==='checkbox'?el.checked:el.getAttribute('aria-pressed')==='true';if(now!==${on})el.click();})()`);
const type = (label, text) => panel.run(`(()=>{const el=${control(label)};if(!el)throw Error('no field: '+${JSON.stringify(label)});el.focus();el.value=${JSON.stringify(text)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
const TYPES = { showText: 'Text only', showMedia: 'Images and videos', showLinks: 'Links', showQuotes: 'Quotes' };
/** Everything off, ads included, so what is hidden is hidden by the filter being tested and nothing else. */
async function clear() {
  await press('Articles only', false);
  await until('the other filters', () => panel.run(`!!${control('Filter by likes')}`), 3_000);
  for (const label of Object.values(TYPES)) await press(label, true);
  for (const kind of ['followers', 'following', 'follower ratio', 'likes']) {
    await press(`Filter by ${kind}`, true);
    await until(`the ${kind} fields`, () => panel.run(`!!${control(`Minimum ${kind}`)}`), 3_000);
    await type(`Minimum ${kind}`, ''); await type(`Maximum ${kind}`, '');
    await press(`Filter by ${kind}`, false);
  }
  await press('Hide ads', false);
}
/** Waits for the feed to work through some posts under the new settings. */
async function judged(least = 6) {
  await wait(700); // the app gathers changes for 350 ms
  return until(`${least} posts to be checked`, async () => { const c = await count(); return c?.total >= least && c; }, 20_000);
}
/** Every post must be showing exactly when it fits. */
function exact(c, fits) {
  const wrong = c.posts.filter((p) => p.shown !== fits(p));
  if (wrong.length) throw new Error(`${wrong.length} of ${c.posts.length} posts are wrong, such as ${JSON.stringify(wrong[0])}`);
  return `${c.shown} of ${c.total} showing, all correct`;
}
const kinds = ({ content: c }) => (!c ? [] : c.quote ? ['showQuotes'] : !c.media && !c.link ? ['showText'] : [c.media && 'showMedia', c.link && 'showLinks'].filter(Boolean));
const ensure = (ok, message) => { if (!ok) throw new Error(message); };
const born = () => feed.run('performance.timeOrigin');
const reloaded = async (before) => {
  await until('the page to reload', async () => (await born()) !== before, 15_000);
  await until('the feed to come back', () => feed.run('window.__socialCockpit?.look()==="ready"'), 30_000);
};

const checks = [
  ['is the version in package.json', async () => {
    const want = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url))).version;
    const got = await panel.run('Cockpit.version()');
    ensure(got === want, `installed ${got}, project ${want}`);
    return got;
  }],
  ['logo button opens the panel, and X keeps running behind it', async () => { await closePanel(); await openPanel(); await wait(500); shot('panel'); }],
  ['no filters: everything shows', async () => { await openPanel(); await clear(); return exact(await judged(), () => true); }],
  ...Object.entries(TYPES).map(([key, label]) => [`only ${label.toLowerCase()}`, async () => {
    await openPanel(); await clear();
    for (const other of Object.values(TYPES)) if (other !== label) await press(other, false);
    return exact(await judged(), (p) => kinds(p).includes(key));
  }]),
  ['the last post type cannot be turned off', async () => {
    await openPanel(); await clear();
    for (const label of Object.values(TYPES)) await press(label, false);
    const s = await saved();
    ensure(Object.keys(TYPES).filter((k) => s[k]).length === 1, 'every type is off');
  }],
  ...[
    ['followers', 'Minimum', '10k', (p) => p.followers >= 10_000],
    ['followers', 'Maximum', '5,000', (p) => p.followers <= 5_000],
    ['following', 'Minimum', '500', (p) => p.following >= 500],
    ['following', 'Maximum', '1k', (p) => p.following <= 1_000],
    ['follower ratio', 'Minimum', '1.5', (p) => p.followers > 0 && p.followers / p.following >= 1.5],
    ['likes', 'Minimum', '100', (p) => p.likes >= 100],
    ['likes', 'Maximum', '1.2k', (p) => p.likes <= 1_200],
  ].map(([kind, end, text, fits]) => [`${kind} ${end.toLowerCase()} ${text}`, async () => {
    await openPanel(); await clear();
    await press(`Filter by ${kind}`, true);
    await until('the field', () => panel.run(`!!${control(`${end} ${kind}`)}`), 3_000);
    await type(`${end} ${kind}`, text);
    const c = await judged();
    if (kind === 'likes' && end === 'Minimum') { await closePanel(); shot('likes-filter'); }
    return exact(c, fits);
  }]),
  ['a field ignores text that is not a number', async () => {
    await openPanel(); await clear(); await press('Filter by likes', true);
    await until('the field', () => panel.run(`!!${control('Minimum likes')}`), 3_000);
    await type('Minimum likes', '50'); await type('Minimum likes', 'abc');
    ensure((await saved()).minLikes === 50, `saved ${(await saved()).minLikes}`);
  }],
  ['a minimum above the maximum says nobody fits', async () => {
    await openPanel(); await clear(); await press('Filter by likes', true);
    await until('the field', () => panel.run(`!!${control('Minimum likes')}`), 3_000);
    await type('Minimum likes', '100'); await type('Maximum likes', '10');
    const text = await until('the message', () => panel.run('/Nobody fits/.test(document.querySelector("h1").textContent)&&document.querySelector("h1").textContent'), 3_000);
    const c = await judged(); ensure(c.shown === 0, `${c.shown} posts still show`);
    await closePanel(); await wait(1_500); shot('nobody-fits');
    return text;
  }],
  ['articles only hides the other filters', async () => {
    await openPanel(); await clear(); await press('Articles only', true);
    await until('the others to go', () => panel.run(`!${control('Filter by likes')}`), 3_000);
    const c = await judged(); return `${c.shown} of ${c.total} are articles`;
  }],
  ['hidden posts take no space or cannot be seen', async () => {
    await openPanel(); await clear(); await press('Images and videos', false); await judged();
    const bad = await feed.run(`[...document.querySelectorAll('[data-social-cockpit-hidden]')].filter(e=>e.getAttribute('data-social-cockpit-hidden')==='gone'?e.getBoundingClientRect().height>1:getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).opacity!=='0').length`);
    ensure(!bad, `${bad} hidden posts can still be seen`);
  }],
  ['ad-free leaves no labelled ads', async () => {
    await openPanel(); await clear(); await press('Hide ads', true); await judged(); await closePanel();
    for (let i = 0; i < 6; i++) { swipeUp(); await wait(400); }
    const c = await count();
    const ads = await feed.run(`[...document.querySelectorAll('[role="article"][data-href*="/status/"],article[data-testid="tweet"]')].filter(p=>p.getBoundingClientRect().height>0&&!p.closest('[data-social-cockpit-hidden]')&&[...p.querySelectorAll('span,div')].some(s=>!s.children.length&&/^(Ad|Promoted|Boosted)$/.test(s.textContent.trim()))).length`);
    ensure(!ads, `${ads} ads show`);
    return `${c.total - c.shown} ads hidden in ${c.total} posts`;
  }],
  ['the Following tab is filtered too', async () => {
    await openPanel(); await clear(); await press('Images and videos', false); await closePanel();
    const pick = (n) => feed.run(`document.querySelectorAll('[role="tablist"] [role="tab"]')[${n}].click()`);
    await feed.run('scrollTo(0,0)'); await pick(1);
    try {
      await until('the Following feed', async () => (await count()).feed === 'following');
      return exact(await judged(3), (p) => kinds(p).some((k) => k !== 'showMedia'));
    } finally { await pick(0); await until('For You', async () => (await count()).feed === 'for-you'); }
  }],
  ['other pages are left alone, and Back returns', async () => {
    await closePanel(); await feed.run('scrollTo(0,0)');
    // X's bottom bar shrinks to one button while you read, so wait for it to open again.
    const at = await until('X\'s search button', () => feed.run(`(()=>{const a=document.querySelector('a[href="/explore"],a[href^="/search"]');const b=a?.getBoundingClientRect();return b?.height?[(b.left+b.width/2)*devicePixelRatio,(b.top+b.height/2)*devicePixelRatio]:null})()`), 5_000);
    // A real touch: Back skips pages that were only opened by a script, and would leave the app.
    const bar = Number(sh('dumpsys window').match(/type=statusBars[^\n]*?frame=\[0,0\]\[\d+,(\d+)\]/)?.[1] ?? 0);
    await wait(400);
    tap(at[0], at[1] + bar);
    await until('the search page', () => feed.run('location.pathname!=="/home"'));
    await until('filtering to stop', async () => (await count()).feed === null, 5_000);
    // Posts of the feed stay hidden until X has taken them away.
    await until('hidden posts to be gone', () => feed.run('!document.querySelector("[data-social-cockpit-hidden]")'), 4_000);
    sh('input keyevent BACK');
    await until('the home feed', async () => (await feed.run('location.pathname')) === '/home' && (await count()).feed);
  }],
  ['the button leaves while you read on, and returns', async () => {
    await openPanel(); await clear(); await closePanel(); await judged();
    await feed.run('scrollTo(0,0)'); await until('the button', button);
    swipeUp(); swipeUp(); await until('the button to leave', () => !button(), 6_000);
    swipeDown(); await until('the button to return', button, 6_000);
  }],
  ['the panel closes by tapping outside and by pulling it down', async () => {
    await openPanel(); await wait(400); tap(width / 2, height * 0.1);
    await until('a tap outside to close it', async () => !(await isOpen()), 4_000); await wait(400);
    await openPanel(); await wait(400);
    const h = await until('the handle', () => { const f = find('Close filters'); return f && f.t > 0 ? f : undefined; }).catch(() => undefined);
    // Both share a description, so measure the sheet: three quarters of the screen between the system bars.
    const top = await panel.run('innerHeight') * dp;
    const y = h && h.b - h.t < 60 * dp ? h.y : height - 24 * dp - top - 12 * dp;
    swipe(width / 2, y, width / 2, y + 300 * dp, 300);
    await until('a pull to close it', async () => !(await isOpen()), 4_000);
  }],
  ['pulling the feed down refreshes it', async () => {
    await closePanel(); await feed.run('scrollTo(0,0)'); await wait(500);
    const before = await born();
    swipe(width / 2, height * 0.3, width / 2, height * 0.8, 600);
    await reloaded(before);
  }],
  ['holding the button refreshes', async () => {
    await closePanel(); await feed.run('scrollTo(0,0)');
    const b = await until('the button', button); const before = await born();
    swipe(b.x, b.y, b.x, b.y, 900); await reloaded(before);
  }],
  ['settings survive closing the app', async () => {
    await openPanel(); await clear(); await press('Quotes', false); await press('Filter by followers', true);
    await until('the field', () => panel.run(`!!${control('Minimum followers')}`), 3_000);
    await type('Minimum followers', '1k'); await judged();
    await wait(1_000);
    const before = JSON.stringify(await saved());
    sh('input keyevent HOME'); await wait(800); sh(`am force-stop ${APP}`); launch(); await attach();
    ensure(JSON.stringify(await saved()) === before, 'the settings changed');
    return exact(await judged(), (p) => p.followers >= 1_000 && kinds(p).some((k) => k !== 'showQuotes'));
  }],
  ['turning the phone and dark theme', async () => {
    const night = quiet('cmd uimode night').includes('yes') ? 'yes' : 'no';
    const auto = sh('settings get system accelerometer_rotation'); const turn = sh('settings get system user_rotation');
    const pid = sh(`pidof ${APP}`);
    try {
      sh(`cmd uimode night ${night === 'yes' ? 'no' : 'yes'}`); await wait(1_200); shot('other-theme');
      sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); await wait(1_500); shot('landscape');
      ensure(await feed.run('innerWidth>innerHeight'), 'the page did not turn');
      ensure(sh(`pidof ${APP}`) === pid, 'the app restarted');
    } finally {
      sh(`cmd uimode night ${night}; settings put system user_rotation ${turn === 'null' ? 0 : turn}; settings put system accelerometer_rotation ${auto}`); await wait(1_200);
    }
  }],
  ['offline shows a message, and the app recovers', async () => {
    const wifi = sh('settings get global wifi_on') !== '0'; const data = sh('settings get global mobile_data') !== '0';
    await closePanel(); await feed.run('scrollTo(0,0)');
    const b = await until('the button', button);
    try {
      sh('svc wifi disable; svc data disable'); await wait(1_500);
      swipe(b.x, b.y, b.x, b.y, 900); await wait(3_000); shot('offline');
      ensure(await until('the error page', () => feed.run('!window.__socialCockpit||location.protocol==="chrome-error:"'), 10_000), 'no error');
    } finally { sh(`svc wifi ${wifi ? 'enable' : 'disable'}; svc data ${data ? 'enable' : 'disable'}`); }
    await until('the network', () => /1 received/.test(quiet('ping -c 1 -W 1 x.com')), 30_000, 500);
    sh(`am force-stop ${APP}`); launch(); await attach();
  }],
];

sh('logcat -c');
launch();
const results = [];
let original, hadFile;
try {
  await attach();
  ensure((await count()).feed, 'You are not on the home feed. Sign in to X in the app first.');
  hadFile = !!quiet(`run-as ${APP} ls shared_prefs/cockpit.xml`);
  original = await panel.run('Cockpit.load()');
  writeFileSync(join(shots, 'settings-before.json'), original);
  const size = Math.ceil(checks.length / parts);
  for (const [name, test] of checks.slice((part - 1) * size, part * size)) {
    if (only && !name.toLowerCase().includes(only)) continue;
    const start = Date.now();
    let line;
    try { line = { ok: true, name, note: await test() }; }
    catch (e) {
      line = { ok: false, name, note: e.message };
      try { shot(`FAILED-${name.replace(/\W+/g, '-')}`); } catch { /* the phone may be gone */ }
      if (!quiet(`pidof ${APP}`)) { launch(); await attach().catch(() => {}); }
    }
    results.push(line);
    console.log(`${line.ok ? 'ok  ' : 'FAIL'} ${name}${line.note ? `: ${line.note}` : ''} (${((Date.now() - start) / 1000).toFixed(1)}s)`);
  }
} catch (e) {
  results.push({ ok: false, name: 'start', note: e.message });
  console.log(`FAIL start: ${e.message}`);
} finally {
  if (original !== undefined) {
    try {
      if (hadFile && original !== 'null') { await panel.run(`Cockpit.save(${JSON.stringify(original)})`); await wait(800); sh(`am force-stop ${APP}`); }
      // Nothing was saved before, so take away only the file these checks made.
      else { sh(`am force-stop ${APP}`); quiet(`run-as ${APP} rm shared_prefs/cockpit.xml`); }
      launch(); console.log('Your settings are back as they were.');
    } catch (e) { console.log(`COULD NOT PUT YOUR SETTINGS BACK: ${e.message}. They are in ${join(shots, 'settings-before.json')}`); }
  }
  feed?.close(); panel?.close();
  quiet('rm /sdcard/social-cockpit-ui.xml');
}
const crashes = quiet(`logcat -d | grep -E 'FATAL EXCEPTION|ANR in ${APP}|Process: ${APP}'`);
console.log(crashes ? `FAIL crashes in the phone's log:\n${crashes}` : 'ok   no crashes in the phone\'s log');
const bad = results.filter((r) => !r.ok).length + (crashes ? 1 : 0);
console.log(`\n${results.length} checks, ${bad} problems. Screenshots: ${shots}`);
process.exit(bad ? 1 : 0);
