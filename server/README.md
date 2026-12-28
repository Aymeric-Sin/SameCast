# Session server

Runs on Cloudflare Workers, including the free plan.

1. In Cloudflare, create a Worker from this repository. Name it `samecast-rooms` and set the root directory to `server`.
2. Put its address in `rooms` in `public/config.js`.
3. If your site has another address, change `SITES` in `wrangler.jsonc`.

The free plan allows about 28 hours of sessions a day, added up over all sessions.


## Public source discovery

The existing `GET /find?url=...` endpoint retains `title`, `files`, `players`, `frames` and `shown` and now returns `servers`: distinct publisher-declared alternatives (maximum six), each with `url`, `kind` (`embed` or `file`) and `label`.

For example, an authorized publisher can expose its alternate public embeds in HTML:

```html
<div class="server-list">
  <button data-server="HD 1" data-embed-url="/embed/demo-a">HD 1</button>
  <button data-server="HD 2" data-embed-url="/embed/demo-b">HD 2</button>
</div>
```

A published direct media link can use `data-video-url` instead. Samecast recognizes explicit source attributes in `.server-list`, `#servers`, or elements with `data-server` / `data-samecast-server`. Its embed must actually permit third-party framing; a direct media URL must be playable in the browser. This example is for publishers who provide authorized alternate sources. Ordinary pages still fall back to existing public metadata. No media is proxied through the Worker, and no JavaScript on the scanned page is executed.

Deploy from this directory (for an existing Worker, keep its name, bindings, and migrations):

```sh
npm install
npm run deploy
```

Make sure `SITES` includes the deployed frontend origin; for local testing add the exact localhost origin to that setting. Do not publish secrets in config files.

Run the source discovery and frontend logic unit tests:

```sh
npm test
```

The endpoint now returns an optional `embeds` list for credible public player metadata. It filters likely non-video and ad addresses and extracts structured media only from typed video/audio objects. This is a heuristic, not a guarantee that third-party embeds will play.
