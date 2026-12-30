// Passes messages between the host and the guests of a session, so nobody connects to anybody directly.
// Everything is kept in memory and gone once the room is empty
import { DurableObject } from 'cloudflare:workers';
import { mediaAddress, mediaFile, playerAddress, structuredMedia } from './discovery.js';

const SOCKETS = 60, SAME_IP = 12, HOST_SILENT = 8000;
const LIMIT = { host: { size: 150000, burst: 400, rate: 150 }, guest: { size: 4000, burst: 60, rate: 15 } };  // size in characters, rate in messages per second

const visits = new Map();
function tooMany(ip, max = 300) {
  const now = Date.now(), v = visits.get(ip);
  if (visits.size > 5000) visits.clear();
  if (!v || now - v.from > 60000) { visits.set(ip, { from: now, n: 1 }); return false; }
  return ++v.n > max;
}

// A home connection keeps the first half of its IPv6 address while the rest changes
function network(ip) {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.toLowerCase().split('::').map(x => x ? x.split(':') : []);
  return (b ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a).slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':');
}

// Looks at a public page for the video it offers for sharing: a file, or a player other sites may show.
// Returns only those addresses and the title, never the page itself
const allowed = u => u.protocol === 'https:' && !u.port && !u.username && /^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(u.hostname) && !/\.(local|internal|localhost|test|workers\.dev)$/i.test(u.hostname);
async function find(address) {
  if (typeof address !== 'string' || address.length > 2000) throw new Error('address');
  let u = new URL(address), res;
  const signal = AbortSignal.timeout(6500);
  for (let hop = 0; ; hop++) {
    if (!allowed(u) || hop > 5) throw new Error('address');
    res = await fetch(u, { redirect: 'manual', signal, headers: { Accept: 'text/html,video/*;q=0.9', 'User-Agent': 'Mozilla/5.0 (compatible; Samecast link preview)' } });
    if (res.status < 300 || res.status > 399 || !res.headers.get('Location')) break;
    res.body?.cancel().catch(() => {});
    u = new URL(res.headers.get('Location'), u);
  }
  const type = res.headers.get('Content-Type') || '', page = res.ok && /html/i.test(type);
  if (!page) res.body?.cancel().catch(() => {});  // a video would otherwise keep downloading
  if (!res.ok) throw new Error('Lookup failed');
  const files = new Set(), players = new Set(), tags = new Set(), frames = new Set(), embeds = new Set(), jsonBlocks = []; let title = '', name = '', json = '';
  const csp = /frame-ancestors([^;]*)/i.exec(res.headers.get('Content-Security-Policy') || '');
  const shown = res.ok && !res.headers.get('X-Frame-Options') && (!csp || /\s(\*|https:)(\s|$)/.test(csp[1]));
  const AD = /doubleclick|googlesyndication|googletagmanager|adservice|adnxs|adform|taboola|outbrain|amazon-adsystem|criteo|(^|[^a-z])(ads?|advert\w*|vast|pre-?roll|banner|sponsor\w*)([^a-z]|$)/i;
  const small = e => ['width', 'height'].some(k => { const n = parseInt(e.getAttribute(k), 10); return n < 200 && !/%/.test(e.getAttribute(k)); }) || /display:\s*none/i.test(e.getAttribute('style') || '');
  const resolve = x => {
    if (typeof x !== 'string' || !x.trim()) return null;
    try { const a = new URL(x.replace(/&amp;/g, '&'), u); a.hash = ''; return allowed(a) && !AD.test(a.href) && mediaAddress(a.href) && a.href.length < 1500 ? a.href : null; } catch { return null; }
  };
  const keep = (to, x) => { const value = resolve(x); if (value && to.size < 8) to.add(value); };
  const either = x => {
    const url = resolve(x); if (!url) return;
    if (mediaFile(url)) keep(files, url);
    else if (playerAddress(url)) { keep(players, url); keep(embeds, url); }
  };
  if (/^(video|audio)\/|mpegurl/i.test(type)) keep(files, u.href);
  else if (page) {
    let size = 0;
    const part = new TransformStream({ transform(c, t) { size += c.byteLength; if (size > 1500000) t.terminate(); else t.enqueue(c); } });
    const rewriter = new HTMLRewriter();
    await rewriter
      .on('meta', { element(e) {
        const k = (e.getAttribute('property') || e.getAttribute('name') || '').toLowerCase(), v = e.getAttribute('content') || '';
        if (k === 'og:title') title = v; else if (v && /^(og:video(:url|:secure_url)?|twitter:player(:stream)?)$/.test(k)) either(v);
      } })
      .on('title', { text(t) { if (name.length < 300) name += t.text; } })
      .on('video[src]:not([loop]), video:not([loop]) source[src], audio[src]', { element(e) { keep(tags, e.getAttribute('src')); } })
      .on('iframe[src]', { element(e) {
        const url = resolve(e.getAttribute('src'));
        const label = ['id', 'class', 'title', 'name'].map(k => e.getAttribute(k) || '').join(' ');
        if (url && !small(e) && playerAddress(url) && !/(^|[^a-z])(ads?|advert[a-z]*|avatar|profile|chat|comment[s]?|widget|captcha|analytics)([^a-z]|$)/i.test(label)) keep(frames, url);
      } })
      .on('script[type="application/ld+json"]', {
        element(e) { json = ''; e.onEndTag(() => { if (json.length && jsonBlocks.length < 16) jsonBlocks.push(json); json = ''; }); },
        text(t) { if (json.length < 200000) json += t.text; }
      })
      .transform(new Response(res.body.pipeThrough(part))).arrayBuffer().catch(() => {});
    for (const block of jsonBlocks) for (const item of structuredMedia(block, resolve)) {
      if (item.kind === 'file') keep(files, item.url);
      else { keep(players, item.url); keep(embeds, item.url); }
    }
  }
  for (const x of tags) files.add(x);  // what the page names as its video comes before what merely appears in it
  return { title: (title || name).trim().slice(0, 200), files: [...files], players: [...players], frames: [...frames], embeds: [...embeds], shown };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), code = /^\/r\/([a-z0-9]{12})$/.exec(url.pathname)?.[1];
    const site = req.headers.get('Origin'), known = env.SITES.split(',').map(s => s.trim()).includes(site), ip = network(req.headers.get('CF-Connecting-IP') || '');
    if (url.pathname === '/find') {
      if (!known) return new Response('Not allowed from this site', { status: 403 });
      const headers = { 'Access-Control-Allow-Origin': site, Vary: 'Origin', 'Cache-Control': 'no-store' };
      if (tooMany('find ' + ip, 30)) return new Response('Too many', { status: 429, headers });
      try { return Response.json(await find(url.searchParams.get('url')), { headers: { ...headers, 'Cache-Control': 'private, max-age=300' } }); } catch { return Response.json({ title: '', files: [], players: [], frames: [], embeds: [], shown: null }, { headers }); }
    }
    if (!code) return new Response('Samecast rooms', { status: url.pathname === '/' ? 200 : 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!known) return new Response('Not allowed from this site', { status: 403 });
    if (tooMany(ip)) return new Response('Too many connections', { status: 429 });
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
  }
};

export class Room extends DurableObject {
  heard = new WeakMap(); budget = new WeakMap(); removed = new Map();  // guest id: network. Newcomers from there are pointed out to the host
  crew = new Map();  // admitted key to original joining time
  owner = null; previousOwner = null; next = null; gone = 0;
  away = new Map();  // admitted guests temporarily disconnected, in order of departure

  interrupted = new Set();  // abrupt guest losses since the last host message

  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));  // answered without waking the room
    // Cloudflare may unload a quiet room while people stay connected
    const here = ctx.getWebSockets().map(w => w.deserializeAttachment() || {}).filter(a => a.key).sort((a, b) => a.at - b.at);
    for (const a of here) { if (a.as === 'host') { this.owner = a.key; this.removed = new Map(a.removed); } if (a.in || a.as === 'host') this.crew.set(a.key, a.joined ?? a.at); }
  }
  async fetch(req) {
    const ip = network(req.headers.get('CF-Connecting-IP') || ''), all = this.ctx.getWebSockets();
    if (all.length >= SOCKETS || all.filter(w => w.deserializeAttachment()?.ip === ip).length >= SAME_IP) return new Response('Full', { status: 503 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ip });
    setTimeout(() => { if (server.readyState === 1 && !server.deserializeAttachment()?.as) this.end(server, 'idle'); }, 5000);
    return new Response(null, { status: 101, webSocket: client });
  }
  // Kept with the host's connection too, which outlives an unload
  saveRemoved(w) { w?.serializeAttachment({ ...w.deserializeAttachment(), removed: [...this.removed].slice(-15) }); }
  host() { return this.ctx.getWebSockets().find(w => w.readyState === 1 && w.deserializeAttachment()?.as === 'host'); }
  guests() { return this.ctx.getWebSockets().filter(w => w.readyState === 1 && w.deserializeAttachment()?.as === 'guest'); }
  send(w, m) { try { w?.send(JSON.stringify(m)); } catch {} }
  end(w, why) { try { w.close(1000, why); } catch {} }

  allowed(w, as, size) {
    const l = LIMIT[as] || LIMIT.guest, now = Date.now(), b = this.budget.get(w) || { left: l.burst, at: now };
    b.left = Math.min(l.burst, b.left + (now - b.at) / 1000 * l.rate) - 1; b.at = now; this.budget.set(w, b);
    return size <= l.size && b.left > 0;
  }
  markAway(key) {
    if (this.crew.has(key) && !this.away.has(key)) this.away.set(key, Date.now());
    if (this.away.size > 200) this.forget(this.away.keys().next().value);
  }
  forget(key) {
    this.interrupted.delete(key);
    this.away.delete(key);
    this.crew.delete(key);
  }
  // The previous host may always return, and so may the person it named. Others only after a wait, in order of arrival
  mayHost(key, since) {
    if (!this.owner || key === this.owner || key === this.next) return true;
    // Guests who left before this outage and stayed away for a minute wait behind the others. They keep their
    // right: they may be the only ones to come back. A later departure does not restart anyone's minute
    const cutoff = Math.min(since, Date.now() - 60000), late = k => this.away.get(k) < cutoff ? 1 : 0;
    const rank = [...this.crew]
      .filter(([k]) => k !== this.owner && k !== this.previousOwner)
      .sort((a, b) => late(a[0]) - late(b[0]) || a[1] - b[1])
      .findIndex(([k]) => k === key);
    return rank >= 0 && Date.now() - since > HOST_SILENT * (rank + 1);
  }
  webSocketMessage(w, raw) {
    const me = w.deserializeAttachment() || {};
    if (typeof raw !== 'string' || !this.allowed(w, me.as, raw.length)) { w.close(1008, 'Too much'); return this.left(w); }
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    this.heard.set(w, Date.now());
    if (!me.as) return this.enter(w, m, me);
    if (me.as === 'guest') { if (m.t === 'm') this.send(this.host(), { t: 'm', f: me.id, d: m.d }); return; }
    // A message from the same host confirms that only the guest dropped.
    // Rejoining guests go through normal admission again.
    if (this.interrupted.size) for (const key of this.interrupted) this.forget(key);
    // From the host. m: message to one guest or all (*), in: let a guest in, next: name the next host, shut: close a guest, out: send a guest back to waiting, free: forget a removal
    if (m.t === 'free') { this.removed.delete(m.to); this.saveRemoved(w); return; }
    const text = m.t === 'm' ? JSON.stringify({ t: 'm', d: m.d }) : null;
    for (const g of this.guests()) {
      const a = g.deserializeAttachment();
      if (m.to === '*' ? !a.in || !text : a.id !== m.to) continue;
      if (text) try { g.send(text); } catch {}
      else if (m.t === 'in') {
        // Use the same order as the host's participant list after reconnects.
        const joined = Number.isFinite(m.joined) ? m.joined : this.crew.get(a.key) ?? a.at;
        g.serializeAttachment({ ...a, in: 1, joined });
        if (this.previousOwner === a.key) this.previousOwner = null;
        this.away.delete(a.key);
        this.crew.set(a.key, joined);
      }
      else if (m.t === 'next' && a.in) this.next = a.key;
      else if (m.t === 'shut') this.end(g, 'closed');
      else if (m.t === 'out') {
        g.serializeAttachment({ ...a, in: 0 }); this.forget(a.key); if (this.next === a.key) this.next = null;
        this.removed.set(a.id, a.ip); if (this.removed.size > 100) this.removed.delete(this.removed.keys().next().value);
        this.saveRemoved(w);
      }
    }
  }
  enter(w, m, me) {
    const key = typeof m.key === 'string' && /^[a-z0-9]{12,64}$/.test(m.key) ? m.key : null, old = this.host(), at = Date.now();
    if (m.t !== 'in' || !key) return this.end(w, 'bad');
    if (m.as === 'host') {
      const same = old?.deserializeAttachment().key === key, seen = this.heard.get(old);
      if (old && seen == null) this.heard.set(old, at);
      if (old ? !same && !(seen != null && at - seen > HOST_SILENT && this.mayHost(key, seen)) : !this.mayHost(key, this.gone)) { this.send(w, { t: 'taken' }); return this.end(w, 'taken'); }
      if (old) { this.left(old); this.end(old, 'replaced'); }
      // A host who hands over and stays rejoins as a guest. Keep their place
      // until admission, without delaying anyone if they have left for good.
      if (this.owner !== key) {
        if (this.previousOwner) this.forget(this.previousOwner);
        this.previousOwner = this.owner;
      }
      // Only a reply from the original host confirms an isolated guest loss.
      this.interrupted.clear();
      this.away.delete(key);
      this.owner = key; this.next = null; this.crew.set(key, this.crew.get(key) ?? at);
      for (const k of this.crew.keys()) if (k !== key) this.markAway(k);
      w.serializeAttachment({ ...me, as: 'host', key, at }); this.saveRemoved(w); return this.send(w, { t: 'ok' });
    }
    if (!old) { this.send(w, { t: 'empty' }); return this.end(w, 'empty'); }
    const id = crypto.randomUUID();
    w.serializeAttachment({ ...me, as: 'guest', id, key, at }); this.send(w, { t: 'ok' }); this.send(old, { t: '+', id, near: [...this.removed.values()].includes(me.ip) });
  }
  left(w, abrupt = false) {
    const me = w.deserializeAttachment(); if (!me?.as) return;
    w.serializeAttachment({ ip: me.ip });
    if (me.as === 'guest') {
      // While the host is silent, guests reconnect to look for it. They stay on the list then, or nobody could take over
      // Both sockets can already be closed when the guest callback runs.
      const host = this.host(), silent = !host || Date.now() - (this.heard.get(host) ?? 0) > HOST_SILENT / 2;
      if (!this.guests().some(g => g.deserializeAttachment().key === me.key)) {
        if (silent) this.markAway(me.key);
        else if (abrupt && me.in && this.crew.has(me.key)) {
          this.markAway(me.key);
          this.interrupted.add(me.key);
        } else this.forget(me.key);
      }
      return this.send(host, { t: '-', id: me.id });
    }
    this.gone = Date.now();
    for (const g of this.guests()) { g.serializeAttachment({ ip: g.deserializeAttachment().ip }); this.end(g, 'host left'); }
  }
  webSocketClose(w, code) { this.left(w, code === 1006); try { w.close(); } catch {} }
  webSocketError(w) { this.left(w, true); }
}
