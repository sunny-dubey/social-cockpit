# Social Cockpit

**A browser-only control panel for Twitter (X).** You decide whose posts you see, by how many followers they have and how many accounts they follow.

Twitter shows you whoever its algorithm picks. Social Cockpit adds the control it leaves out: set a minimum, a maximum, or both, and posts from everyone else disappear from your For You and Following tabs. That includes people you follow.

You can also set a minimum and maximum number of likes, pick which posts you want (text only, images and videos, links, quotes, or any mix), and hide ads. Each filter has its own switch, so you can use one alone or combine them.

The birds at the top are your latest posts: white ones are showing, faded ones are hidden. The bars above each slider show where the posts in your feed fall, so you can pick a range that fits.

Want only long reads? **Articles only** hides everything in For You and Following except X articles and posts quoting one, from anyone. Articles are rare in most feeds, so expect to scroll.

Everything happens inside your browser, on the page you already have open:

- **No API key.** It uses the follower counts Twitter already sends to the page.
- **No server and no sign-up.** You only need your normal Twitter login, and the extension never sees your password.
- **No tracking.** Your settings are stored in your browser, and nothing is sent anywhere.

## Install

Works on desktop Chrome 116 or later. Other Chromium browsers may work but are untested.

1. Download the `chrome` zip from this repository's Releases page and unzip it. Keep the folder, because Chrome loads the extension from it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder.
4. The first time, refresh any open X tabs. Then click the Social Cockpit icon to open the panel.

## Good to know

- It works on desktop, not in the X phone app. Lists, search and profiles are not filtered.
- Changing a filter updates the posts already on the page all at once, without a reload, so you keep your place and any unsent post.
- After you update the extension, open X feeds refresh by themselves within a few seconds. If you are on another page or have an unsent post, that waits until you are back on the feed and the post is sent or cleared.
- When few posts fit, a message on the feed shows how many were checked. After 300 hidden posts in a minute it stops, so X doesn't keep loading pages, suggests a change, and gives you a **Look for more** button. Below the last loaded posts you may see blank space until you press it.
- It reads responses X's page already asked for, and never likes, follows, posts, or sends its own requests to X. It isn't affiliated with or supported by X Corp., so use it at your own judgment.
- Likes and followers are read once, when a post loads, so posts don't come and go while you read. Refresh for new numbers.
- If X leaves out a number that one of your filters needs, that post is hidden.
- A minimum number of likes also hides new posts that haven't had time to collect any.
- **Hide ads** relies on how X marks ads in its data. It passes tests on sample data, but hasn't been confirmed on a real ad yet.
- X can change its site at any time. If account counts can't be read, posts stay visible and the panel shows a warning.

## Develop

Needs Node 22 or later.

```bash
npm install
npm run dev        # live reload
npm run build      # output in .output/chrome-mv3
npm test           # range and data reader
npx playwright install chromium
npm run test:e2e   # real extension on a mock X page
```

| Path | What it does |
|---|---|
| `lib/x-adapter.ts` | Everything that depends on X's internals. Fix breakages here. |
| `lib/scale.ts` | Turns slider positions into counts |
| `lib/settings.ts` | The ranges, and how they are saved |
| `entrypoints/reader.content.ts` | Copies timeline responses inside the page |
| `entrypoints/filter.content/` | Hides posts outside the ranges |
| `entrypoints/sidepanel/` | The control panel |

To release, push a tag such as `v0.1.0`. GitHub Actions builds the zip and attaches it to a release.
