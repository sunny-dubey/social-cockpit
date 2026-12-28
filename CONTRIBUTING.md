# Contributing

Bug reports, fixes and ideas are welcome. Report a security problem [privately](SECURITY.md) instead. For a large change, open an issue first so we can agree on the approach.

## Set up

You need [Node](https://nodejs.org) 22.12 or later. With nvm, run `nvm install` in the project folder.

```bash
git clone https://github.com/sunny-dubey/social-cockpit.git
cd social-cockpit
npm install
npm run check
```

`npm run check` runs the type check, linter and unit tests. It needs no X account, browser or phone.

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

| Path | What it does |
|---|---|
| `lib/x-adapter.ts` | Finds posts, tabs and numbers in X's page and data. Look here first when X changes. |
| `lib/settings.ts` | The filters, and how they are saved |
| `lib/pacer.ts` | Decides when to rest |
| `lib/scale.ts` | Turns slider positions into counts |
| `entrypoints/reader.content.ts` | Copies timeline responses inside the page |
| `entrypoints/filter.content/` | Hides posts, keeps X loading, and draws the sky |
| `entrypoints/sidepanel/` | The control panel |
| `android/web/` | Runs the reader, filter and panel inside the Android app |
| `android/app/` | The Android app itself |

## Run it

### Chrome

`npm run dev` opens Chrome with the extension and reloads it when you save.

To use your own build in your normal Chrome, run `npm run build`, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `.output/chrome-mv3` folder. It is hidden, so on a Mac press <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> to see it.

### Android

To work on it, use a virtual phone named `social-cockpit` ([how to create it](#create-the-virtual-phone)) or a real one connected with USB debugging on:

- `npm run android:run` starts the virtual phone if no phone is connected, then builds, installs and opens the app.
- `npm run android:dev` does the same again each time you save a change.
- In VS Code, both are under **Terminal > Run Task**. The recommended scrcpy extension shows the phone in the sidebar (it needs `adb` and scrcpy 3 or 4, not 5; set their folders in `scrcpy.adbPath` and `scrcpy.path`). To give the phone its own window, start it with `npm run android:phone -- --window`.
- `npm run android:apk` builds a slower version for debugging.
- `npm run android:release` builds the fast version, in `android/app/build/outputs/apk/release/`. Without the project's signing key it uses your computer's debug key, so it can't update a downloaded copy, or be updated by one.

## When X changes its site

This is the most likely thing to break. Start in `lib/x-adapter.ts`, then update the sample data in `tests/fixtures.ts` or the mock pages in `tests/e2e/` to match, so the tests cover the new version.

To check the extension on the real X, which needs an X account:

1. Run `npx playwright install chromium` once, then `npm run check:x -- --sign-in`. Sign in, then quit that browser. Your login is kept in `~/.social-cockpit/chrome`, outside the project; delete that folder to remove it.
2. Run `npm run check:x`. It scrolls your feed and tries the filters, but never likes, follows or posts.
3. Add `-- --save` to also save a sample of X's data in `tests/real/`, which the unit tests then read. Names, text, links, ids and counts are replaced first. Still look through the file before you commit it.

Do this before a release, or when something seems off. If you saved a response from Chrome's developer tools yourself, clean it with `npm run check:x -- --clean <file>`, and keep the original out of the project.

## Ground rules

- **Keep it private.** No tracking, no server, and no requests of our own to X or anyone else.
- **Never act for the user.** It must not like, follow or post.
- **Show posts when unsure.** If X's data can't be read, posts stay visible and the panel shows a warning.
- **Never share personal data.** Remove cookies, tokens, handles and private posts from issues, screenshots and test data.

## Send a pull request

1. Create a branch from `main`.
2. Add or update a test for any change in behaviour.
3. Run `npm run check`. If you changed what happens on the page or in the panel, also run `npx playwright install chromium` once, then `npm run test:e2e`.
4. Open the pull request, saying what changed and how you tested it. GitHub runs the tests and builds the Android app. If a browser test fails there, download `playwright-traces` from the run's page and open a trace with `npx playwright show-trace <trace.zip>`.

## Release (maintainers)

Set the version in `package.json`, then push a tag that matches it, such as `v0.20.2`. GitHub Actions runs the tests, builds the Chrome zip and the signed Android app, and attaches both to a release.

The Android signing key is kept outside the project, in `~/.android/social-cockpit/`, and in the repository secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`. Back that folder up: without the key, nobody can update an app they already installed.

## License

By contributing, you agree that your work is released under the [MIT License](LICENSE).
