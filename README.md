# Samecast

Watch several streams and videos at once, alone or with other people.

**https://samecast.pages.dev**

![One large stream with three beside it, and two chats](docs/focus.png)

![Four streams at the same size](docs/grid.png)

*Real interface, with placeholder pictures and names.*

## Features

- Up to 16 streams, all the same size or one large
- Pause and rewind lives
- Sessions: the host controls playback, guests stay in sync and keep their own layout, volume and quality
- Line up streams of the same event by time, by sound or by hand
- Up to four chats side by side
- Shows which of your channels are live

## What it plays

| Source | Pause and move together | Needs the extension |
| --- | --- | --- |
| YouTube, Twitch | Yes | No |
| Video and sound files from your device | Yes, each person picks their own copy | No |
| Links to files (`.mp4`, `.webm`, `.mp3`, `.m3u8`) | Yes, if their server allows other sites | No |
| Kick, Bilibili, Vimeo, Dailymotion | Yes. Lives only pause and resume | Yes, otherwise they only play |
| Publicly offered embeds | Only if the player exposes compatible controls | No for viewing |
| Streaming sites, like Crunchyroll | Yes, in their own window with each person's own account | Only for synchronized controls |

For other links, the session server looks for one compatible public video source or publisher-provided embed. Samecast tries it directly without an extension. If a site blocks embedding or does not publish a compatible source, use Open original website to watch in its own window. The browser's own protections and the publisher's access rules remain in effect.

## How it works

Plain HTML, CSS and JavaScript. No framework, no build step.

- **Layout:** moving an iframe in the page reloads it, so streams are only moved with CSS.
- **Twitch:** Twitch pauses players that are covered or scaled with a transform. Controls sit above the picture, and small players use `zoom`. Rewinding switches to the recording of the current broadcast.
- **Sync:** guests estimate the offset between their clock and the host's, then change playback speed (YouTube) or jump (Twitch recordings). Chat messages carry the time they were sent, so the order does not depend on anyone's connection.
- **Sessions:** a Cloudflare Worker with Durable Objects passes messages between people. It stores nothing.
- **Streaming sites:** the extension finds the main video of a page by its size, length and sound. During an ad for the host, the others wait. Ads are not skipped.
- **Original website:** choose the player or server on the original page. Samecast does not enumerate or switch the site's servers.
- **Optional companion:** version 2.4 retains connected playback controls and only adds a newly clicked page when it detects a started, non-ad video. Existing manually added tiles can connect before playback. The permission prompt refers to frames inside the original page; stay on the original page rather than opening a frame's website separately.
- **Matching by sound:** a browser extension reduces each stream to 32 pitch bands. Streams are compared at every offset up to 45 seconds.

## Run it

```
npx serve -l 8000 public
```

Then open http://localhost:8000.

The extension only answers samecast.pages.dev. To use it with your own address, add that address to `SITES` in `companion/hub.js` and `companion/boost.js`, and to the `bridge.js` entry in `companion/manifest.json`.

## Setup

Settings are in `public/config.js`. All are optional.

| Setting | Used for | Where to get it |
| --- | --- | --- |
| `rooms` | Sessions through your own server | [server/README.md](server/README.md) |
| `twitch` | Rewinding Twitch, live status | Client ID from the [Twitch console](https://dev.twitch.tv/console/apps/create), with the site's address as redirect URL |
| `youtube` | YouTube live status | YouTube Data API key, limited to the site's address |

Samecast is made for current desktop versions of Chrome, Edge, Brave and Firefox (128 or newer).

For optional advanced synchronization or sound matching, open `chrome://extensions`, turn on Developer mode and load the `companion` folder. Start the video, then click the extension button on that original page to add it to Samecast. If a frame needs permission, click the button again on the same page. A new page may take a moment to appear while the extension checks for video.

In Edge and Brave the page is `edge://extensions` or `brave://extensions`. In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `manifest.json`. Firefox removes temporary add-ons when it closes.

## Deploying this update

Deploy the updated Worker from the **server** directory as well as the static **public** site. The Worker no longer collects alternate servers. Older Workers still work with the new single-source frontend. Keep your existing `public/config.js` settings and Worker Durable Object migration. See [server/README.md](server/README.md).

## Detection limitations

The detector does not execute the website's scripts, click its controls, inspect private network calls, retrieve authenticated sources, or bypass embedding restrictions. Third-party playback also depends on format, CORS, embedding permission and browser policies. A new source host may require a one-time trust confirmation. When embedding is blocked, playback can still be opened on the original site; universal extension-free synchronization is not possible.

## Folders

```
public/      website
server/      session server
companion/   browser extension
docs/        screenshots
```

## Limitations

- Twitch channels that do not publish recordings cannot be rewound.
- YouTube does not let websites choose the exact quality.
- Netflix only pauses and resumes, since moving its video from outside breaks it.
- If `rooms` is left empty, sessions connect browsers directly, so participants could see each other's IP address. The live site uses a session server, so this does not apply there.

Font: [Onest](https://fonts.google.com/specimen/Onest), SIL Open Font License.

### Player detection and fallback (2.3)

Discovery now rejects image, profile, chat, ad and analytics URLs; it reads media fields only from typed video/audio metadata. If no compatible public source is found, the original website opens in its own window instead of showing an arbitrary page inside a tile. Cross-origin embeds cannot reliably report that they are playing; a persistent original-site fallback appears after six seconds. Companion 2.4 retains the 2.3 frame filtering, prioritizes visible video and waits for started playback before adding a new page. It does not bypass provider access rules or remove in-player ads; use the original player’s own controls.

### Version 2.4

Removed the server switcher, alternate-source collection and automatic failover. Old grouped links open their saved selection only. Fixed source-change tile sizing. Newly clicked pages wait up to two minutes for a visible started video before being offered to Samecast; unrelated tabs and known ads do not create tiles simply because the extension was clicked. Detection remains heuristic.

### Version 2.4.1 — companion connection statuses

The toolbar badge now shows `...` while waiting for a video, `on` only when receiving recent non-ad video state, `!` when permission or injection needs attention, `ad` while a reported ad plays, and `?` when connection or detection timed out. A player disappearing resets the badge immediately when its frame can report the loss, or after six seconds of silence. Hover the extension icon for details. Switching a server on the original site may still require a second click to authorize its player; no new permissions are introduced in this update.

### Version 2.5.2 — session and companion reliability

- A solo host skips stream sampling when alignment is off and sends a connection check about every 25 seconds. Waiting guests still exchange heartbeats. A silent connection now gets a chance to reconnect.
- The companion reports playback about twice a second and paused video about once a second. Play, pause and completed seeks report immediately on the selected video. A window that stays silent for six seconds is asked for its state, and disconnected if it does not answer. Browsers slow down hidden tabs, so silence alone is not enough.
- The extension shares a single storage read on startup, skips writes for unrelated tabs and separates publishers on listed shared hosts.
- Successful lookups allow five minutes of private browser caching. Failed upstream HTTP responses are excluded. IPv6 lookup counts share a /64 prefix within each running Worker instance.

Deploy the rooms Worker first so it can answer the new connection checks. Then update the website and replace the unpacked companion files with the contents of the new download. Reload the extension and refresh existing tabs. The files under server/tests are optional for deployment. Run them with `node --test tests/*.test.js` from server using Node 22 or newer.

### Version 2.5.3 — waking an idle player

- The companion waits for a player report before forwarding queued controls. A fresh player still receives controls immediately. Pending controls expire after two seconds and clear when the tab navigates.
- Samecast keeps the window button available during a connection check and distinguishes paused playback from a missing video.
- A guest waking from a long timer delay sends one connection check. Recovery time depends on how often the browser schedules the tab.

The rooms Worker is unchanged from 2.5.1 and 2.5.2. Reload the updated companion and refresh the Samecast and player tabs.

### Version 2.6.0 — precise line-up

- Player positions are measured more exactly during a line-up, so players that are already together are left alone, and gaps from 0.05 s are closed by playing slightly faster or slower for a moment instead of jumping. Twitch can only jump, so gaps under 0.12 s are left there. Samecast learns how late each player lands after a jump and aims ahead.
- A player keeps its size while you resize, and gets its full sharpness back once you are done.
- m3u8 playlists use the same player in every browser. Live ones can jump to live in Chrome again.
- With many players on a small screen, the small ones get another column instead of shrinking.
- The Chapters button no longer moves under the pointer. The companion needs Firefox 128 and is louder above 100% there.

### Version 2.6.1

- Corrections use the speeds the player really offers, and are also exact at 2x.
- A failed small correction no longer blocks a later large one.
- Removing the live stream that a group follows frees the others.
- Fixes for choosing a local file again, selecting streams for a line-up, saving the divider and cancelling a sound match.

### Version 2.6.2

- Slow players no longer jump again and again: Samecast learns how long each one loads before it tries again.
- Paused copies follow every new position, and the others wait while the followed video loads.
- Watch parties send no extra updates at other speeds.

### Version 2.6.3

- Waiting copies stay paused during a group rewind until the main player recovers.
- Paused Twitch recordings follow seeks. Reloading a recording restores the latest pause or play choice.
- Duplicate YouTube videos use a shared playback speed. If a player ignores the request, Line Up tries normal speed and stops with a message if the players still disagree.
- Undo keeps separate local files even when their names and sizes match.

### Version 2.6.4

- Pressing back several times on a live Twitch stream opens its recording once, at the right place.
- The last chosen speed counts, also when an earlier one is still being applied.
- A local file that was chosen before is not asked for again.

### Version 2.6.5

- Changing the main video's speed cancels temporary corrections at the old speed. Buffering no longer consumes retries.
- Rewinding a paused live stream keeps it paused. Mixed groups stop retrying a paused seek after three attempts per target.
- Separate local file selections with identical metadata require confirmation when restored without their original file objects.
- Divider drags process the latest pointer position once per frame and save the final position on release.

### Version 2.6.6

- In Firefox, a quick drag of the divider no longer swaps the large and small videos, which also made them blink.

The rooms Worker is unchanged. All playback changes since 2.6.4 are in public/app.js. The companion version matches this release. From 2.5.8, update the site and companion files, reload the extension and refresh the Samecast tab.
