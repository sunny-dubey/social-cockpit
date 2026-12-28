---
name: test-android
description: Test the Social Cockpit Android app on the virtual phone against the live X feed - filters, panel, gestures, saved settings, rotation, dark theme and offline. Use when asked to test, check or try the Android app, or after changing android/, lib/ or entrypoints/.
---

# Test the Android app

Report problems first. Do not change the app's code until the user has seen each issue and how you would fix it.

## 1. Automated tests

Run these side by side, in one step. They do not use the phone.

- `npm test`
- `npm run typecheck`
- `npm run test:e2e` (over a minute, and it builds first)

## 2. Install

`npm run android:run -- --window` starts the virtual phone if needed, then builds, installs and opens the app.

`INSTALL_FAILED_UPDATE_INCOMPATIBLE` means the installed copy was signed with another key. Uninstalling signs the user out of X and loses their settings, so ask first. To keep both, compare the keys with `apksigner verify --print-certs`. If the installed copy has this computer's debug key, sign a temporary copy of `app-debug.apk` with it and use `adb install -r`.

## 3. Sign in

The user signs in to X themselves, in the phone's window. Never ask for the password in chat, and never type it for them.

## 4. Live checks

```bash
node .claude/skills/test-android/check.mjs --part 1/2 --shots <folder>
node .claude/skills/test-android/check.mjs --part 2/2 --shots <folder>
```

One phone can only run one part at a time. `--only <word>` runs just the checks with that word in their name. The script needs the debug build, never posts, likes or follows, and puts the user's settings back.

After a change to the panel, the filter or the loader, also record how it moves:

```bash
node .claude/skills/test-android/loader.mjs <folder>
```

Read its log for a loader that shows for under half a second, jumps between SKY and PILL, or says OVER-POSTS, and for `visible=0` with no loader. Turn a recording into one picture with `ffmpeg -i none.mp4 -vf "fps=3,scale=180:-1,tile=11x4" -frames:v 1 none.png`.

## 5. Look

Open the screenshots. The script cannot see overlapping text, bad contrast or things cut off. Look at `panel`, `likes-filter`, `nobody-fits`, `other-theme`, `landscape`, `offline` and any `FAILED-*`.

## 6. Before calling something a bug

- Repeat it with a real touch (`adb shell input tap`). Android's Back skips pages that a script opened, so a scripted click makes Back look broken.
- Keep the app in front. In the background the feed stops loading.
- X shows ads as "Ad" or "Boosted". They should only show while Ad-free is off.
- X's feed differs each time. Run a failed check again before reporting it.

Then list each issue with what happens, the cause, the proposed fix and how sure you are. Say what was not tested.
