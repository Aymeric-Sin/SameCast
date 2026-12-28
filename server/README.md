# Session server

Passes messages between the host and the guests of a session, so they never connect to each other directly. It runs on Cloudflare Workers and works on the free plan.

## Deploy from GitHub

1. In the Cloudflare dashboard, create a Worker by importing this repository.
2. Name it `samecast-rooms`, set the root directory to `server`, and leave the build command empty. The deploy command is `npx wrangler deploy`.
3. Copy the address it gives you into `rooms` in `public/config.js`.

`SITES` in `wrangler.jsonc` lists the sites that may use the server.

## Free plan

A room uses time only while people are in it. The free plan's daily allowance (13,000 GB-s) is about 28 hours of sessions a day, added up over all rooms.
