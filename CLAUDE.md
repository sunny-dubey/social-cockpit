# Social Cockpit

Social Cockpit is an overlay client for X, not a standalone app. The Chrome extension uses content scripts on X's own pages, and the Android app is a WebView wrapper that injects the same scripts. X supplies the login, posts and navigation.

- Fit new UI into X's own layout, themes, gestures and navigation.
- Expect X's page to change. Code that depends on its page or data belongs in `lib/x-adapter.ts`.
- A change in `lib/` or `entrypoints/` can affect both the extension and the Android app, so check both.
- Use "overlay client" only in technical text. Keep it out of the panel, the store and extension descriptions, `docs/guide.md`, and the README outside **How it works**.

See `CONTRIBUTING.md` for commands and the file map.
