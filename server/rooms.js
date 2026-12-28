// Passes messages between the host and the guests of a session, so nobody connects to anybody directly.
// Everything is kept in memory and gone once the room is empty
import { DurableObject } from 'cloudflare:workers';

const SOCKETS = 60, SAME_IP = 12, HOST_SILENT = 8000;
const LIMIT = { host: { size: 150000, burst: 400, rate: 150 }, guest: { size: 4000, burst: 60, rate: 15 } };  // size in characters, rate in messages per second

const visits = new Map();
function tooMany(ip) {
  const now = Date.now(), v = visits.get(ip);
  if (visits.size > 5000) visits.clear();
  if (!v || now - v.from > 60000) { visits.set(ip, { from: now, n: 1 }); return false; }
  return ++v.n > 300;
}

// A home connection keeps the first half of its IPv6 address while the rest changes
function network(ip) {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.split('::').map(x => x ? x.split(':') : []);
  return (b ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a).slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), code = /^\/r\/([a-z0-9]{12})$/.exec(url.pathname)?.[1];
    if (!code) return new Response('Samecast rooms', { status: url.pathname === '/' ? 200 : 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!env.SITES.split(',').map(s => s.trim()).includes(req.headers.get('Origin'))) return new Response('Not allowed from this site', { status: 403 });
    if (tooMany(req.headers.get('CF-Connecting-IP') || '')) return new Response('Too many connections', { status: 429 });
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
  }
};

export class Room extends DurableObject {
  heard = new WeakMap(); budget = new WeakMap(); removed = new Map();  // guest id: network. Newcomers from there are pointed out to the host
  crew = new Set();  // keys of everyone the host let in, longest-staying first
  owner = null; next = null; gone = 0;

  constructor(ctx, env) {
    super(ctx, env);
    // Cloudflare may unload a quiet room while people stay connected
    const here = ctx.getWebSockets().map(w => w.deserializeAttachment() || {}).filter(a => a.key).sort((a, b) => a.at - b.at);
    for (const a of here) { if (a.as === 'host') { this.owner = a.key; this.removed = new Map(a.removed); } if (a.in || a.as === 'host') this.crew.add(a.key); }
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
  // The previous host may always return, and so may the person it named. Others only after a wait, in order of arrival
  mayHost(key, since) {
    if (!this.owner || key === this.owner || key === this.next) return true;
    const rank = [...this.crew].filter(k => k !== this.owner).indexOf(key);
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
    // From the host. m: message to one guest or all (*), in: let a guest in, next: name the next host, shut: close a guest, out: send a guest back to waiting, free: forget a removal
    if (m.t === 'free') { this.removed.delete(m.to); this.saveRemoved(w); return; }
    const text = m.t === 'm' ? JSON.stringify({ t: 'm', d: m.d }) : null;
    for (const g of this.guests()) {
      const a = g.deserializeAttachment();
      if (m.to === '*' ? !a.in || !text : a.id !== m.to) continue;
      if (text) try { g.send(text); } catch {}
      else if (m.t === 'in') { g.serializeAttachment({ ...a, in: 1 }); this.crew.add(a.key); }
      else if (m.t === 'next' && a.in) this.next = a.key;
      else if (m.t === 'shut') this.end(g, 'closed');
      else if (m.t === 'out') {
        g.serializeAttachment({ ...a, in: 0 }); this.crew.delete(a.key); if (this.next === a.key) this.next = null;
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
      this.owner = key; this.next = null; this.crew.add(key);
      w.serializeAttachment({ ...me, as: 'host', key, at }); this.saveRemoved(w); return this.send(w, { t: 'ok' });
    }
    if (!old) { this.send(w, { t: 'empty' }); return this.end(w, 'empty'); }
    const id = crypto.randomUUID();
    w.serializeAttachment({ ...me, as: 'guest', id, key, at }); this.send(w, { t: 'ok' }); this.send(old, { t: '+', id, near: [...this.removed.values()].includes(me.ip) });
  }
  left(w) {
    const me = w.deserializeAttachment(); if (!me?.as) return;
    w.serializeAttachment({ ip: me.ip });
    if (me.as === 'guest') {
      if (!this.guests().some(g => g.deserializeAttachment().key === me.key)) this.crew.delete(me.key);
      return this.send(this.host(), { t: '-', id: me.id });
    }
    this.gone = Date.now();
    for (const g of this.guests()) { g.serializeAttachment({ ip: g.deserializeAttachment().ip }); this.end(g, 'host left'); }
  }
  webSocketClose(w) { this.left(w); try { w.close(); } catch {} }
  webSocketError(w) { this.left(w); }
}
