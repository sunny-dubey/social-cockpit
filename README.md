# Social Cockpit

[![Tests](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml)
[![Latest release](https://img.shields.io/github/v/release/sunny-dubey/social-cockpit)](https://github.com/sunny-dubey/social-cockpit/releases/latest)
[![License: MIT](https://img.shields.io/github/license/sunny-dubey/social-cockpit)](LICENSE)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-brightgreen)](CONTRIBUTING.md)

**Take control of your Twitter (X) feed.** Choose whose posts you see by followers, following and likes, pick the kinds of post you want, and hide ads. It works as a Chrome extension and as an Android app. It is open source under the [MIT license](LICENSE), and [contributions are welcome](CONTRIBUTING.md).

<p align="center"><img src="assets/demo.gif" width="560" alt="The feed gets shorter as the followers and likes sliders move"></p>

## What each control does

| Control | What you see when it is on |
|---|---|
| **Ad-free** | No promoted posts. This is the only control that starts on. |
| **Articles** | Only X articles and posts quoting one, from anyone. The other filters wait until you turn it off. |
| **Text**, **Media**, **Links**, **Quotes** | The kinds of post that are lit up. Choose any mix. |
| **Followers** | Posts from accounts with this many followers |
| **Following** | Posts from accounts that follow this many others |
| **Likes** | Posts with this many likes |

For the last three, drag the slider or type a number such as `5k`. Set a minimum, a maximum or both.

Filters work on your **For You** and **Following** tabs, and include people you follow. Your own posts always show, except with **Articles** on. Lists, search and profiles are left alone.

The birds in the panel are your latest posts: white ones are showing, faded ones are hidden.

## Private by design

- **No API key.** It uses the numbers X already sends to the page.
- **No server and no sign-up.** You only need your normal X login, and Social Cockpit never sees your password.
- **No tracking.** Your settings stay in your browser or on your phone.
- **Open source.** Anyone can read the code and check these claims.

## Install in Chrome

You need desktop Chrome 123 or later. Other Chromium browsers may work but are untested.

1. Download the file ending in `-chrome.zip` from the [latest release](https://github.com/sunny-dubey/social-cockpit/releases/latest) and unzip it. Keep the folder, as Chrome runs the extension from it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder.
4. Refresh any open X tabs, then click the Social Cockpit icon to open the panel.

To update, download the new zip, replace the contents of that folder, then press the reload arrow on the extension's card.

### Build it yourself

You need [Node](https://nodejs.org) 22.12 or later.

```bash
git clone https://github.com/sunny-dubey/social-cockpit.git
cd social-cockpit
npm install
npm run build
```

Then follow the steps above from step 2, choosing the `.output/chrome-mv3` folder. It is hidden, so on a Mac press <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> to see it. To update, run `git pull`, `npm install` and `npm run build`, then press the reload arrow.

## Install on Android

The app shows X with the same filters and panel. It is an early version for Android 8 or later, and is not on Google Play.

Download the `.apk` file from the [latest release](https://github.com/sunny-dubey/social-cockpit/releases/latest) on your phone and open it. Android asks you to allow installs from your browser the first time.

If you installed a version you built before 0.20.2 was released, uninstall it first, as the signing key has changed.

To build it yourself you also need Java 17 or later, Gradle 9 and the Android SDK:

```bash
npm run android:release
```

The app is then in `android/app/build/outputs/apk/release/`. Without the project's signing key it uses your computer's debug key, so it can't update a downloaded copy, or be updated by one.

- Log in with your X username and password. Google doesn't allow its sign-in in apps like this.
- The round bird button opens the filters.
- Pull the feed down, or hold the bird button, to refresh.
- Links to other sites open in your browser.

## When few posts fit

Strict filters can hide nearly everything. Social Cockpit then keeps looking while the feed is open in front of you:

- It gets X to load more, and opens the new posts X holds behind its "Show posts" button.
- A sky on the feed shows that it is looking, and suggests which filter to loosen.
- After about 300 hidden posts in a minute it rests for 30 seconds, so X isn't overloaded. If you are partway down a full feed, it waits for you to press **Look for more**.
- When X runs out of posts, it asks again more slowly, up to every 30 seconds.

## Good to know

- Changing a filter updates the posts on the page without a reload, so you keep your place and any unsent post.
- Likes and followers are read when a post loads, so posts don't come and go while you read. Refresh for new numbers.
- A minimum number of likes also hides new posts that haven't had time to collect any.
- If X leaves out a number that one of your filters needs, that post is hidden.
- **Ad-free** relies on how X marks ads in its data. X's own code used the same mark in December 2026, and it passes tests on sample data, but it hasn't been seen hiding a real ad yet.
- X can change its site at any time. If the numbers can't be read, posts stay visible and the panel shows a warning.
- After you update the extension, open X feeds refresh by themselves. An unsent post is never lost: the refresh waits for it.
- It never likes, follows or posts. X's own page makes every request, but may load more often than usual while it looks for posts.
- It isn't affiliated with or supported by X Corp., so use it at your own judgment.

## Develop

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, how the code works and how to send a change.

Social Cockpit is an overlay client for X, not a standalone app. The Chrome extension uses content scripts on X's own pages, and the Android app is a WebView wrapper that injects the same scripts. X supplies the login, posts and navigation, so build and test every change as a layer on X.

```bash
npm install
npm run dev        # live reload in Chrome
npm run check      # type check and unit tests
npx playwright install chromium
npm run test:e2e   # the real extension and the app's scripts, on a mock X page
```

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

### Android

To work on it, use a virtual phone named `social-cockpit` ([how to create it](CONTRIBUTING.md#create-the-virtual-phone)) or a real one connected with USB debugging on:

- `npm run android:run` starts the virtual phone if no phone is connected, then builds, installs and opens the app.
- `npm run android:dev` does the same again each time you save a change.
- In VS Code, both are under **Terminal > Run Task**. The recommended scrcpy extension shows the phone in the sidebar (it needs `adb` and scrcpy 3 or 4, not 5; set their folders in `scrcpy.adbPath` and `scrcpy.path`). To give the phone its own window, start it with `npm run android:phone -- --window`.
- `npm run android:apk` builds a slower version for debugging.

### Release

Set the version in `package.json`, then push a tag that matches it, such as `v0.20.2`. GitHub Actions runs the tests, builds the Chrome zip and the signed Android app, and attaches both to a release.

The Android signing key is kept outside the project, in `~/.android/social-cockpit/`, and in the repository secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`. Back that folder up: without the key, nobody can update an app they already installed.

## License

[MIT](LICENSE)
