import { isTimelineUrl, READER_EVENT } from '../lib/x-adapter';

/**
 * Runs inside the page and copies timeline responses X already requested.
 * It never sends a request or changes a response, but X gets each timeline only once it has been read.
 */
export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    const emit = (text: string) => document.dispatchEvent(new CustomEvent(READER_EVENT, { detail: text }));

    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: any[]) {
      try {
        if (isTimelineUrl(String(args[1])))
          // Added before X's own listeners, so the filter knows a post before X draws it.
          this.addEventListener('readystatechange', () => {
            try {
              if (this.readyState !== 4 || this.status !== 200) return;
              if (this.responseType === '' || this.responseType === 'text') emit(this.responseText);
              else if (this.responseType === 'json') emit(JSON.stringify(this.response));
            } catch { /* never break the page */ }
          });
      } catch { /* never break the page */ }
      return (open as any).apply(this, args);
    } as typeof open;

    const originalFetch = window.fetch;
    window.fetch = async function (this: unknown, ...args: Parameters<typeof fetch>) {
      const response = await originalFetch.apply(this as any, args);
      try {
        const url = args[0] instanceof Request ? args[0].url : String(args[0]);
        // Read it before handing it over, so the filter knows a post before X draws it.
        if (response.ok && isTimelineUrl(url)) emit(await response.clone().text());
      } catch { /* never break the page */ }
      return response;
    };
  },
});
