# Session server

Runs on Cloudflare Workers, including the free plan.

1. In Cloudflare, create a Worker from this repository. Name it `samecast-rooms` and set the root directory to `server`.
2. Put its address in `rooms` in `public/config.js`.
3. If your site has another address, change `SITES` in `wrangler.jsonc`.

The free plan allows about 28 hours of sessions a day, added up over all sessions.


## Public source discovery

The `GET /find?url=...` endpoint returns public media and player candidates in `files`, `players`, `frames`, and `embeds`, along with the page `title` and embedding indicator `shown`. The frontend selects at most one compatible player or opens the original website; alternate-server collection and switching have been removed. No media is proxied through the Worker, and no JavaScript on the scanned page is executed.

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
