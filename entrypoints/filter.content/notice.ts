export type Notice =
  | { kind: 'updating' }
  | { kind: 'searching'; found: number; checked: number }
  | { kind: 'paused'; found: number; checked: number; tip: string | null };

const BIRD = 'M-12-3Q-5-9 0 0 5-9 12-3 5-4 0 4-5-4-12-3Z';
const STYLE = `
:host { all: initial; }
div { position: fixed; z-index: 9999; transform: translateX(-50%); display: flex; align-items: center; gap: 10px;
  box-sizing: border-box; width: max-content; max-width: min(440px, calc(100vw - 24px)); padding: 9px 16px; border-radius: 22px;
  background: #1d9bf0; color: #03131f; box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
  font: 600 14px/1.35 -apple-system, system-ui, 'Segoe UI', sans-serif; font-variant-numeric: tabular-nums; }
div[hidden] { display: none; }
svg { flex: none; width: 24px; height: 16px; fill: #fff; }
path { animation: fly 0.45s ease-in-out infinite alternate; }
@keyframes fly { from { transform: translateY(-2px) scaleY(1.15); } to { transform: translateY(2px) scaleY(0.45); } }
@media (prefers-reduced-motion: reduce) { path { animation: none; } }
button { flex: none; margin-right: -8px; padding: 7px 14px; border: 0; border-radius: 16px; background: #03131f; color: #fff; font: inherit; cursor: pointer; }
button:hover { background: #0c2a40; }
button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
[hidden] { display: none; }
`;

const n = (value: number) => value.toLocaleString('en-US');
function say(notice: Notice): string {
  if (notice.kind === 'updating') return 'Updating your feed…';
  if (notice.kind === 'searching') return `Looking for posts that fit… ${n(notice.found)} found, ${n(notice.checked)} checked`;
  const { found, checked, tip } = notice;
  return `${!found ? 'None' : found * 5 < checked ? `Only ${n(found)}` : n(found)} of ${n(checked)} posts ${found === 1 ? 'fits' : 'fit'}.${tip ? ` ${tip}` : ''}`;
}

/** The message over the feed. It lives in a shadow root, so X's styles and our own observer never see it. */
export function createNotice(onMore: () => void) {
  const host = document.createElement('social-cockpit-notice');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${STYLE}</style><div role="status" hidden><svg viewBox="-12 -9 24 16" aria-hidden="true"><path d="${BIRD}"/></svg><span></span><button type="button">Look for more</button></div>`;
  const box = root.querySelector('div')!;
  const bird = root.querySelector('svg')!;
  const text = root.querySelector('span')!;
  const button = root.querySelector('button')!;
  button.addEventListener('click', onMore);

  /** Sits just under the feed's tabs. */
  const place = () => {
    if (box.hidden) return;
    const bar = document.querySelector('[role="tablist"]')?.getBoundingClientRect();
    box.style.left = bar?.width ? `${bar.left + bar.width / 2}px` : '50%';
    box.style.top = `${Math.max(bar?.bottom ?? 0, 0) + 12}px`;
  };
  return {
    place,
    show(notice: Notice | null) {
      if (!host.isConnected) document.documentElement.append(host);
      if (box.hidden !== !notice) box.hidden = !notice;
      if (!notice) return;
      const next = say(notice);
      if (text.textContent !== next) text.textContent = next;
      const paused = notice.kind === 'paused';
      button.hidden = !paused;
      bird.toggleAttribute('hidden', paused); // it only flies while something is happening
      place();
    },
    remove: () => host.remove(),
  };
}
