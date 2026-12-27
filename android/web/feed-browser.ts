/** Stands in for the extension's `browser` inside the X page. The app hands settings in and asks for counts. */
type Changes = Record<string, { newValue?: unknown }>;
type OnChange = (changes: Changes, area: string) => void;
type OnMessage = (message: unknown, sender: unknown, respond: (answer: unknown) => void) => void;

const page = window as any;
// Set by the app just before this script runs. null until you change something.
let settings: unknown = page.__socialCockpitSettings ?? undefined;
delete page.__socialCockpitSettings;
const onChange = new Set<OnChange>();
const onMessage = new Set<OnMessage>();

export const browser = {
  storage: {
    local: { get: async () => ({ settings }) },
    onChanged: {
      addListener: (cb: OnChange) => void onChange.add(cb),
      removeListener: (cb: OnChange) => void onChange.delete(cb),
    },
  },
  runtime: { onMessage: { addListener: (cb: OnMessage) => void onMessage.add(cb) } },
};

/** What the app calls. */
export const bridge = {
  set(next: unknown) {
    settings = next;
    for (const cb of onChange) cb({ settings: { newValue: next } }, 'local');
  },
  ask(message: unknown) {
    let answer: unknown = null;
    for (const cb of onMessage) cb(message, null, (value) => (answer = value));
    return answer;
  },
};
