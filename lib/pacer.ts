const MINUTE = 60_000;

/**
 * Removing nearly everything makes X load page after page to fill the gap. Past a limit per minute
 * the search pauses: posts stay hidden but keep their space, so X stops loading until you ask for more.
 */
export function createPacer() {
  const counted = new Set<string>();
  const spaced = new Set<string>();
  let times: number[] = [];
  let paused = false;
  return {
    paused: () => paused,
    /** How to hide this post. The answer stays the same for a post until `reset`. */
    place(key: string, now: number, limit: number): 'gone' | 'space' {
      if (!counted.has(key)) {
        counted.add(key);
        times = times.filter((t) => now - t < MINUTE);
        times.push(now);
        if (times.length > limit) paused = true;
        if (paused) spaced.add(key);
      }
      return spaced.has(key) ? 'space' : 'gone';
    },
    /** Closes the gaps, so X loads more. */
    reset() {
      spaced.clear();
      times = [];
      paused = false;
    },
  };
}
