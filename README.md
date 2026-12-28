# Samecast

A website for watching several YouTube and Twitch streams at once, alone or with other people.

Live site: https://samecast.pages.dev

![Four streams side by side](docs/preview.png)

## Features

- Paste YouTube or Twitch links (lives, videos, clips) and watch up to 16 at once.
- Show all streams at the same size, or one large with the others stacked beside it.
- Pause and rewind lives. On Twitch this uses the recording of the current broadcast.
- Host a session: the host controls the streams, and guests follow. Each person has their own focus, volume and quality. The host role can be handed over, and goes to the longest-staying guest if the host disconnects.
- Line up streams of the same event by time, by sound, or by hand. Copies of one video line up by position.
- See which of your channels are live.
- Open the chat of each stream, up to four at once.
- Change the background color or use an image.

## How it works

The site is plain HTML, CSS and JavaScript, with no framework or build step. Sessions use a small server that only passes messages along.

- **Layout:** tiles are moved with CSS only. Moving an embedded player in the page would reload it.
- **Quality:** YouTube chooses quality from the player's size and the screen's sharpness. A small player gets its real size, so its buttons stay usable, and is told the screen is sharper, so it asks for as many pixels as the large one. An optional setting lowers streams that stay small for 10 seconds.
- **Controls:** the site's controls sit in a bar above each picture. Twitch pauses a player that is covered or scaled by a CSS transform, so nothing is drawn over it, and small Twitch players use CSS `zoom`.
- **Sessions:** the host's browser sends the list of streams and their positions through a WebSocket server (Cloudflare Workers and Durable Objects). Guests estimate the difference between their clock and the host's, then adjust playback speed (YouTube) or jump (Twitch recordings) to match. Twitch lives cannot be adjusted this way.
- **Security:** a content security policy limits what the page can load, and other sites cannot embed it. The session server accepts connections only from this site, limits message size and rate, and stores nothing. The extension answers only to this site.
- **Lining up by sound:** each stream is reduced to loudness in 32 pitch bands. Pairs of streams are compared at every offset up to 45 seconds, and the best match is used if it is clear enough.
- **Companion extension:** a page cannot access the sound inside embedded players. The optional extension runs inside them to provide sound matching and volume above 100%.

## Run it locally

```
npx serve -l 8000 public
```

Open http://localhost:8000. Opening the file directly does not work, because YouTube and Twitch need a web address.

## Optional setup

- **Sessions:** deploy `server/` and put its address in `public/config.js`. See [server/README.md](server/README.md).
- **Twitch rewind and live status:** register an app in the [Twitch developer console](https://dev.twitch.tv/console/apps/create) with the site's address as the redirect URL, then put the Client ID in `public/config.js`.
- **YouTube live status:** create a YouTube Data API key limited to the site's address, then paste it under Who's live. Do not commit it.
- **Companion extension:** open `chrome://extensions`, turn on Developer mode, choose Load unpacked and pick the `companion` folder.

## Folders

```
public/      the website, as published (config.js holds its settings)
server/      passes messages between people in a session
companion/   source of the browser extension
docs/        images for this page
```

After changing `companion/`, zip it again as `public/samecast-companion.zip`.

## Limitations

- Twitch channels that do not publish recordings cannot be rewound.
- Videos whose owner turned off embedding open in their own window.
- Without a session server, sessions fall back to the public PeerJS service. Some networks block it, and the host and each guest could see each other's IP address.
- On Cloudflare's free plan, sessions stop for the day once the daily limit is used up. See server/README.md.
