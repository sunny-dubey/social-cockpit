import { findNewPosts } from '../../lib/x-adapter';

export type Notice =
  | { kind: 'loading' }
  | { kind: 'updating'; sky: boolean }
  | { kind: 'searching'; sky: boolean } // as the sky, or as the bubble. It never changes from one to the other
  | { kind: 'empty'; checked: number; tip: string }
  | { kind: 'few'; found: number; checked: number; tip: string } // still looking
  | { kind: 'resting'; tip: string } // goes on by itself
  | { kind: 'paused'; found: number; checked: number; tip: string };

/** The empty part of the feed, below the last post that shows. */
export interface Room { left: number; top: number; width: number; height: number }

const BIRD = 'M-12-3Q-5-9 0 0 5-9 12-3 5-4 0 4-5-4-12-3Z';
const BIRDS = 20;
const SKY_HEIGHT = 200;
const BUBBLE_HEIGHT = 40;
/** A sky that comes back within this time was only away for a moment, so it does not fade in again. */
const SAME_SKY_MS = 1_000;
/** Up to this width, X's feed fills the screen. */
export const PHONE_WIDTH = 500;
/** On the page while the sky shows, so X's own loading sign does not cover its words. */
const SKY_SHOWN = 'data-social-cockpit-sky';
const part = (n: number) => n - Math.floor(n);
const birds = Array.from({ length: BIRDS }, (_, i) => {
  const n = i + 1;
  // Spread like the birds in the panel, but kept clear of the words at the top.
  return `<g transform="translate(${Math.round(part(n * 0.618) * 600)} ${Math.round(58 + part(n * 0.7549) * 78)}) scale(${(0.55 + part(n * 0.414) * 0.6).toFixed(2)})"><path class="bird" d="${BIRD}"/></g>`;
}).join('');
const clouds = (all: number[][]) => all.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
// The same sky as at the top of the panel, but wider. Its clouds have the page's own color, so it melts into the feed.
const SKY = `<svg class="scene" viewBox="0 0 600 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<g class="far">${clouds([[20, 208, 46], [92, 198, 50], [172, 212, 46], [256, 196, 56], [340, 206, 48], [424, 198, 52], [506, 210, 46], [582, 200, 52]])}</g>
<g>${birds}</g>
<g class="near">${clouds([[0, 222, 44], [70, 228, 46], [146, 224, 42], [222, 230, 48], [304, 224, 44], [382, 230, 46], [460, 224, 42], [534, 228, 46], [604, 222, 42]])}</g></svg>`;

const STYLE = `
:host { all: initial; }
.box { position: fixed; z-index: 9999; transform: translateX(-50%); display: flex; align-items: center; gap: 10px;
  box-sizing: border-box; width: max-content; max-width: min(440px, calc(100vw - 24px)); padding: 9px 16px; border-radius: 22px;
  background: #1d9bf0; color: #03131f; box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
  font: 600 14px/1.35 -apple-system, system-ui, 'Segoe UI', sans-serif; font-variant-numeric: tabular-nums;
  transition: opacity 0.18s ease-out, display 0.18s allow-discrete; }
@starting-style { .box:not(.sky) { opacity: 0; } }
.pill { flex: none; width: 24px; height: 16px; fill: #fff; }
.pill path { animation: fly 0.45s ease-in-out infinite alternate; }
@keyframes fly { from { transform: translateY(-2px) scaleY(1.15); } to { transform: translateY(2px) scaleY(0.45); } }
button { flex: none; margin-right: -8px; padding: 7px 14px; border: 0; border-radius: 16px; background: #03131f; color: #fff; font: inherit; cursor: pointer; }
button:hover { background: #0c2a40; }
button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.scene { display: none; }

.sky { z-index: 0; transform: none; transition: none; /* it must be gone the moment posts take its place */ align-items: flex-start; justify-content: space-between; max-width: none; padding: 16px 20px; border-radius: 0; overflow: hidden;
  background: linear-gradient(#075a9e, #1d9bf0 82%); color: #fff; box-shadow: none; font-size: 16px; pointer-events: none; animation: arrive 0.3s ease-out; }
.sky.back { animation: none; }
.sky .pill { display: none; }
.sky .scene { display: block; position: absolute; inset: 0; width: 100%; height: 100%; }
.sky span, .sky button { position: relative; }
.sky button { margin: -4px 0 0; background: #fff; color: #075a9e; font-size: 14px; pointer-events: auto; }
.sky button:hover { background: #e3f2fd; }
.far { fill: var(--far); }
.near { fill: var(--page); }
.bird { fill: #fff; animation: glide 0.7s ease-in-out infinite alternate; }
.still .bird { animation: none; }
.still .bird { fill: #04345c; opacity: 0.5; }
@keyframes arrive { from { opacity: 0; } }
@keyframes glide { from { transform: translate(-3px, -3px) scaleY(1.1); } to { transform: translate(3px, 3px) scaleY(0.5); } }
@media (prefers-reduced-motion: reduce) { .sky, .pill path, .bird { animation: none; } .box { transition: none; } }
[hidden] { display: none; }
.box[hidden] { opacity: 0; }
`;

const n = (value: number) => value.toLocaleString('en-US');
function say(notice: Notice): string {
  if (notice.kind === 'loading') return 'Loading…';
  if (notice.kind === 'updating') return 'Updating…';
  if (notice.kind === 'searching') return 'Looking…';
  if (notice.kind === 'resting') return `Taking a short break. ${notice.tip}`;
  if (notice.kind === 'empty') return `None of ${n(notice.checked)} posts fit. ${notice.tip}`;
  const { found, checked, tip } = notice;
  return `${!found ? 'None' : found * 5 < checked ? `Only ${n(found)}` : n(found)} of ${n(checked)} posts ${found === 1 ? 'fits' : 'fit'}. ${tip}`;
}

/** The page's background, and whether it is dark. X has its own theme, which can differ from the computer's. */
function pageColor() {
  const color = getComputedStyle(document.body).backgroundColor;
  const [r = 0, g = 0, b = 0, alpha = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return alpha ? { color, dark: r + g + b < 384 } : { color: '#fff', dark: false };
}

/**
 * The message over the feed: a sky that fills the empty part of the feed, or a small bubble when posts fill the screen.
 * It lives in a shadow root, so X's styles and our own observer never see it.
 */
export function createNotice(onMore: () => void, findRoom: () => Room | null) {
  const host = document.createElement('social-cockpit-notice');
  const root = host.attachShadow({ mode: 'open' });
  // Added from script, because in the Android app X's content rules apply to us too, and could block a style tag.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(STYLE);
  root.adoptedStyleSheets = [sheet];
  root.innerHTML = `<div class="box" role="status" hidden>${SKY}<svg class="pill" viewBox="-12 -9 24 16" aria-hidden="true"><path d="${BIRD}"/></svg><span></span><button type="button">Look for more</button></div>`;
  const box = root.querySelector<HTMLElement>('.box')!;
  const bird = root.querySelector('.pill')!;
  const text = root.querySelector('span')!;
  const button = root.querySelector('button')!;
  // So the birds do not all flap together.
  root.querySelectorAll<SVGElement>('.bird').forEach((el, i) => { el.style.animationDelay = `${-part(i * 0.37) * 1.4}s`; });
  button.addEventListener('click', onMore);

  let current: Notice | null = null;
  const isBubble = () => (current?.kind === 'searching' || current?.kind === 'updating') && !current.sky;
  const isSky = () => !box.hidden && box.classList.contains('sky');
  let skyLeft = -Infinity;
  const put = (room: Room | null) => {
    if (!current) return;
    const was = isSky();
    // The posts are here, so the sky's work is done.
    const done = current.kind === 'searching' && current.sky && !room;
    if (was && (done || !room)) skyLeft = performance.now();
    if (!was && room) box.classList.toggle('back', performance.now() - skyLeft < SAME_SKY_MS);
    if (box.hidden !== done) box.hidden = done;
    if (done) return document.documentElement.removeAttribute(SKY_SHOWN);
    box.classList.toggle('sky', !!room);
    document.documentElement.toggleAttribute(SKY_SHOWN, !!room);
    if (room) {
      const { color, dark } = pageColor();
      box.style.setProperty('--page', color);
      box.style.setProperty('--far', dark ? '#0f6fb3' : '#8ccbf7');
      box.style.left = `${room.left}px`;
      box.style.top = `${room.top}px`;
      box.style.width = `${room.width}px`;
      box.style.height = `${Math.min(room.height, SKY_HEIGHT)}px`;
      return;
    }
    // Just under the feed's tabs. On a phone the tabs leave room for a button beside them, so their middle is not the screen's.
    const bar = document.querySelector('[role="tablist"]')?.getBoundingClientRect();
    box.style.width = box.style.height = '';
    box.style.left = bar?.width && innerWidth >= PHONE_WIDTH ? `${bar.left + bar.width / 2}px` : '50%';
    const top = Math.max(bar?.bottom ?? 0, 0) + 12;
    // X's button for new posts floats in the same place.
    const more = findNewPosts(document)?.getBoundingClientRect();
    box.style.top = `${more?.height && more.bottom > top && more.top < top + BUBBLE_HEIGHT ? more.bottom + 8 : top}px`;
  };
  return {
    /** Where the sky is, while it shows. */
    sky: () => (isSky() ? box.getBoundingClientRect() : null),
    /** Measures again, for when the page scrolls or changes size. */
    place: () => { if (current) put(isBubble() ? null : findRoom()); },
    show(notice: Notice | null, room: Room | null) {
      if (!host.isConnected) document.documentElement.append(host);
      current = notice;
      if (!notice && isSky()) skyLeft = performance.now();
      if (!notice) box.hidden ||= true;
      if (!notice) return document.documentElement.removeAttribute(SKY_SHOWN);
      const next = say(notice);
      if (text.textContent !== next) text.textContent = next;
      box.dataset.kind = notice.kind;
      const paused = notice.kind === 'paused';
      button.hidden = !paused;
      box.classList.toggle('still', paused || notice.kind === 'resting'); // birds only fly while something is happening
      bird.toggleAttribute('hidden', paused || notice.kind === 'resting' || notice.kind === 'empty' || notice.kind === 'few');
      put(isBubble() ? null : room);
    },
    remove() {
      host.remove();
      document.documentElement.removeAttribute(SKY_SHOWN);
    },
  };
}
