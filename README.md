<p align="center">
  <img src="assets/icon-animated.svg" width="128" height="128" alt="Social Cockpit logo: a dial turns up and the extra birds leave the sky">
</p>

# Social Cockpit

[![Tests](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml)
[![Latest release](https://img.shields.io/github/v/release/sunny-dubey/social-cockpit)](https://github.com/sunny-dubey/social-cockpit/releases/latest)
[![License: MIT](https://img.shields.io/github/license/sunny-dubey/social-cockpit)](LICENSE)

**Your X (Twitter) feed, your rules.** Hide ads, and choose which posts you see by follower count, likes and type. It works on X itself, in Chrome and on Android, with no API key, no server and no tracking.

[Install](#install) · [Filters to try](#filters-to-try) · [Privacy](#privacy) · [How it works](#how-it-works) · [Full guide](docs/guide.md)

https://github.com/user-attachments/assets/fd080db7-1d9a-4f94-884f-95fb80b3f779

<p align="center">
  <sub>The real extension and Android app on a sample feed with made-up posts. The video starts muted.</sub>
</p>

## What you can do

- **Hide promoted posts.** This is on from the start.
- **Filter by numbers.** Set a minimum, a maximum or both for followers, following, the ratio between them, and likes.
- **Pick the kinds of post.** Mix text, media, links and quotes, or show only articles.
- **Keep your place.** Posts update without a reload, and an unsent post stays put.
- **Bring back Dim.** X's old dark blue replaces black in its dark mode. This is on from the start.

Filters work on your **For You** and **Following** tabs. Lists, search and profiles are left alone.

## Install

Download the file for your device from the **[latest release](https://github.com/sunny-dubey/social-cockpit/releases/latest)**.

**Chrome 123 or later, on a computer**
1. Unzip the `-chrome.zip` file and keep the folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.
4. Refresh X, click the Social Cockpit icon, then press **Turn on filtering**.

**Android 8 or later (early version)**
1. Open the `-android.apk` file on your phone and allow the install.
2. Log in with your X username and password. Google sign-in doesn't work here.
3. Tap the round logo button to open the filters.

At first it only hides ads and brings back X's old Dim colors in dark mode. Every other filter is off until you set it.

To update later, see [the guide](docs/guide.md#update).

## Filters to try

| To see | Set this |
|---|---|
| Smaller accounts with posts people like | **Followers** at most `5k`, **Likes** at least `20` |
| No accounts that follow more people than follow them | **Follower ratio** at least `1` |
| Only posts that have already caught on | **Likes** at least `1k` |
| Only posts with pictures or videos | Only **Media** lit up |
| Long reads | **Articles** on |

These numbers are starting points. If too little is left, the feed can suggest which filter to loosen. [What every control does](docs/guide.md#what-each-control-does)

## Privacy

- **Nothing is sent to us or anyone else.** There is no server, account or analytics, and your settings stay on your device.
- **It never acts for you.** It doesn't like, follow or post.
- **It never sees your password.** You log in on X's own page.
- **It asks for little.** The Chrome extension runs only on `x.com` and `twitter.com`, and its one extra permission is storage, for your settings. The Android app asks only for internet access.

Found a security problem? [Report it privately](SECURITY.md).

## Know the limits

- It is unofficial and not affiliated with X Corp. X can change its site and break it at any time.
- A minimum number of likes also hides new posts that haven't had time to collect any.
- Ad hiding relies on how X marks ads, which can change. In a check on a live feed in December 2026, it hid all 15 ads and no other posts.
- It isn't on the Chrome Web Store or Google Play.
- Strict filters can hide nearly everything. It then [looks for more posts](docs/guide.md#when-few-posts-fit), at a limited pace, so X may load more often than usual.

## How it works

Social Cockpit is an overlay client: it runs on top of X's own site instead of replacing it.

```mermaid
flowchart LR
  X[X's timeline responses] --> R[Reader<br/>copies them in the page]
  R --> A[Adapter<br/>finds authors and counts]
  A --> F{Fits your filters?}
  P[Control panel] --> F
  F -->|Yes| S[Show the post]
  F -->|No| H[Hide the post]
```

- **No API.** It reads the responses X already sends to the page, so there is no key to set up.
- **No flash of hidden posts.** Each response is read before X draws it. A browser test checks this frame by frame.
- **One codebase, two platforms.** The Android app runs the same reader, filter and panel in a WebView.
- **Built for X to change.** Most of the code that depends on X's page and data is in one file, `lib/x-adapter.ts`. If X's data can't be read, the panel shows a warning.
- **Small.** It is TypeScript with one runtime dependency, Preact. The Chrome download is under 50 KB and the Android app about 100 KB.

## Contribute

Bug reports, ideas and pull requests are welcome. You need [Node](https://nodejs.org) 22.12 or later. This opens Chrome with the extension, and reloads it when you save:

```bash
git clone https://github.com/sunny-dubey/social-cockpit.git
cd social-cockpit
npm install
npm run dev
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the code, tests and Android setup. If X changed its site and something broke, [open an issue](https://github.com/sunny-dubey/social-cockpit/issues/new/choose).

## License

[MIT](LICENSE)
