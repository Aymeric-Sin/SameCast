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
- Automatic server discovery for publisher-declared alternate sources; the switcher appears only for two or more distinct sources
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

For other links, the session server looks for public video sources and publisher-provided embeds. Samecast tries those directly without an extension. If a site blocks embedding or does not publish a compatible source, use Open original website to watch in its own window. The browser's own protections and the publisher's access rules remain in effect.

## How it works

Plain HTML, CSS and JavaScript. No framework, no build step.

- **Layout:** moving an iframe in the page reloads it, so streams are only moved with CSS.
- **Twitch:** Twitch pauses players that are covered or scaled with a transform. Controls sit above the picture, and small players use `zoom`. Rewinding switches to the recording of the current broadcast.
- **Sync:** guests estimate the offset between their clock and the host's, then change playback speed (YouTube) or jump (Twitch recordings). Chat messages carry the time they were sent, so the order does not depend on anyone's connection.
- **Sessions:** a Cloudflare Worker with Durable Objects passes messages between people. It stores nothing.
- **Streaming sites:** the extension finds the main video of a page by its size, length and sound. During an ad for the host, the others wait. Ads are not skipped.
- **Servers:** the Worker returns declared alternative sources, not just all the iframes on a page. Up to six distinct sources are shown in the selector. Switching keeps the tile and its volume; the previous playback position and pause state are restored when the new player supports seeking. On reported ordinary playback errors another declared source is tried; opaque iframes must be switched by hand. In a session, the host's chosen source is sent to guests. Shared links save the original page and selected source index so discovery runs again on reload; existing grouped multi-source links still open.
- **Optional companion:** version 2.2 retains one-click connection of pages, video titles, connection feedback and the improved popup behavior. It is not necessary for native files or viewing embeddable players.
- **Matching by sound:** a browser extension reduces each stream to 32 pitch bands. Streams are compared at every offset up to 45 seconds.

## Run it

```
npx serve -l 8000 public
```

Then open http://localhost:8000.

## Setup

Settings are in `public/config.js`. All are optional.

| Setting | Used for | Where to get it |
| --- | --- | --- |
| `rooms` | Sessions through your own server | [server/README.md](server/README.md) |
| `twitch` | Rewinding Twitch, live status | Client ID from the [Twitch console](https://dev.twitch.tv/console/apps/create), with the site's address as redirect URL |
| `youtube` | YouTube live status | YouTube Data API key, limited to the site's address |

For optional advanced synchronization or sound matching, open `chrome://extensions`, turn on Developer mode and load the `companion` folder. Click its button on a page with a video to add that page to Samecast.

## Deploying this update

Deploy the updated Worker from the **server** directory as well as the static **public** site. The Worker returns a new optional `servers` array; older Workers still work for single-source playback but cannot supply automatic alternatives. Keep your existing `public/config.js` settings and Worker Durable Object migration. See [server/README.md](server/README.md).

## Detection limitations

Automatic alternatives require explicit, public source markup (see the server README). The detector does not execute the website's scripts, click its controls, inspect private network calls, retrieve authenticated sources, or bypass embedding restrictions. A quality menu or multiple unrelated video tags is not sufficient evidence of alternate servers. Third-party playback also depends on format, CORS, embedding permission and browser policies. A new source host may require a one-time trust confirmation. When embedding is blocked, playback can still be opened on the original site; universal extension-free synchronization is not possible.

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

Discovery now rejects image, profile, chat, ad and analytics URLs; it reads media fields only from typed video/audio metadata. If no compatible public source is found, the original website opens in its own window instead of showing an arbitrary page inside a tile. Cross-origin embeds cannot reliably report that they are playing; a persistent original-site fallback appears after six seconds. Companion 2.3 filters unrelated frame candidates and prioritizes visible video. It does not bypass provider access rules or remove in-player ads; use the original player’s own controls.
