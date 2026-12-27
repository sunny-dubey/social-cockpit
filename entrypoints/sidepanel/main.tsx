import './style.css';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { nudge, spread, STEPS, toCount, toPosition, type End, type Scale } from '../../lib/scale';
import {
  COUNT_REQUEST, describeRange, loadRange, onRange, parseCount, saveRange, TYPE_NAMES, typesOf, type LiveCount, type Range,
} from '../../lib/settings';

const SAVE_DELAY_MS = 1_000;
const format = (n: number | null) => (n === null ? '' : n.toLocaleString('en-US'));

/** Saves a second after you stop typing, or right away when you leave the field or press Enter. */
function CountField(p: { label: string; value: number | null; onSave: (v: number | null) => void }) {
  // Holds what you are typing, so a refresh of the panel cannot erase it.
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The timer must use the newest onSave, or it could undo a change to another field.
  const onSave = useRef(p.onSave);
  onSave.current = p.onSave;
  const save = (text: string) => {
    clearTimeout(timer.current);
    const count = parseCount(text);
    if (count !== undefined) onSave.current(count);
  };
  return (
    <input
      type="text" inputMode="numeric" autocomplete="off" spellcheck={false}
      aria-label={p.label} aria-invalid={draft !== null && parseCount(draft) === undefined}
      placeholder="Any" value={draft ?? format(p.value)}
      onFocus={(e) => e.currentTarget.select()}
      onInput={(e) => {
        const text = e.currentTarget.value;
        setDraft(text);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => save(text), SAVE_DELAY_MS);
      }}
      onBlur={() => setDraft(null)}
      onChange={(e) => save(e.currentTarget.value)}
    />
  );
}

const KINDS = [
  { kind: 'Followers', scale: { bottom: 10, top: 1e6 }, marks: { 100: '100', 1e3: '1K', 1e4: '10K', 1e5: '100K' } },
  { kind: 'Following', scale: { bottom: 10, top: 1e5 }, marks: { 100: '100', 1e3: '1K', 1e4: '10K' } },
  { kind: 'Likes', scale: { bottom: 1, top: 1e5 }, marks: { 10: '10', 100: '100', 1e3: '1K', 1e4: '10K' } },
] as const;

const NOTES = {
  Followers: 'How many people follow them',
  Following: 'How many people they follow',
  Likes: 'How many likes a post has',
};

function Marks({ marks, scale }: { marks: Record<string, string>; scale: Scale }) {
  return (
    <div class="marks" aria-hidden="true">
      {Object.entries(marks).map(([n, text]) => (
        <span key={n} style={{ '--at': toPosition(Number(n), scale) / STEPS }}>{text}</span>
      ))}
    </div>
  );
}

/** Asks the X page in front of you how many posts it is showing. */
function useLiveCount(): LiveCount | null {
  const [count, setCount] = useState<LiveCount | null>(null);
  useEffect(() => {
    let stopped = false;
    const ask = async () => {
      let next: LiveCount | null = null;
      try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (tab?.id !== undefined) next = (await browser.tabs.sendMessage(tab.id, COUNT_REQUEST)) ?? null;
      } catch { /* not an X page */ }
      if (!stopped) setCount(next);
    };
    void ask();
    const timer = setInterval(ask, 1_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);
  return count;
}

const BIRDS = 48;
const BIRD = 'M-12-3Q-5-9 0 0 5-9 12-3 5-4 0 4-5-4-12-3Z';
const part = (n: number) => n - Math.floor(n);

/** Your feed as a flock: one bird for each recent post, faded when the post is hidden. */
function Sky({ live }: { live: LiveCount | null }) {
  const posts = live?.feed ? live.posts.slice(-BIRDS) : [];
  const first = (live?.total ?? 0) - posts.length;
  const feed = live?.feed === 'for-you' ? 'For You' : 'Following';
  return (
    <header>
      <svg viewBox="0 0 360 210" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <g class="far"><circle cx="40" cy="214" r="42" /><circle cx="104" cy="206" r="50" /><circle cx="176" cy="222" r="46" /><circle cx="252" cy="204" r="56" /><circle cx="330" cy="212" r="48" /></g>
        {posts.map(({ shown }, i) => {
          // Placed by its number in the feed, so a bird keeps its spot as new ones arrive.
          const n = first + i + 1;
          const size = 0.55 + part(n * 0.414) * 0.6;
          return (
            <g key={n} transform={`translate(${16 + part(n * 0.618) * 328} ${84 + part(n * 0.7549) * 88}) scale(${size})`}>
              <path d={BIRD} class={shown ? 'bird' : 'bird away'} style={{ animationDelay: `${-part(n * 0.37) * 3}s` }} />
            </g>
          );
        })}
        <g class="near"><circle cx="6" cy="232" r="42" /><circle cx="72" cy="238" r="44" /><circle cx="142" cy="236" r="38" /><circle cx="214" cy="240" r="46" /><circle cx="292" cy="236" r="42" /><circle cx="356" cy="234" r="44" /></g>
      </svg>
      {live?.feed && live.total ? (
        <p class="live"><strong>{format(live.shown)}</strong> <span>of {format(live.total)} posts shown on {feed}</span></p>
      ) : (
        <p class="live idle">
          {!live ? 'Open Twitter in this window to start' : !live.feed ? 'This page is not filtered' : `Waiting for posts on ${feed}`}
        </p>
      )}
    </header>
  );
}

const ICONS = {
  Articles: 'M5 3.5h14v17H5zM8.5 8h7M8.5 12h7M8.5 16h4',
  Followers: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 2.8-6 6.5-6s6.5 2 6.5 6M16 4.4a3.5 3.5 0 0 1 0 6.2M18 14.6c2.2.8 3.5 2.6 3.5 5.4',
  Following: 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-4 3-6 7-6 1.6 0 3 .3 4.2 1M18 13v7M14.5 16.5h7',
  Likes: 'M12 20.5C5.5 16 3 12.7 3 9.2A4.7 4.7 0 0 1 12 7a4.7 4.7 0 0 1 9 2.2c0 3.5-2.5 6.8-9 11.3z',
  Text: 'M4 6h16M4 11h16M4 16h10',
  Media: 'M3.5 5h17v14h-17zM3.5 16l5-5 4 4 3-3 5 4.5M15.5 9h.01',
  Links: 'M10 14a4 4 0 0 0 5.7 0l3.3-3.3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0L5 13.3A4 4 0 0 0 10.7 19l1.5-1.5',
  Quotes: 'M4 5h16v12H11l-4 3.5V17H4zM8.5 9.5h7M8.5 12.8h4',
  Ads: 'M4 10v4h3l9 4.5v-13L7 10zM19 9.5c1.3 1.4 1.3 3.6 0 5M7.5 14l1.5 5.5',
};

/** Where the posts in your feed fall on the slider below it. */
function Spread({ counts, scale, low, high }: { counts: number[]; scale: Scale; low: number; high: number }) {
  return (
    <div class="spread" aria-hidden="true">
      {spread(counts, scale, PARTS).map((height, i) => {
        const middle = ((i + 0.5) / PARTS) * STEPS;
        return <i key={i} class={middle >= low && middle <= high ? 'in' : ''} style={{ height: height && `${12 + height * 88}%` }} />;
      })}
    </div>
  );
}
const PARTS = 36;

function Switch(p: { icon: keyof typeof ICONS; label: string; note?: string; name?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label class="switch">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[p.icon]} /></svg>
      <span>{p.label}{p.note && <small>{p.note}</small>}</span>
      <input type="checkbox" role="switch" aria-label={p.name ?? p.label} checked={p.checked} onChange={(e) => p.onChange(e.currentTarget.checked)} />
    </label>
  );
}

const TYPES = [
  { key: 'showText', icon: 'Text', label: TYPE_NAMES.showText },
  { key: 'showMedia', icon: 'Media', label: TYPE_NAMES.showMedia },
  { key: 'showLinks', icon: 'Links', label: TYPE_NAMES.showLinks },
  { key: 'showQuotes', icon: 'Quotes', label: TYPE_NAMES.showQuotes },
] as const;

/** Buttons you can mix. One always stays on, or there would be nothing to show. */
function PostTypes(p: { range: Range; live: LiveCount | null; onChange: (patch: Partial<Range>) => void }) {
  const contents = (p.live?.feed ? p.live.posts : []).map((post) => post.content).filter((c) => c !== undefined);
  const on = TYPES.filter(({ key }) => p.range[key]).length;
  return (
    <section class="types" role="group" aria-label="Post types">
      {TYPES.map(({ key, icon, label }) => {
        const last = p.range[key] && on === 1;
        return (
          <button key={key} type="button" aria-label={label} aria-pressed={p.range[key]} aria-disabled={last}
            title={last ? 'At least one type stays on' : undefined} onClick={() => last || p.onChange({ [key]: !p.range[key] })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[icon]} /></svg>
            <strong>{contents.length ? format(contents.filter((c) => typesOf(c).includes(key)).length) : ''}</strong>
            <span>{label}</span>
          </button>
        );
      })}
    </section>
  );
}

/** Dragging previews the numbers. They are saved when you let go. */
function Slider(p: {
  name: string; scale: Scale; min: number | null; max: number | null;
  onPreview: (min: number | null, max: number | null) => void;
  onSave: () => void;
}) {
  const low = p.min === null ? 0 : toPosition(p.min, p.scale);
  const high = p.max === null ? STEPS : toPosition(p.max, p.scale);
  const say = (n: number | null) => (n === null ? 'no limit' : format(n));
  const shared = { type: 'range', min: 0, max: STEPS, step: 'any', onChange: p.onSave } as const;
  const move = (e: { currentTarget: HTMLInputElement }, end: End) => {
    const position = Number(e.currentTarget.value);
    // The ends cannot cross.
    const stop = end === 'low' ? Math.min(position, high) : Math.max(position, low);
    if (stop !== position) e.currentTarget.value = String(stop);
    const count = stop === position ? toCount(position, p.scale, end) : end === 'low' ? p.max : p.min;
    if (end === 'low') p.onPreview(count, p.max);
    else p.onPreview(p.min, count);
  };
  const press = (e: KeyboardEvent, end: End) => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const count = nudge(end === 'low' ? p.min : p.max, by, p.scale, end);
    // The ends cannot cross here either.
    if (end === 'low') p.onPreview(count !== null && p.max !== null ? Math.min(count, p.max) : count, p.max);
    else p.onPreview(p.min, count !== null && p.min !== null ? Math.max(count, p.min) : count);
    p.onSave();
  };
  return (
    <div class="slider" style={{ '--low': low / STEPS, '--high': high / STEPS }}>
      <input {...shared} value={low} style={{ zIndex: low > STEPS / 2 ? 2 : 1 }}
        aria-label={`${p.name}, lower end`} aria-valuetext={say(p.min)} onInput={(e) => move(e, 'low')} onKeyDown={(e) => press(e, 'low')} />
      <input {...shared} value={high} style={{ zIndex: 1 }}
        aria-label={`${p.name}, upper end`} aria-valuetext={say(p.max)} onInput={(e) => move(e, 'high')} onKeyDown={(e) => press(e, 'high')} />
    </div>
  );
}

function App() {
  const [range, setRange] = useState<Range | null>(null);
  const live = useLiveCount();
  // The newest range, including what is being dragged right now.
  const latest = useRef<Range | null>(null);
  latest.current = range;
  useEffect(() => {
    void loadRange().then(setRange);
    return onRange(setRange);
  }, []);
  if (!range) return null;
  const preview = (patch: Partial<Range>) => setRange((latest.current = { ...latest.current!, ...patch }));
  const save = () => void saveRange(latest.current!);
  const update = (patch: Partial<Range>) => {
    preview(patch);
    save();
  };
  return (
    <>
      <Sky live={live} />
      <main>
        <h1 aria-live="polite">{describeRange(range)}</h1>
        <section>
          <Switch icon="Articles" label="Articles only" note="Hide every other post" checked={range.articlesOnly} onChange={(articlesOnly) => update({ articlesOnly })} />
        </section>
        {!range.articlesOnly && <PostTypes range={range} live={live} onChange={update} />}
        {!range.articlesOnly && KINDS.map(({ kind, scale, marks }) => {
          const min = range[`min${kind}`];
          const max = range[`max${kind}`];
          const name = kind.toLowerCase() as 'followers' | 'following' | 'likes';
          const counts = (live?.feed ? live.posts : []).map((p) => p[name]).filter((n) => n !== undefined);
          return (
            <section key={kind}>
              <Switch icon={kind} label={kind} note={range[`use${kind}`] ? undefined : NOTES[kind]} name={`Filter by ${name}`} checked={range[`use${kind}`]} onChange={(on) => update({ [`use${kind}`]: on })} />
              {range[`use${kind}`] && (
                <>
                  <div class="counts">
                    <CountField label={`Minimum ${name}`} value={min} onSave={(v) => update({ [`min${kind}`]: v })} />
                    <span>to</span>
                    <CountField label={`Maximum ${name}`} value={max} onSave={(v) => update({ [`max${kind}`]: v })} />
                  </div>
                  {counts.length > 0 && (
                    <Spread counts={counts} scale={scale} low={min === null ? 0 : toPosition(min, scale)} high={max === null ? STEPS : toPosition(max, scale)} />
                  )}
                  <Slider name={kind} scale={scale} min={min} max={max} onSave={save}
                    onPreview={(lo, hi) => preview({ [`min${kind}`]: lo, [`max${kind}`]: hi })} />
                  <Marks marks={marks} scale={scale} />
                </>
              )}
            </section>
          );
        })}
        <section>
          <Switch icon="Ads" label="Hide ads" note="Remove promoted posts" checked={range.hideAds} onChange={(hideAds) => update({ hideAds })} />
        </section>
        <p>
          {range.articlesOnly
            ? 'Articles are rare in most feeds, so finding them can take a while. Turn this off to get your other filters back.'
            : KINDS.every(({ kind }) => !range[`use${kind}`])
            ? 'Pick the post types you want, or turn on a filter. Your feed updates to match.'
            : 'The bars show where posts in your feed fall. Drag, or type a number like 5k, and your feed updates to match.'}
        </p>
        {live?.feed && live.warning && <p role="status">{live.warning}</p>}
      </main>
      <footer>
        <span>Runs only in this browser</span>
        <span>{browser.runtime.getManifest().version}</span>
      </footer>
    </>
  );
}

render(<App />, document.getElementById('app')!);
