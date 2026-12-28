// Samecast rooms: passes messages between the host of a session and the guests, so nobody connects to anybody else directly.
// It keeps nothing. A room exists only while someone is in it.
import { DurableObject } from 'cloudflare:workers';

const GUESTS = 30, HOST_SILENT = 8000;
const LIMIT = { host: { size: 150000, burst: 400, rate: 150 }, guest: { size: 4000, burst: 60, rate: 15 } };   // characters, messages at once, messages per second

export default {
  async fetch(req, env) {
    const url = new URL(req.url), code = /^\/r\/([a-z0-9]{12})$/.exec(url.pathname)?.[1];
    if (!code) return new Response('Samecast rooms', { status: url.pathname === '/' ? 200 : 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!env.SITES.split(',').map(s => s.trim()).includes(req.headers.get('Origin'))) return new Response('Not allowed from this site', { status: 403 });
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
  }
};

export class Room extends DurableObject {
  heard = new WeakMap(); budget = new WeakMap();

  async fetch() {
    if (this.ctx.getWebSockets().length >= GUESTS + 10) return new Response('Full', { status: 503 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({});
    return new Response(null, { status: 101, webSocket: client });
  }
  host() { return this.ctx.getWebSockets().find(w => w.readyState === 1 && w.deserializeAttachment()?.as === 'host'); }
  guests() { return this.ctx.getWebSockets().filter(w => w.readyState === 1 && w.deserializeAttachment()?.as === 'guest'); }
  send(w, m) { try { w?.send(JSON.stringify(m)); } catch {} }
  end(w, why) { try { w.close(1000, why); } catch {} }

  allowed(w, as, size) {
    const l = LIMIT[as] || LIMIT.guest, now = Date.now(), b = this.budget.get(w) || { left: l.burst, at: now };
    b.left = Math.min(l.burst, b.left + (now - b.at) / 1000 * l.rate) - 1; b.at = now; this.budget.set(w, b);
    return size <= l.size && b.left > 0;
  }
  webSocketMessage(w, raw) {
    const me = w.deserializeAttachment() || {};
    if (typeof raw !== 'string' || !this.allowed(w, me.as, raw.length)) { w.close(1008, 'Too much'); return this.left(w); }
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    this.heard.set(w, Date.now());
    if (!me.as) return this.enter(w, m);
    if (me.as === 'guest') { if (m.t === 'm') this.send(this.host(), { t: 'm', f: me.id, d: m.d }); return; }
    // From the host: m = message to one guest or to everyone (*), in = this guest is part of the session now, shut = send this guest away
    const text = m.t === 'm' ? JSON.stringify({ t: 'm', d: m.d }) : null;
    for (const g of this.guests()) {
      const a = g.deserializeAttachment();
      if (m.to === '*' ? !a.in : a.id !== m.to) continue;
      if (text) try { g.send(text); } catch {}
      else if (m.t === 'in') g.serializeAttachment({ ...a, in: 1 });
      else if (m.t === 'shut') this.end(g, 'closed');
    }
  }
  enter(w, m) {
    const key = typeof m.key === 'string' && /^[a-z0-9]{12,64}$/.test(m.key) ? m.key : null, old = this.host();
    if (m.t !== 'in' || !key) return this.end(w, 'bad');
    if (m.as === 'host') {
      if (old) {
        const seen = this.heard.get(old);
        if (seen == null) this.heard.set(old, Date.now());
        // The same person coming back, or a host whose connection died without a word, makes room. Anyone else is refused
        if (old.deserializeAttachment().key !== key && !(seen != null && Date.now() - seen > HOST_SILENT)) { this.send(w, { t: 'taken' }); return this.end(w, 'taken'); }
        this.left(old); this.end(old, 'replaced');
      }
      w.serializeAttachment({ as: 'host', key }); return this.send(w, { t: 'ok' });
    }
    if (!old) { this.send(w, { t: 'empty' }); return this.end(w, 'empty'); }
    if (this.guests().length >= GUESTS + 2) { this.send(w, { t: 'full' }); return this.end(w, 'full'); }
    const id = crypto.randomUUID();
    w.serializeAttachment({ as: 'guest', id }); this.send(w, { t: 'ok' }); this.send(old, { t: '+', id });
  }
  left(w) {
    const me = w.deserializeAttachment(); if (!me?.as) return;
    w.serializeAttachment({});
    if (me.as === 'guest') this.send(this.host(), { t: '-', id: me.id });
    else for (const g of this.guests()) { g.serializeAttachment({}); this.end(g, 'host left'); }
  }
  webSocketClose(w) { this.left(w); try { w.close(); } catch {} }
  webSocketError(w) { this.left(w); }
}
