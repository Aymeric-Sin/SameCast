# Session server

Runs on Cloudflare Workers, including the free plan.

1. In Cloudflare, create a Worker from this repository. Name it `samecast-rooms` and set the root directory to `server`.
2. Put its address in `rooms` in `public/config.js`.
3. If your site has another address, change `SITES` in `wrangler.jsonc`.

The free plan allows about 28 hours of sessions a day, added up over all sessions.
