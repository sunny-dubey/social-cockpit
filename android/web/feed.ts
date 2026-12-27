/** Runs in X's page before X's own code: the extension's reader and filter, unchanged. */
import filter from '../../entrypoints/filter.content/index';
import reader from '../../entrypoints/reader.content';
import { COUNT_REQUEST } from '../../lib/settings';
import { findPosts, hasDraft } from '../../lib/x-adapter';
import { bridge } from './feed-browser';

/** What there is to see: 'ready' for posts, our own message or a page such as sign-in, 'page' for the home page without posts. */
function look(): 'ready' | 'page' | '' {
  if (!document.querySelector('main, [role="main"], [role="tablist"], input, button, [role="button"]')) return '';
  if (location.pathname !== '/home') return 'ready';
  const post = findPosts(document).some(({ post }) => post.getBoundingClientRect().height > 0 && !post.closest('[data-social-cockpit-hidden]'));
  const message = document.querySelector('social-cockpit-notice')?.shadowRoot?.querySelector('[role="status"]:not([hidden], [data-kind="loading"])');
  return post || message ? 'ready' : 'page';
}

/** Whether pulling down may reload: only on the home feed, with no window open over it and no unsent post. */
const canRefresh = () => location.pathname === '/home' && !document.querySelector('[role="dialog"]') && !hasDraft(document);

// Only the page itself, not the frames inside it.
if (window.top === window) {
  // The extension's lifetime helper. Here the script always lives as long as the page.
  const ctx = {
    isInvalid: false,
    setTimeout: (run: () => void, ms: number) => window.setTimeout(run, ms),
    setInterval: (run: () => void, ms: number) => window.setInterval(run, ms),
    addEventListener: (target: EventTarget, type: string, run: EventListener, options?: AddEventListenerOptions) =>
      target.addEventListener(type, run, options),
    onInvalidated: () => {},
  } as any;
  (window as any).__socialCockpit = { set: bridge.set, count: () => bridge.ask(COUNT_REQUEST), look, canRefresh };
  void reader.main(ctx);
  void filter.main(ctx);
}
