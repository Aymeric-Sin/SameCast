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

### Version 2.6.40

- On finished Twitch recordings, the timestamp hides when space is tight so that Replay and the remaining controls stay clickable.
- External playback controls work after five seconds of normal startup. A paused restore or paused seek still guards against unexpected playback for up to a minute. Press Play in SameCast to resume immediately and clear that guard.

### Version 2.6.39

- After pausing a Twitch recording in SameCast, media keys, browser media controls and picture-in-picture can play it again. During the first minute after it opens or is moved while paused, use SameCast’s or Twitch’s Play button.
- On a finished Twitch recording, the time no longer runs over the volume slider when the controls appear.

### Version 2.6.38

- A finished Twitch recording keeps Replay visible when the other controls appear on hover. On narrow tiles, the Replay button takes priority over the time controls.

- Twitch recordings remember a pause when Twitch sends late playback events after a host refresh or seek. During the first five seconds after a paused restore, use SameCast’s Play button to resume.
- Added regression tests for delayed Twitch events, paused seeks, guest updates and intentional playback.

### Version 2.6.36

- When a Twitch recording finishes, SameCast closes its player to prevent Twitch from starting another recording. Replay or rewind loads the original recording again.
- A paused Twitch recording stays paused after host refresh. For the first five seconds, use SameCast’s Play control to resume because Twitch may undo the pause during startup.
- Paused seeks update the shared position immediately. Once Twitch reports a changed position, returning to the old timestamp no longer reuses a stale seek.
- The server test command reports a missing or empty test folder as an error.
- Line Up closes when fewer than two streams remain.
- Twitch directory and category links now explain which links work instead of opening a channel named directory.

### Version 2.6.34

- Watch Together remembers when a YouTube video or Twitch recording reported its end before the host refreshed. Guests stay at the end while the host player waits just before it.
- Resume All skips these completed recordings if other videos remain. If everything finished, Resume All restarts them. A normal pause near the end still resumes from that position.

### Version 2.6.33

- When the host refreshes the page, guests also keep their players for live streams. Before, every guest's live player was loaded again.
- A site connected in its own window stays connected when the host refreshes.
- A finished YouTube video stays at its end when the host refreshes, instead of starting over for everyone.

### Version 2.6.32

- In Firefox, a video file whose connection drops for a few seconds continues where it was. Before, it could start again from the beginning, and a lined-up group paused itself.
- A lined-up group that is paused or resumed while one of its files reconnects stays that way when the file is back.
- The Space key also works while the large video is reconnecting.

- Refreshing as host keeps completed direct video files at the end. Resume All can still restart them once every player has finished.
- Guests keep their existing players for videos restored with a saved position, including separate copies of the same link.
- Shift+Space pauses or resumes all players after a toolbar click. Plain Space still activates the focused button.

### Version 2.6.30

- When a live HLS playlist stops updating, the player waits for new segments instead of replaying the last few seconds. The freeze check still runs when new segments arrive.

### Version 2.6.29

- A live m3u8 stream goes on when the streamer's encoder restarts. Before, it froze for good unless the page had also lost its connection. A live stream that stands still for ten seconds while its playlist goes on is now opened again.
- Pause all while a lost file is being loaded again no longer leaves it stuck, and Resume all starts it.

### Version 2.6.28

- Pause all and Resume all also apply to files reconnecting after a network error.
- If the browser keeps playing buffered frames after an error, a file resumes from the last position before reloading.
- A live HLS stream can recover when the same quality level restarts with earlier segment numbers during an outage.

### Version 2.6.27

- Direct videos and m3u8 streams go on by themselves after a lost connection. Before, a live m3u8 stopped for good after a few seconds without a connection, and a plain file after about half a minute. The page now tries again every 5 seconds, 120 times at most, and keeps the position, the speed and a pause. A file that never played still fails at once.

### Version 2.6.26

- Guests who cannot connect to the room service stay on the limited retry schedule. A connection failure alone no longer triggers a host takeover.
- If the room service never confirms a takeover, the guest resumes reconnecting after 12 seconds with the previous approval settings and retry count.

### Version 2.6.25

- A guest whose connection is out for more than three minutes joins again when it comes back. Before, the page stopped trying for good, also after a sleep when the network was not up yet. After three minutes it now looks every 30 seconds, 120 times at most.

From 2.6.20 only public/app.js changes at runtime. The rooms Worker and the companion are unchanged.

### Version 2.6.24

- The three-minute reconnect timer starts with the first retry. After a long sleep, guests can retry a stalled connection, including people waiting for approval and later arrivals in a large room.

### Version 2.6.23

- A guest whose computer slept for more than three minutes reconnects to the session again. Since 2.6.21 everyone but the first guest gave up without trying.

From 2.6.20 only public/app.js changes at runtime. The rooms Worker and the companion are unchanged.

### Version 2.6.22

- Refreshing a hosted session preserves a pause at zero and the playback position in the last two seconds of an unfinished recording.
- Reloading a player after a sync correction no longer pauses it unexpectedly.

### Version 2.6.21

- When the host refreshes the page during a session, recorded videos open where they were and a pause stays a pause. Before, everyone was taken back to the start.
- When the host's connection goes silent, the guest who joined first takes over. Before, the loss was noticed so late that a later guest could be faster.
- A Twitch recording that is already there when the page opens now has sound after the first click. Twitch ignores an unmute from the page in that case, so the player is opened once more at the same position.

From 2.6.20 only public/app.js changes at runtime. The rooms Worker and the companion are unchanged.

### Version 2.6.20

- Watch Together keeps admitted guests eligible when a shared outage closes both sockets before the guest disconnect is processed.
- If a guest's connection fails abruptly just before the host drops, the Worker waits for another message from that host before treating it as an isolated departure. Normal departures and approval requirements stay in place.

From 2.6.19 only server/rooms.js changes at runtime. From 2.6.6 deploy the updated samecast-rooms Worker first, then replace public/app.js, public/index.html and public/style.css. Refresh older tabs so hosts send original join times. The companion is unchanged.

### Version 2.6.19

- A guest who lost the network together with the host can still take over after more than a minute. In 2.6.18, the rooms Worker deleted that guest's right, so a room kept open by someone waiting for approval could stay without a host. Guests who have been away for a minute now wait behind the others instead.

Only server/rooms.js changed since 2.6.18. The site and the companion are the same as in 2.6.17.

### Version 2.6.18

- Watch Together tracks each missing guest separately. Another guest leaving no longer extends an earlier absence.
- Before selecting a new host, the Worker checks for expired absences even if the outgoing host stopped sending messages just before cleanup. Guests reconnecting during the current outage keep their place until a host can readmit them.

From 2.6.17 only server/rooms.js changes at runtime. From 2.6.6 deploy the updated samecast-rooms Worker first, then replace public/app.js, public/index.html and public/style.css. Refresh old tabs so hosts send the original joining times on reconnect. The companion is unchanged.

### Version 2.6.17

- Guests who leave while the host is away no longer delay later takeovers. The rooms Worker forgets anyone who has not come back a minute after a silence or a change of host.

Only server/rooms.js changed since 2.6.16. The site and the companion are the same.

### Version 2.6.16

- Watch Together keeps the original joining order when a guest reconnects. The host sends the join time on admission and the rooms Worker retains it with the connection.
- Former hosts who leave no longer delay later handoffs. A former host who stays in the room keeps their place after readmission.

From 2.6.15, deploy server/rooms.js to the existing samecast-rooms Worker and update public/app.js. From 2.6.6, also update public/index.html and public/style.css. The companion is unchanged. The Worker accepts older clients, so deploy it first.

### Version 2.6.15

- When the host's computer sleeps or loses its network, the guest who has been there longest takes over. Before, the session server refused every guest that had reconnected while looking for the host, so nobody could. The old host joins as a guest when it comes back.
- Approving a site once plays everything the host added from that site. In 2.6.14, each player had to be approved separately.

public/app.js and server/rooms.js changed since 2.6.14. The companion is the same as in 2.6.6.

### Version 2.6.14

- Watch Together retries a stalled reconnect when the replacement connection never receives a room acknowledgement. A slow handshake alone does not trigger host promotion.
- Guests can approve new direct media and embed sources on their own tiles. Each prompt stays available when several links arrive together.
- Restoring a removed player clears its old line-up state, so Resume All includes a restored video paused near its end.
- Local files with long international names open normally. An emoji split by the name limit no longer interrupts a batch of files.

From 2.6.6, update public/app.js, public/index.html and public/style.css. From 2.6.13, only public/app.js changes at runtime. The companion and rooms Worker are unchanged.

### Version 2.6.13

- "Resume all" restarts a finished line-up also after skipping past the end of a Twitch recording whose reported length is slightly off.

Only public/app.js changed since 2.6.12. The companion and the rooms Worker are the same as in 2.6.6.

### Version 2.6.12

- Choosing a moment in the last second of a finished clip brings it back into the line-up. Background timing corrections still leave a finished clip alone.
- A finished recording's button shows what it does to the group. Resume All ignores tiles that have no playback controls or are still loading.
- Pausing and resuming the group leaves early finishers at the end. A Twitch recording clears its previous end signal on a paused seek.

From 2.6.6, update public/app.js, public/index.html and public/style.css. From 2.6.11, only public/app.js changes at runtime. The companion and rooms Worker stay unchanged.

### Version 2.6.11

- In a line-up, a video that ended stays at its end. In 2.6.10, it was sent back to its last instant every few seconds.
- A video that ends a moment before the others in its line-up, or before the host in a session, is no longer replayed for a fraction of a second.
- A line-up of Twitch recordings goes on when the shortest one ends, also when Twitch reports its length slightly wrong. Twitch's own end signal is used now.

Only public/app.js changed since 2.6.10. The companion and the rooms Worker are the same as in 2.6.6.

### Version 2.6.10

- Scrubbing or choosing a chapter on an ended recording seeks to the selected time. The skip buttons still move the group by the requested number of seconds.
- Resume All restarts a finished line-up at its first shared moment. Pausing just before the end no longer counts as finishing a local or YouTube video.
- A live stream can continue past a recording's end. When seeking past the end of a short Twitch recording, a longer recording leads the group.
- Guests seek directly to the host's position after playback ends. A finished YouTube host reports a stopped clock, and a paused rewind keeps the guest paused.

From 2.6.6, update public/app.js, public/index.html and public/style.css. From 2.6.9, only public/app.js changes at runtime. The companion and rooms Worker are unchanged.

### Version 2.6.9

- In a session, guests come back when the host rewinds after a video has ended. Before, they stayed frozen on its last frame.
- A line-up goes on when its shortest video ends. That video waits at its end and joins again after a rewind. This replaces the 2.6.8 limit, which could move the whole group back to the end of the shortest video.
- "Resume all" works again when one of the videos has ended, and does not replay that video.
- The L key, removed in an earlier version, is no longer listed in Settings.

Only the site changed. The companion and the rooms Worker are the same as in 2.6.6.

### Version 2.6.8

- Mute All stays in effect when switching focus, returning to the grid or turning off automatic muting.
- Line Up limits seeks to the shared playback window. Rewinding works immediately after seeking past the shortest recording. If the windows do not overlap, Line Up stops and explains why.
- Settings and open dialogs keep keyboard shortcuts from switching players, pausing or seeking in the background.
- The companion status updates on connection, installation help includes Firefox and a chapter timeout offers a retry.

From 2.6.6, replace public/app.js and public/style.css. From 2.6.7, only public/app.js changes at runtime. The companion and rooms Worker stay unchanged.

### Version 2.6.7

- The large stream no longer sometimes ends up muted. A player's old mute state could be read back just after a change and undo it.
- Opening the menu no longer pauses Twitch streams it does not cover, and a Twitch stream that was covered starts again when the cover closes.
- Clicking the middle of a small Twitch stream's bar makes it large, also without a Twitch connection.
- A mixed line-up sent back further than one of its videos goes stops at the first moment they share, instead of restarting that video over and over.
- Lining up Twitch lives without a Twitch connection keeps the chosen streams and shows the Connect button.
- "Reopen your last streams" always offers the latest ones, Escape closes the settings, and messages say Settings instead of Options.

Only the site changed. The companion and the rooms Worker are the same as in 2.6.6.

### Version 2.6.6

- In Firefox, a quick drag of the divider no longer swaps the large and small videos, which also made them blink.

The rooms Worker is unchanged. All playback changes since 2.6.4 are in public/app.js. The companion version matches this release. From 2.5.8, update the site and companion files, reload the extension and refresh the Samecast tab.
