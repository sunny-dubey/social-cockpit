<p align="center">
  <img src="assets/icon-animated.svg" width="128" height="128" alt="Social Cockpit logo: a dial turns up and the extra birds leave the sky">
</p>

# Social Cockpit

[![Tests](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml)
[![Latest release](https://img.shields.io/github/v/release/sunny-dubey/social-cockpit)](https://github.com/sunny-dubey/social-cockpit/releases/latest)
[![License: MIT](https://img.shields.io/github/license/sunny-dubey/social-cockpit)](LICENSE)

**Your X (Twitter) feed, your rules.** Filter posts by followers, likes and type, and hide ads. No API key, no server, no tracking.

https://github.com/user-attachments/assets/fd080db7-1d9a-4f94-884f-95fb80b3f779

<p align="center">
  <sub>The real extension and Android app on a sample feed with made-up posts. The video starts muted.</sub>
</p>

## Install

Download the file for your device from the **[latest release](https://github.com/sunny-dubey/social-cockpit/releases/latest)**.

**Chrome 123 or later, on a computer**
1. Unzip the `-chrome.zip` file and keep the folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.
4. Refresh X, then click the Social Cockpit icon.

**Android 8 or later (early version)**
1. Open the `-android.apk` file on your phone and allow the install.
2. Log in with your X username and password. Google sign-in doesn't work here.
3. Tap the round logo button to open the filters.

[Updating, and what every control does](docs/guide.md)

## What you can do

- **Skip the noise:** set a minimum or maximum for followers, following, the ratio between them, and likes.
- **Pick the kinds of post you want:** text, media, links, quotes, or only articles.
- **Hide promoted posts:** this is on from the start.
- **Bring back Dim:** X's old dark blue replaces black in its dark mode. This is on from the start.
- **Keep your place:** posts update without a reload, and an unsent post stays put.
- **Keep it private:** your settings stay on your device, and it never likes, follows or posts.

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

## Know the limits

- It is unofficial and not affiliated with X Corp. X can change its site and break it at any time.
- Ad hiding relies on how X marks ads, which can change. In a check on a live feed in December 2026, it hid all 15 ads and no other posts.
- It isn't on the Chrome Web Store or Google Play.
- Strict filters can hide nearly everything. It then [looks for more posts](docs/guide.md#when-few-posts-fit), at a limited pace.

## Contribute

Bug reports, ideas and pull requests are welcome. To get the code running:

```bash
git clone https://github.com/sunny-dubey/social-cockpit.git
cd social-cockpit
npm install
npm run dev
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the code, tests and Android setup.

## License

[MIT](LICENSE)
