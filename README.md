<p align="center">
  <img src="assets/icon-animated.svg" width="128" height="128" alt="Social Cockpit logo: a dial turns up and the extra birds leave the sky">
</p>

# Social Cockpit

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/bkhjedhjmehoecmhlkmlcoiejaddacgl?label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/social-cockpit/bkhjedhjmehoecmhlkmlcoiejaddacgl)
[![Tests](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/sunny-dubey/social-cockpit/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/github/license/sunny-dubey/social-cockpit)](LICENSE)

**A Chrome extension that filters your X (Twitter) feed, inside X.** Hide ads, and choose which posts you see by follower count, likes and type. It is free and open source, and everything stays in your browser.

**[Add to Chrome](https://chromewebstore.google.com/detail/social-cockpit/bkhjedhjmehoecmhlkmlcoiejaddacgl)** · [Android app](#android-early-version) · [How to use it](#how-to-use-it) · [Privacy](#privacy) · [How it works](#how-it-works)

https://github.com/user-attachments/assets/fd080db7-1d9a-4f94-884f-95fb80b3f779

<p align="center">
  <sub>The real extension and Android app on a sample feed with made-up posts. The video starts muted.</sub>
</p>

## Why I built it

X decides what its feed shows you. I wanted to decide for myself, without leaving X or handing my account to another service. Social Cockpit adds the missing controls to the feed you already use.

## What it does

- **Hides promoted posts.**
- **Filters by numbers.** Set a minimum, a maximum or both for followers, following, the ratio between them, and likes.
- **Filters by type.** Show any mix of text, media, links and quotes, or only articles.
- **Brings back Dim.** X's old dark blue replaces black in its dark mode.

Ad hiding and Dim are on from the start. Every other filter is off until you set it.

## Install

### Chrome

You need Chrome 123 or later, on a computer.

1. Open the [Chrome Web Store page](https://chromewebstore.google.com/detail/social-cockpit/bkhjedhjmehoecmhlkmlcoiejaddacgl) and click **Add to Chrome**.
2. Refresh any X tabs you already had open.

### Android (early version)

I use it on my phone too. You need Android 8 or later. It isn't on Google Play, so you install it from here:

1. On your phone, download the `-android.apk` file from the [latest release](https://github.com/sunny-dubey/social-cockpit/releases/latest), open it and allow the install.
2. Log in with your X username and password. Google sign-in doesn't work here.
3. Tap the round logo button to open the filters.

## How to use it

1. Open X and click the Social Cockpit icon in Chrome's toolbar. If you don't see it, look under the puzzle piece.
2. The first time, press **Turn on filtering**. Nothing is read or hidden before that.
3. Drag a slider or type a number such as `5k`. The feed updates without a reload, so you keep your place.

Some filters to start with:

| To see | Set this |
|---|---|
| Smaller voices with posts people like | **Followers** at most `5k`, **Likes** at least `20` |
| Only posts that have caught on | **Likes** at least `1k` |
| Only posts with pictures or videos | Only **Media** lit up |
| Long reads | **Articles** on |

The [guide](docs/guide.md) explains every control.

## Limits

- It filters only the **For You** and **Following** tabs, not lists, search or profiles.
- A minimum number of likes also hides new posts that haven't had time to collect any.
- Very strict filters can hide nearly everything. It then [looks for more posts](docs/guide.md#when-few-posts-fit) at a limited pace, so X may load more often.
- It is unofficial and not affiliated with X Corp. X can change its site and break it at any time.

## Privacy

- **Your data stays with you.** There is no Social Cockpit server, account or analytics. Your settings are saved on your device.
- **It never acts for you.** It doesn't like, follow or post, and it never sees your password.
- **It asks for little.** The Chrome extension runs only on `x.com` and `twitter.com`, and its one extra permission is storage, for your settings.

Read the [privacy policy](PRIVACY.md), or [report a security problem privately](SECURITY.md).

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

## Open source

All the code for the extension and the Android app is here, under the [MIT License](LICENSE). You can read it, change it and build it yourself. Bug reports, ideas and pull requests are welcome.

You need [Node](https://nodejs.org) 22.12 or later. This opens Chrome with the extension, and reloads it when you save:

```bash
git clone https://github.com/sunny-dubey/social-cockpit.git
cd social-cockpit
npm install
npm run dev
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the code, tests and Android setup. If X changed its site and something broke, [open an issue](https://github.com/sunny-dubey/social-cockpit/issues/new/choose).
