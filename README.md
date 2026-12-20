# King's Card

A Whot card game for Android. Play the computer offline, or host a table for friends on your
hotspot or Wi-Fi. The host sets the house rules.

## What is in here

| Folder | What it is |
| --- | --- |
| `www/` | The whole game: rules engine, computer players, table, cards, sound. Plain HTML, CSS and JavaScript, no build step. |
| `android/` | The Android app. A full-screen shell around `www/` plus `LanBridge.java`, which runs hotspot / Wi-Fi play. |
| `test/` | `sim.js` plays thousands of computer-only rounds to check the rules. The other scripts drive the game in a headless browser. |
| `.github/workflows/build-apk.yml` | Builds `KingsCard.apk` on every push to `main` and attaches it to a Release. |

## Getting the APK

Push to `main`. GitHub Actions builds the app; when it finishes, open **Releases** and download
`KingsCard.apk`. Every build is signed with the same key, so a new build installs over the old one.

## Updates reach phones by themselves

Each build publishes three files to the latest Release: `KingsCard.apk`, `www.zip` (the game) and
`update.json` (what the newest version is). The app reads `update.json` when it opens.

- **Game changes** (anything in `www/`): the phone downloads `www.zip` in the background and uses
  it from the next restart. Nothing to install.
- **App changes** (anything in `android/`): add 1 to the number in `android/native-api.txt` before
  pushing. Phones then download the new APK in the background and install it from inside the game.
  Android asks the player to confirm the first time; on Android 12 and newer, later updates go in
  without a prompt.

A downloaded game update that fails to start is dropped on the next launch.

The repo is public so phones can download from Releases, which means the signing key in
`android/keystore/` is public too. That is fine for sharing with friends. Before a Play Store
release, or once strangers install the game, move to a private key kept in GitHub Secrets.

## How the game is put together

- `www/js/engine.js` is the rules. It has no screen code, which is what lets the same engine run a
  solo game, a hotspot game, and later an online server.
- `www/js/host.js` owns the real game state. Each seat is sent only what that seat may see, so a
  guest's phone never holds another player's cards.
- `www/js/bots.js` is the computer players (Easy, Sharp, Ruthless).
- `www/js/table.js` draws the table and animates every event the host sends.
- `www/js/net.js` is the network layer. In the app it calls `LanBridge.java`: the host phone runs
  a small TCP server (port 47600) and announces its table with UDP broadcasts (port 47601).
  Adding internet play later means adding one more transport here; the game code does not change.

## Rules that can be set

Cards each (3 to 7), Hold on (1), Pick two (2), Pick three (5), Suspension (8), General market (14),
defending a pick (off, ends there, or passes on), which card may check up (any card, not a 20 or
a turn-back card, or plain numbers only), whether a last 2, 5 or 14 still bites, calling last card
yourself, game pace (slow, normal, fast), what happens when the market runs out, rounds to win, a turn timer, and knockout
(off, count cards at check up, or play on) with one to three players out each stage.

Tables of five or six play with two packs so the market lasts.

## Checking the rules

    node test/sim.js
