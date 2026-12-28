# Contributing

Bug reports, fixes and ideas are welcome. For a large change, open an issue first so we can agree on the approach.

## Set up

You need [Node](https://nodejs.org) 22.12 or later. With nvm, run `nvm install` in the project folder.

```bash
git clone https://github.com/sunny-dubey/social-cockpit.git
cd social-cockpit
npm install
npm run check
```

`npm run check` runs the type check and unit tests. It needs no X account, browser or phone.

You only need Java 17 or later, Gradle 9 and the Android SDK to work on the Android app.

### Create the virtual phone

`npm run android:run` uses a connected phone, or starts a virtual one named `social-cockpit`. To create that once, with the Android SDK command-line tools on your `PATH`:

```bash
# On an Intel or AMD computer, use x86_64 instead of arm64-v8a
sdkmanager "platform-tools" "emulator" "platforms;android-36" "system-images;android-36;google_apis;arm64-v8a"
avdmanager create avd -n social-cockpit -d pixel_8 -k "system-images;android-36;google_apis;arm64-v8a"
```

If the SDK isn't found, set `ANDROID_HOME` to its folder.

## How it works

1. `entrypoints/reader.content.ts` runs inside X's page and copies the timeline responses X already requests.
2. `lib/x-adapter.ts` turns X's data and page into posts, authors and counts.
3. `entrypoints/filter.content/` compares each post with the saved settings, then shows or hides it.
4. `entrypoints/sidepanel/` is the panel that changes those settings.

The Android app loads X in a WebView and runs the same scripts through `android/web/`. A change in `lib/` or `entrypoints/` can therefore affect both.

The [README](README.md#develop) has the full file map and commands.

## When X changes its site

This is the most likely thing to break. Start in `lib/x-adapter.ts`, then update the sample data in `tests/fixtures.ts` or the mock pages in `tests/e2e/` to match, so the tests cover the new version.

## Ground rules

- **Keep it private.** No tracking, no server, and no requests of our own to X or anyone else.
- **Never act for the user.** It must not like, follow or post.
- **Show posts when unsure.** If X's data can't be read, posts stay visible and the panel shows a warning.
- **Never share personal data.** Remove cookies, tokens, handles and private posts from issues, screenshots and test data.

## Send a pull request

1. Create a branch from `main`.
2. Add or update a test for any change in behaviour.
3. Run `npm run check`. If you changed what happens on the page or in the panel, also run `npx playwright install chromium` once, then `npm run test:e2e`.
4. Open the pull request, saying what changed and how you tested it. GitHub runs the tests and builds the Android app.

By contributing, you agree that your work is released under the [MIT License](LICENSE).
