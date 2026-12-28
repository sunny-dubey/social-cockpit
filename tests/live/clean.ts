/**
 * Makes a real response from X safe to share. The structure stays, and everything that could say who or what it is
 * about goes. Only what is known to be safe is kept, so a field X adds later is cleaned too.
 */
type Json = Record<string, unknown>;

/** These say what kind of thing something is, and the values are X's own words. */
const KIND = /^(__typename|__is\w+|type|entryType|itemType|cursorType)$/;
const X_WORD = /^[A-Za-z_]{1,50}$/;
const FIELD = /^[A-Za-z_]\w{0,60}$/;
const POST_LINK = /^https?:\/\/(?:\w+\.)?(?:x|twitter)\.com\/(\w+)\/status\/(\d+)/;

export function clean(raw: string): string {
  const root: unknown = JSON.parse(raw);
  const seen = new Map<string, string>();
  /** The same original always gets the same stand-in, so parts that refer to each other still do. */
  const standIn = (kind: string, original: string, make: (n: number) => string) => {
    const key = `${kind}:${original}`;
    if (!seen.has(key)) seen.set(key, make(seen.size + 1));
    return seen.get(key)!;
  };
  const id = (value: string) => standIn('id', value, (n) => String(9_000_000_000 + n));
  const handle = (value: string) => standIn('handle', value.toLowerCase(), (n) => `user${n}`);

  // A list by handle would have handles as its field names.
  const handles = new Set<string>();
  const collect = (value: unknown) => {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === 'screen_name' && typeof inner === 'string') handles.add(inner.toLowerCase());
      collect(inner);
    }
  };
  collect(root);

  let number = 1_000;
  const text = (key: string, value: string) => {
    if (KIND.test(key) && X_WORD.test(value) && !handles.has(value.toLowerCase())) return value;
    if (key === 'screen_name') return handle(value);
    if (/^\d+$/.test(value)) return id(value);
    const post = value.match(POST_LINK);
    if (post) return `https://x.com/${handle(post[1]!)}/status/${id(post[2]!)}`;
    if (/^https?:/.test(value)) return 'https://example.com/page';
    return value && 'text';
  };
  const walk = (value: unknown, key = ''): unknown => {
    if (Array.isArray(value)) return value.map((inner) => walk(inner, key));
    if (typeof value === 'object' && value !== null) {
      const out: Json = {};
      for (const [name, inner] of Object.entries(value)) {
        const safe = FIELD.test(name) && !/\d{5}/.test(name) && !handles.has(name.toLowerCase());
        out[safe ? name : standIn('field', name, (n) => `field${n}`)] = walk(inner, name);
      }
      return out;
    }
    if (typeof value === 'string') return text(key, value);
    // Exact counts can point to a person.
    if (typeof value === 'number') return value && ++number;
    // Yes or no can tell whom you follow and what you liked. The filter needs only this one.
    if (typeof value === 'boolean') return key === 'is_quote_status' && value;
    return value;
  };
  return JSON.stringify(walk(root));
}
