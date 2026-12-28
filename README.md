# Samecast

A website for watching several YouTube and Twitch streams at once, alone or with other people.

Live site: add your link here

![Four streams side by side](docs/preview.png)

## Features

- Paste YouTube or Twitch links (lives, videos, clips) and watch up to 16 at once.
- Show all streams at the same size, or one large with the others stacked beside it.
- Pause and rewind lives. On Twitch this uses the recording of the current broadcast.
- Host a session: the host controls the streams, and guests follow. Each person has their own focus, volume and quality. The host role can be handed over, and goes to the longest-staying guest if the host disconnects.
- Line up streams of the same event by time, by sound, or by hand.
- See which of your channels are live.
- Open the chat of each stream.
- Change the background color or use an image.

## How it works

The site is a single HTML file, with no framework, build step or server.

- **Layout:** tiles are moved with CSS only. Moving an embedded player in the page would reload it.
- **Quality:** players keep the size of the large stream and are scaled down, because YouTube chooses quality from the player's size. An optional setting lowers streams that stay small for 10 seconds.
- **Sessions:** browsers connect with WebRTC through PeerJS. Guests estimate the difference between their clock and the host's, then adjust playback speed (YouTube) or jump (Twitch recordings) to match the host's position. Twitch lives cannot be adjusted this way.
- **Lining up by sound:** each stream is reduced to loudness in 32 pitch bands. Pairs of streams are compared at every offset up to 45 seconds, and the best match is used if it is clear enough.
- **Companion extension:** a page cannot access the sound inside embedded players. The optional extension runs inside them to provide sound matching and volume above 100%.

## Run it locally

```
npx serve public
```

Open the `http://localhost` address it prints. Opening the file directly does not work, because YouTube and Twitch need a web address.

## Optional setup

- **Twitch rewind and live status:** register an app in the [Twitch developer console](https://dev.twitch.tv/console/apps/create) with the site's address as the redirect URL, then paste the Client ID in Settings.
- **YouTube live status:** create a YouTube Data API key limited to the site's address, then paste it under Who's live. Do not commit it.
- **Companion extension:** open `chrome://extensions`, turn on Developer mode, choose Load unpacked and pick the `companion` folder.

## Folders

```
public/      the website, as published
companion/   source of the browser extension
docs/        images for this page
```

After changing `companion/`, zip it again as `public/samecast-companion.zip`.

## Limitations

- Twitch channels that do not publish recordings cannot be rewound.
- Videos whose owner turned off embedding open in their own window.
- Sessions use the public PeerJS service, which some networks block. Guests connect directly to the host, so the host and each guest could see each other's IP address.
