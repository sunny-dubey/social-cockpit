<p align="center">
  <img src="../assets/icon-animated.svg" width="96" height="96" alt="Social Cockpit logo">
</p>

# Guide

How Social Cockpit behaves in detail. To install it, see the [README](../README.md#install).

## What each control does

| Control | What you see when it is on |
|---|---|
| **Ad-free** | No promoted posts. This starts on. |
| **Articles** | Only X articles and posts quoting one, from anyone. The other filters wait until you turn it off. |
| **Text**, **Media**, **Links**, **Quotes** | The kinds of post that are lit up. Choose any mix. |
| **Followers** | Posts from accounts with this many followers |
| **Following** | Posts from accounts that follow this many others |
| **Follower ratio** | Posts from accounts with this ratio: followers ÷ following. An account with 2,000 followers that follows 100 has 20. |
| **Likes** | Posts with this many likes |
| **Dim dark mode** | X's old Dim colors, a dark blue in place of black. This starts on, and only shows while X is in its dark mode. |

For **Followers**, **Following**, **Follower ratio** and **Likes**, drag the slider or type a number such as `5k`, or `0.5` for the ratio. Set a minimum, a maximum or both.

Filters work on your **For You** and **Following** tabs, and include people you follow. Your own posts always show, except with **Articles** on. Lists, search and profiles are left alone.

In **Following**, X also shows posts from people you don't follow when someone you follow replies to them. If your filters hide the reply, that post is hidden too, except with **Articles** on.

The birds in the panel are your latest posts: white ones are showing, faded ones are hidden.

## Update

**Chrome:** Chrome updates the extension by itself if you installed it from the [Chrome Web Store](https://chromewebstore.google.com/detail/social-cockpit/bkhjedhjmehoecmhlkmlcoiejaddacgl). Open X feeds refresh by themselves.

If you loaded it from a folder before, install it from the store, then remove the old copy in `chrome://extensions` so that you don't run both. Your filters don't carry over, so set them again.

**Android:** download the new `.apk` and open it. If you installed a version you built before 0.20.2 was released, uninstall it first, as the signing key has changed.

## Android app

- The round logo button opens the filters.
- Pull the feed down, or hold the logo button, to refresh.
- Links to other sites open in your browser.
- Log in with your X username and password. Google doesn't allow its sign-in in apps like this.

## When few posts fit

Strict filters can hide nearly everything. Social Cockpit then keeps looking while the feed is open in front of you:

- It gets X to load more, and opens the new posts X holds behind its "Show posts" button.
- A sky on the feed shows that it is looking, and suggests which filter to loosen.
- After about 300 hidden posts in a minute it takes a short break of 30 seconds, so X isn't overloaded, and says so. If you are partway down the feed, it waits for you to press **Look for more**.
- When X runs out of posts, it asks again more slowly, up to every 30 seconds.

## Good to know

- Changing a filter updates the posts on the page without a reload, so you keep your place and any unsent post.
- Likes and followers are read when a post loads, so posts don't come and go while you read. Refresh for new numbers.
- A minimum number of likes also hides new posts that haven't had time to collect any.
- If X leaves out a number for a single post, and one of your filters needs it, that post is hidden. If X stops giving that number altogether, the filter pauses until it is back, and the panel says so.
- **Ad-free** relies on how X marks ads in its data. In a check on a live feed in December 2026, it hid all 15 ads and none of the other 115 posts. If X changes the mark, ads can show again.
- X can change its site at any time. If posts can't be read, they show without being filtered and the panel shows a warning.
- After you update the extension, open X feeds refresh by themselves. An unsent post is never lost: the refresh waits for it.
- It never likes, follows or posts. X's own page makes every request, but may load more often than usual while it looks for posts.
- It isn't affiliated with or supported by X Corp., so use it at your own judgment.
- Social Cockpit never sees your password. You log in on X's own page.
- Other Chromium browsers may work but are untested.
