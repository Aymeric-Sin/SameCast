'use strict';
const SET = Object.assign({ rooms: '', twitch: '', youtube: '' }, window.SAMECAST);     // from config.js
const $ = id => document.getElementById(id);
const stage = $('stage'), MAX = 16, GAP = 10, BAR = 34, HOST = location.hostname || 'localhost';
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('mv.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mv.' + k, JSON.stringify(v)); } catch {} }
};
const opt = Object.assign({ side: 'right', rail: null, solo: true, edge: true, small: 'keep', quality: 'auto', stats: false, chat: false, split: false }, store.get('opt', {}));
if (!opt.v) { opt.v = 2; opt.rail = null; }
let tiles = [], focus = null, seq = 0;      // focus = tile shown large, or null for grid

/* ---------- Links → { kind, ref, url, label } ---------- */
function parse(raw) {
  let s = raw.trim(), u;
  if (!s) return null;
  if (/^[A-Za-z0-9_]{3,25}$/.test(s)) s = 'https://www.twitch.tv/' + s;   // bare name = Twitch channel
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { u = new URL(s); } catch { return { error: `“${raw}” is not a link.` }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'Only http and https links work.' };
  const h = u.hostname.replace(/^(www|m|music)\./, ''), p = u.pathname.split('/').filter(Boolean), q = u.searchParams;
  const ok = (kind, ref, label, url, more) => ({ kind, ref, label, url, ...more });

  if (h === 'youtu.be' || h === 'youtube.com' || h === 'youtube-nocookie.com') {
    const id = h === 'youtu.be' ? p[0] : q.get('v') || (/^(live|shorts|embed|v)$/.test(p[0]) ? p[1] : null);
    const start = secs(q.get('t') || q.get('start')), list = q.get('list');
    if (/^[\w-]{11}$/.test(id || '')) return ok('yt', id, 'YouTube', `https://youtu.be/${id}${start ? '?t=' + start : ''}`, { start });
    if (/^[\w-]{10,}$/.test(list || '')) return ok('ytlist', list, 'YouTube playlist', 'https://www.youtube.com/playlist?list=' + list);
    if (p[0] === 'channel' && /^UC[\w-]{22}$/.test(p[1] || '')) return ok('ytlive', p[1], 'YouTube live', `https://www.youtube.com/channel/${p[1]}/live`);
    return { error: 'That is a YouTube channel page. Open its live stream and paste the video link instead.', at: /^@[^/\s]{2,60}$/.test(decodeName(p[0] || '')) ? decodeName(p[0]) : null };
  }
  if (h === 'clips.twitch.tv' && /^[\w-]+$/.test(p[0] || '')) return ok('twclip', p[0], 'Twitch clip', 'https://clips.twitch.tv/' + p[0]);
  if (h === 'player.twitch.tv' && /^\w+$/.test(q.get('channel') || '')) return ok('tw', q.get('channel').toLowerCase(), q.get('channel'), 'https://www.twitch.tv/' + q.get('channel'));
  if (h === 'twitch.tv') {
    if (p[0] === 'videos' && /^\d+$/.test(p[1] || '')) return ok('twvod', p[1], 'Twitch video', `https://www.twitch.tv/videos/${p[1]}${q.get('t') ? '?t=' + secs(q.get('t')) : ''}`, { start: secs(q.get('t')) });
    if (p[1] === 'clip' && /^[\w-]+$/.test(p[2] || '')) return ok('twclip', p[2], p[0] + ' clip', 'https://clips.twitch.tv/' + p[2]);
    if (/^\w{2,25}$/.test(p[0] || '')) return ok('tw', p[0].toLowerCase(), p[0], 'https://www.twitch.tv/' + p[0]);
    return { error: 'That Twitch link has no channel or video in it.' };
  }
  if (h === 'kick.com' || h === 'player.kick.com') {
    if (p.length === 1 && /^[\w-]+$/.test(p[0])) return ok('kick', p[0], p[0], 'https://kick.com/' + p[0]);
    return { error: 'Kick only lets live channels play on other sites. Paste the channel link.' };
  }
  if (h === 'vimeo.com' || h === 'player.vimeo.com') {
    if (p[0] === 'event' && /^\d+$/.test(p[1] || '')) return ok('frame', `https://vimeo.com/event/${p[1]}/embed?autoplay=1&muted=1`, 'Vimeo live', `https://vimeo.com/event/${p[1]}`);
    const i = p.findIndex(x => /^\d+$/.test(x));
    if (i >= 0) {
      const key = q.get('h') || (/^[0-9a-f]{8,}$/.test(p[i + 1] || '') ? p[i + 1] : '');
      return ok('frame', `https://player.vimeo.com/video/${p[i]}?autoplay=1&muted=1${key ? '&h=' + encodeURIComponent(key) : ''}`, 'Vimeo', `https://vimeo.com/${p[i]}${key ? '/' + key : ''}`);
    }
  }
  if (h === 'dailymotion.com' || h === 'dai.ly') {
    const id = h === 'dai.ly' ? p[0] : p[p.indexOf('video') + 1];
    if (/^[a-z0-9]+$/i.test(id || '')) return ok('frame', `https://geo.dailymotion.com/player.html?video=${id}&mute=true`, 'Dailymotion', 'https://www.dailymotion.com/video/' + id);
  }
  if (h === 'live.bilibili.com' && /^\d+$/.test(p[p.length - 1] || '')) {
    const id = p[p.length - 1];
    return ok('frame', `https://www.bilibili.com/blackboard/live/live-activity-player.html?cid=${id}&mute=1`, 'Bilibili ' + id, 'https://live.bilibili.com/' + id);
  }
  if (h === 'bilibili.com' && /^BV\w+$/.test(p[1] || '')) return ok('frame', `https://player.bilibili.com/player.html?bvid=${p[1]}&autoplay=1&muted=1&danmaku=0`, 'Bilibili', 'https://www.bilibili.com/video/' + p[1]);
  if (/\.(mp4|webm|ogv|mov|m4v|m3u8)$/i.test(u.pathname)) return ok('file', u.href, decodeName(p[p.length - 1]), u.href);
  return ok('other', u.href, h, u.href);       // unknown site: try its page in a locked-down frame
}
const decodeName = s => { try { return decodeURIComponent(s); } catch { return s; } };
function secs(t) {
  if (!t) return 0;
  if (/^\d+s?$/.test(t)) return parseInt(t, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  return m ? (m[1] | 0) * 3600 + (m[2] | 0) * 60 + (m[3] | 0) : 0;
}

/* ---------- Player libraries, loaded only when first needed ---------- */
const libs = {};
function lib(src, integrity) {
  return libs[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
    s.onload = res; s.onerror = () => { delete libs[src]; rej(new Error('blocked')); };
    document.head.append(s);
  });
}
let ytReady;
const youtube = () => ytReady ||= new Promise((res, rej) => {
  window.onYouTubeIframeAPIReady = res;
  lib('https://www.youtube.com/iframe_api').catch(e => { ytReady = null; rej(e); });
});

/* ---------- Players. Each sets t.api = { mute, muted, volume, small, live, stop } when it can be controlled ---------- */
function frame(src, sandbox) {
  const f = document.createElement('iframe');
  f.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
  f.allowFullscreen = true;
  if (sandbox) f.sandbox = sandbox;
  f.src = src;
  return f;
}
async function mount(t) {
  t.api?.stop?.(); t.api = null;
  clearTimeout(t.timer);
  const run = t.run = (t.run | 0) + 1, live = () => t.run === run;   // ignore late callbacks after reload/removal
  t.playing = false; t.boost = t.ears = false; t.range.max = 100; t.vol = Math.min(t.vol, booster ? 300 : 100); relearn(t); t.past = t.halt = t.cast = t.end = t.cur = t.zero = null; t.lined = false; t.hold = t.bias = t.fixes = 0; t.nudge = null; t.off = null; t.isLive = false; say(t, ''); t.fit.replaceChildren();
  const started = () => { if (!live()) return; if (!t.playing) { t.playing = true; sound(t); quality(t); } say(t, ''); paint(); };
  const box = el => { t.fit.append(el); return el; };
  // No way to know when these start, so give the reader a few seconds to press play before treating them as playing
  const plain = el => { box(el); t.timer = setTimeout(() => { if (live()) { t.playing = true; paint(); } }, 5000); };

  if (t.kind.startsWith('yt')) {
    const a = new URLSearchParams({ enablejsapi: 1, autoplay: 1, mute: 1, playsinline: 1, rel: 0, origin: location.origin });
    if (t.start) a.set('start', t.start);
    if (t.kind === 'ytlist') { a.set('listType', 'playlist'); a.set('list', t.ref); }
    if (t.kind === 'ytlive') a.set('channel', t.ref);
    const path = { yt: t.ref, ytlist: 'videoseries', ytlive: 'live_stream' }[t.kind];
    const f = box(frame(`https://www.youtube.com/embed/${path}?${a}`));
    try { await youtube(); } catch { if (live()) { t.playing = true; paint(); } return; }
    if (!live()) return;
    const LOCKED = 'YouTube will not play this here. It may have ended, or the owner only allows it on YouTube.';
    const why = { 2: 'This YouTube link is not valid.', 100: 'This video was removed or is private.', 101: LOCKED, 150: LOCKED, 153: 'YouTube needs this page to be opened from http://localhost or a website.' };
    const y = new YT.Player(f, { events: {
      onReady() {
        if (!live()) return;
        t.api = {
          mute: m => m ? y.mute() : y.unMute(), muted: () => y.isMuted(), volume: v => y.setVolume(v),
          live() {
            if (!t.isLive) return;
            const from = this.gap(), run = t.toLive = (t.toLive | 0) + 1;
            y.setPlaybackRate(1); y.seekTo(Math.max(y.getDuration() || 0, y.playerInfo?.progressState?.seekableEnd || 0) + 60, true); y.playVideo();
            setTimeout(() => {                              // some players ignore the jump: open the live again, which always starts at the newest moment
              if (!live() || t.toLive !== run || t.lined || guest() || y.getPlayerState() === 2) return;
              const now = this.gap(), id = y.getVideoData?.()?.video_id;
              if (id && now != null && now > 20 && (from == null || now > from - 5)) y.loadVideoById(id);
            }, 3500);
          },
          gap() { const e = y.playerInfo?.progressState?.seekableEnd || y.getDuration(); return e > 0 ? e - y.getCurrentTime() : null; },
          behind() {                                        // seconds behind the newest moment, or null
            if (y.getPlayerState() !== 1 || !y.getVideoData?.()?.isLive) return null;
            return this.gap();
          },
          paused: () => y.getPlayerState() === 2, moving: () => y.getPlayerState() === 1, time: () => y.getCurrentTime() || 0,
          where() {
            const g = y.playerInfo?.progressState || {}, end = g.seekableEnd || y.getDuration() || 0;
            t.zero = Math.min(t.zero ?? Infinity, Date.now() / 1000 - end);   // YouTube reports the live edge in steps of a few seconds: the smallest value is the true start
            if (end !== t.end) { t.end = end; t.endAt = Date.now(); }          // the end keeps growing while paused, even if not reported
            return { pos: fine(t), start: g.seekableStart || 0, end: end + (Date.now() - t.endAt) / 1000, locked: g.allowSeeking === false };
          },
          seek(x, stay) { t.rewound = true; t.toLive = (t.toLive | 0) + 1; if (t.fast || t.isLive) { t.fast = false; y.setPlaybackRate(1); } y.seekTo(x, true); if (!stay) y.playVideo(); },
          speed: () => y.getPlaybackRate(),
          pause: () => y.pauseVideo(), play: () => y.playVideo(),
          rate: x => { if (y.getPlaybackRate() !== x) y.setPlaybackRate(x); },
          stats: () => [y.getPlaybackQuality?.(), late(t)],
          stop: () => { try { y.destroy(); } catch {} }
        };
        name(t, y.getVideoData?.()?.title); sound(t); paint();
      },
      onStateChange(e) { if (e.data === 1) { const d = y.getVideoData?.() || {}; name(t, d.title); t.isLive = t.kind === 'ytlive' || !!d.isLive; t.room = d.isLive === false ? null : d.video_id || (t.kind === 'yt' ? t.ref : null); started(); chat(); } },
      onAutoplayBlocked() { if (live()) { t.playing = false; say(t, 'Your browser blocked autoplay. Press play.'); paint(); } },
      onError(e) { if (live()) { t.playing = false; say(t, why[e.data] || 'YouTube could not play this video.', t.url, e.data === 101 || e.data === 150); paint(); } }
    } });
  } else if (t.kind === 'tw' || t.kind === 'twvod') {
    const who = t.kind === 'tw' ? { channel: t.ref } : { video: 'v' + t.ref };
    try { await lib('https://player.twitch.tv/js/embed/v1.js'); }
    catch { if (live()) plain(frame('https://player.twitch.tv/?' + new URLSearchParams({ ...who, parent: HOST, muted: true, autoplay: true }))); return; }
    if (!live()) return;
    const d = box(document.createElement('div'));
    const p = new Twitch.Player(d, { ...who, width: '100%', height: '100%', parent: [HOST], muted: true, autoplay: true, ...(t.start ? { time: t.start + 's' } : {}) });
    const T = Twitch.Player, on = (e, f) => p.addEventListener(e, () => live() && f());
    const go = () => { t.want = true; t.tries = 0; t.tried = Date.now(); p.play(); };   // uncover() presses play again if this does not take
    on(T.READY, () => {
      t.api = {
        mute: m => p.setMuted(m), muted: () => p.getMuted(), volume: v => p.setVolume(v / 100),
        live() {
          if (t.kind !== 'tw') return;
          t.quiet = Date.now() + 5000; t.halt = null;
          if (t.past) { t.past = null; p.setChannel(t.ref); go(); }
          else { p.pause(); setTimeout(() => live() && go(), 150); }
        },
        paused: () => !t.hid && p.isPaused(), moving: () => !p.isPaused(), time: () => p.getCurrentTime() || 0,
        where() {
          if (t.kind !== 'tw') return { start: 0, end: p.getDuration() || 0, pos: fine(t) };
          const end = t.cast ? (Date.now() + (guest() && net.skew || 0) - t.cast.t0) / 1000 : 0;   // guests go by the host's clock
          return { start: 0, end, pos: t.past ? t.past.want ?? fine(t) : t.halt ? (t.halt.at - (t.cast?.t0 || 0)) / 1000 - t.halt.lag : end - (t.lag || 0) };
        },
        seek(x, stay) {                                      // x = seconds since the broadcast began
          if (t.kind !== 'tw') { t.quiet = Date.now() + 5000; p.seek(x); if (!stay) go(); return; }
          t.quiet = Date.now() + 5000; t.halt = null;
          const known = t.past ? p.getDuration() : 0;
          if (t.past && x < known - 5) { p.seek(x); if (!stay) go(); return; }
          t.past = { want: Math.max(0, x), tries: 0 };       // (re)loading the recording also picks up its newest minutes
          p.setVideo('v' + t.cast.id, Math.floor(t.past.want)); go();
        },
        pause: () => { t.asked = Date.now(); t.hid = t.want = false; p.pause(); }, play: () => go(), stuck: () => p.isPaused(), again: () => p.play(),
        behind() {
          if (t.kind !== 'tw' || t.past || p.isPaused()) return null;
          const x = p.getPlaybackStats?.()?.hlsLatencyBroadcaster;
          return x > 0 ? x : null;
        },
        small(max) {                                        // max = 0 puts back whatever was playing before
          if (!max) { if (t.before) { p.setQuality(t.before); t.before = t.low = null; } return; }
          if (t.low === max) return;
          // Twitch calls the untouched original "chunked"; its real size is only in the name
          const by = (p.getQualities() || []).map(q => typeof q === 'string' ? { id: q, h: parseInt(q, 10) } : { id: q.group || q.name, h: parseInt(q.name, 10) || parseInt(q.group, 10) })
            .map(q => q.id === 'chunked' && !q.h ? { ...q, h: 1e4 } : q).filter(q => q.id && q.h > 0).sort((a, b) => b.h - a.h);
          const want = max >= 2160 ? by[0] : by.find(q => q.h <= max) || by[by.length - 1];
          if (want) { t.before ||= p.getQuality() || 'auto'; t.low = max; if (p.getQuality() !== want.id) p.setQuality(want.id); }
        },
        stats() { const x = p.getPlaybackStats?.() || {}; return [x.videoResolution, x.fps && Math.round(x.fps) + ' fps', x.skippedFrames != null && x.skippedFrames + ' dropped', x.bufferSize != null && (+x.bufferSize).toFixed(1) + ' s buffer', late(t)]; },
        stop() { try { p.pause(); } catch {} }
      };
      t.before = t.low = null; t.hid = false; t.tries = t.asked = 0; t.ready = Date.now(); go();
    });
    on(T.PLAYING, () => {
      t.hid = t.over = false; t.tries = 0;
      started();
      if (t.kind === 'tw') { t.isLive = true; if (token() && !guest()) recording(t).catch(() => {}); }
      if (t.past?.want != null) {                           // the recording runs a little behind live: start no later than its end
        const want = t.past.want, end = p.getDuration(), to = Math.max(0, Math.min(want, end - 8));
        t.past.want = null;
        if (Math.abs(p.getCurrentTime() - to) > 4) p.seek(to);
        if (want - to > 5) toast(`Twitch's recording is ${clockText(want - to)} short of that moment, so it starts a little earlier.`);
        sound(t);
      }
      clock(t);
    });
    on(T.PAUSE, () => {
      // Twitch paused it, not a person: something covered it, or nobody had clicked into this player. See uncover()
      if (Date.now() - (t.asked || 0) > 1500 && Date.now() > (t.quiet || 0) && !document.hidden && !t.over && (Date.now() - (t.covered || 0) < 1500 || document.activeElement !== t.fit.querySelector('iframe'))) { t.hid = true; t.tries = 0; return; }
      if (Date.now() > (t.quiet || 0)) t.want = false;       // paused by a person in Twitch's own player
      if (t.kind === 'tw' && !t.past && Date.now() > (t.quiet || 0)) t.halt = { at: Date.now(), lag: t.lag || 5 }; clock(t); });
    on(T.PLAY, () => {                                       // resumed with Twitch's own button: continue from the pause, not from live
      const h = t.halt; t.halt = null;
      if (h && !guest() && !t.past && t.cast && Date.now() - h.at > 2000 && Date.now() > (t.quiet || 0)) t.api.seek((h.at - t.cast.t0) / 1000 - h.lag);
    });
    on(T.ENDED, () => {                                      // reached the end of what the recording had when it loaded
      t.over = true;
      if (!t.past) { t.want = t.hid = false; return; }
      const at = p.getDuration();
      if (at - (t.past.from || 0) > 20) { t.past = { want: at, from: at }; t.quiet = Date.now() + 5000; p.setVideo('v' + t.cast.id, Math.floor(at)); go(); }
      else { toast(`${t.label} caught up with the recording. Back to live.`); goLive(t); }
    });
    on(T.PLAYBACK_BLOCKED, () => { t.playing = false; say(t, 'Twitch blocked autoplay. Press play.'); paint(); });
    on(T.OFFLINE, () => { if (!t.past) say(t, t.label + ' is offline.'); });
    on(T.ONLINE, () => say(t, ''));
  } else if (t.kind === 'twclip') plain(frame('https://clips.twitch.tv/embed?' + new URLSearchParams({ clip: t.ref, parent: HOST, autoplay: true, muted: true })));
  else if (t.kind === 'kick') plain(frame(`https://player.kick.com/${t.ref}?autoplay=true&muted=${t.muted || !awake()}`));
  else if (t.kind === 'frame') plain(frame(t.ref));
  else if (t.kind === 'other') { plain(frame(t.ref, 'allow-scripts allow-same-origin allow-presentation')); say(t, 'If this stays blank, the site does not allow being shown elsewhere.', t.url); setTimeout(() => live() && say(t, ''), 9000); }
  else {
    const v = document.createElement('video');
    Object.assign(v, { controls: true, muted: true, autoplay: true, playsInline: true });
    box(v);
    let hls;
    const bad = () => { if (live()) { t.playing = false; say(t, 'This file could not be played. Its server may not allow other sites.', t.url); paint(); } };
    t.api = {
      mute: m => { v.muted = m; }, muted: () => v.muted, volume: x => { v.volume = x / 100; },
      paused: () => v.paused, pause: () => v.pause(), play: () => v.play().catch(() => {}),
      live() { if (hls?.liveSyncPosition) v.currentTime = hls.liveSyncPosition; v.play().catch(() => {}); },
      stats() {
        const q = v.getVideoPlaybackQuality?.(), b = v.buffered;
        return [v.videoWidth + 'x' + v.videoHeight, q && q.droppedVideoFrames + ' dropped', b.length && Math.max(0, b.end(b.length - 1) - v.currentTime).toFixed(1) + ' s buffer'];
      },
      stop() { hls?.destroy(); v.removeAttribute('src'); v.load(); }
    };
    v.onplaying = started;
    if (/\.m3u8$/i.test(new URL(t.ref).pathname) && !v.canPlayType('application/vnd.apple.mpegurl')) {
      try { await lib('https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.min.js', 'sha384-OYXwUsBNRex9vwWB4Qxhv5BJQXmysScivKT6Q/AC3xiCOcczxtUcVMrTZ4DbM7M2'); } catch { return bad(); }
      if (!live()) return;
      hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 30, backBufferLength: 30, enableWorker: true });
      hls.on(Hls.Events.ERROR, (_, e) => e.fatal && bad());
      hls.loadSource(t.ref); hls.attachMedia(v);
    } else { v.onerror = bad; v.src = t.ref; }
  }
}

/* ---------- Staying close to live ---------- */
// Every stream has its own normal delay, set by its broadcaster. Learn the smallest one seen, then correct only when it drifts past that.
const late = t => (t.lag == null ? '' : t.lag.toFixed(1) + ' s behind live') + (guest() && t.off != null ? `\n${Math.abs(t.off).toFixed(2)} s ${t.off < 0 ? 'behind' : 'ahead of'} host` : '');
const relearn = t => { t.best = t.lag = null; t.slow = 0; t.rewound = t.fast = false; };
function chase(t, now = Date.now()) {
  let d = null;
  try { d = t.playing ? t.api?.behind?.() ?? null : null; } catch {}
  try { if (t.api?.rate && t.playing && t.api.paused()) t.rewound = true; } catch {}   // a paused stream continues from the pause
  const before = t.lag; t.lag = d;
  if (d == null || !opt.edge || guest() || t.lined) return;             // guests follow the host instead
  if (t.api.rate && before != null && d - before > 5) t.rewound = true;   // a stall cannot grow this fast: the viewer went back
  if (t.rewound) return;
  if (t.best == null || d < t.best) t.best = Math.max(0, d);
  const over = d - t.best;
  if (t.fast) { if (over < 1.5) { t.fast = false; t.api.rate(1); } return; }
  t.slow = over > 4 ? (t.slow | 0) + 1 : 0;
  if (t.slow < 3) return;                                   // about 6 seconds in a row, so a brief wobble is ignored
  if (t.api.rate && over < 25) { t.fast = true; t.api.rate(1.25); }
  else if (!t.halt && now - (t.jumped || 0) > 60000) { t.jumped = now; t.slow = 0; t.api.live(); }   // costs a blink, so once a minute at most
}

// Players report their position only a few times per second. Remember when each report arrived to know the position in between.
function fine(t) {
  const v = t.api.time(), now = performance.now(), c = t.cur;
  if (!c || c.v !== v) t.cur = { v, at: now };
  return t.cur.v + (t.api.moving() ? Math.min(1.2, (now - t.cur.at) / 1000) * (t.api.speed?.() || 1) : 0);
}

/* ---------- Pause and rewind ---------- */
const clockText = x => { x = Math.max(0, Math.round(x)); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, s = String(x % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
const canMove = t => t.playing && t.api?.where;

// Twitch's live player cannot go back, but most channels publish the recording while they are still live. This finds it.
const CLIENT_ID = SET.twitch;                               // with this filled in, visitors only press Connect
const clientId = () => CLIENT_ID || store.get('twId', '');
const token = () => store.get('twToken', '');
async function helix(path) {
  const res = await fetch('https://api.twitch.tv/helix/' + path, { headers: { Authorization: 'Bearer ' + token(), 'Client-Id': clientId() } });
  if (res.status === 401) { store.set('twToken', ''); twitchBox(); throw new Error('Your Twitch connection expired. Connect again in Options.'); }
  if (!res.ok) throw new Error('Twitch did not answer. Try again in a moment.');
  return (await res.json()).data || [];
}
function recording(t) {
  if (t.cast) return Promise.resolve(t.cast);
  return t.finding ||= (async () => {
    const [s] = await helix('streams?user_login=' + t.ref);
    if (!s) throw new Error(t.label + ' is offline.');
    const v = (await helix(`videos?user_id=${s.user_id}&type=archive&first=5`)).find(v => v.stream_id === s.id);
    if (!v) throw new Error(`${t.label} does not publish recordings, so Twitch has nothing to rewind.`);
    return t.cast = { id: v.id, t0: Date.parse(v.created_at) };
  })().finally(() => { t.finding = null; });
}
async function ready(t) {                                   // true when this stream can go back
  if (!canMove(t)) return false;
  if (!t.isLive || t.cast) return true;
  if (t.kind !== 'tw') {
    if (!t.api.where().locked) return true;
    toast(`${t.label}: the streamer turned off rewinding.`); return false;
  }
  if (!token()) { $('opts').open = true; toast('Connect Twitch once in Options to pause and rewind Twitch lives.'); return false; }
  const run = t.run;
  try { await recording(t); return t.run === run; } catch (e) { toast(e.message); return false; }
}
async function seek(t, to) {
  if (locked()) return;
  if (lineup && t.lined) { if (t !== lineup.ref) lineShift(to - t.api.where().pos); else lineShift(0); return clock(t); }
  poke();
  if (!await ready(t)) return clock(t);
  if (!t.isLive) { const w = t.api.where(); t.api.seek(Math.max(0, Math.min(to, w.end - 1)), t.api.paused()); poke(); return clock(t); }
  const w = t.api.where(), normal = t.kind === 'tw' ? (t.lag || 5) : (t.best || 0);
  if (to >= w.end - normal - 2) return goLive(t);
  t.api.seek(Math.max(w.start, to));
  clock(t); poke();
  if (t.kind !== 'tw') { const run = t.run; setTimeout(() => { if (t.run === run && canMove(t) && t.rewound && Math.abs(t.api.where().pos - to) > 15) toast(`${t.label}: this stream did not allow going back that far.`); }, 4000); }
}
async function skip(t, by) {
  if (locked() || !canMove(t)) return;
  if (t.kind === 'tw' && !await ready(t)) return;           // the Twitch position is only known once the recording is
  return seek(t, t.api.where().pos + by);
}
async function toggle(t, want) {                            // want: true = pause, false = resume
  if (locked() || !t.api?.pause || !t.playing) return;
  const is = t.api.paused();
  if (want === is) return;
  if (lineup && t.lined) { linePause(!is); setTimeout(() => clock(t), 300); return; }
  if (!is) {
    if (t.kind === 'tw' && !t.past) t.halt = { at: Date.now(), lag: t.lag || 5 };
    t.api.pause();
    if (t.kind === 'tw' && !t.past && !token()) toast('Paused. Without Twitch connected in Options, it will resume at live.');
  } else if (t.kind === 'tw' && !t.past && t.halt && t.cast && Date.now() - t.halt.at > 2000) t.api.seek(t.api.where().pos);
  else t.api.play();
  poke(); setTimeout(() => clock(t), 300);
}
function goLive(t) { if (locked() || !canMove(t) || !t.isLive) return; if (t.lined) { lineLive(); return clock(t); } relearn(t); t.nudge = null; t.hold = 0; try { t.api.live(); } catch {} clock(t); poke(); }
// Twitch pauses a player while a menu, window or message covers it, and a shadow counts (the 62 px). Start it again once it is in the open, and retry a start that did not take
const COVERS = '#menu:not([hidden]),#opts[open]>div,#line:not([hidden]),#toast:not([hidden]),:fullscreen #desk';
function uncover() {
  if (document.hidden || !tiles.some(t => t.kind.startsWith('tw'))) return;
  const all = !!document.querySelector('dialog[open]'), over = [...document.querySelectorAll(COVERS)].map(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e).boxShadow === 'none' ? 0 : 62; return { left: r.left - s, right: r.right + s, top: r.top - s, bottom: r.bottom + s }; }), now = Date.now();
  for (const t of tiles) if (t.kind.startsWith('tw')) {
    const r = t.el.getBoundingClientRect();
    if (all || over.some(o => o.left < r.right && o.right > r.left && o.top < r.bottom && o.bottom > r.top + BAR)) { t.covered = now; continue; }
    const wait = [400, 900, 2000, 5000, 10000][t.tries || 0];
    if (!wait || now - (t.covered || 0) < 300 || !t.api?.stuck || now - (t.asked || 0) < 1500 || !(t.hid || t.want)) continue;
    if (now - Math.max(t.covered || 0, t.ready || 0, t.tried || 0) < wait) continue;
    t.tried = now;
    try { if (t.api.stuck()) t.tries = (t.tries || 0) + 1;
      if (t.api.stuck()) t.api.again(); else { t.hid = false; t.tries = 0; } } catch {}
  }
}
setInterval(uncover, 200);
function clock(t) {
  const el = t.el, box = el.querySelector('.time'), gone = el.querySelector('.gone');
  box.hidden = !canMove(t);
  if (box.hidden) { gone.hidden = true; return; }
  let w, still; try { w = t.api.where(); still = t.api.paused(); } catch { return; }
  if (!t.isLive) {
    icon(el.querySelector('.tog'), still ? 'play' : 'pause', still ? 'Resume' : 'Pause');
    const now = el.querySelector('.now'); now.disabled = true; now.title = ''; now.classList.remove('on'); now.textContent = `${clockText(t.scrub ? +t.bar.value : w.pos)} / ${clockText(w.end)}`;
    gone.hidden = true; t.bar.disabled = false;
    if (!t.scrub) { t.bar.min = 0; t.bar.max = Math.ceil(w.end); t.bar.value = w.pos; }
    t.bar.setAttribute('aria-valuetext', now.textContent); return;
  }
  const usual = t.kind === 'tw' ? 0 : t.best || 0, back = Math.max(0, w.end - (t.scrub ? +t.bar.value : w.pos) - usual);
  const behind = t.kind === 'tw' ? !!t.past || !!t.halt : still || (t.rewound && back > 3 && !(t.lined && (lineup?.live || lineup?.ref)));   // a group at live counts as live
  if (t.kind !== 'tw' && t.rewound && !still && !t.scrub && back <= 3 && t.best != null) t.rewound = false;
  const known = t.kind !== 'tw' || t.cast, text = known && (behind || t.scrub) ? '-' + clockText(back) : '';
  const tog = el.querySelector('.tog'), now = el.querySelector('.now');
  icon(tog, still ? 'play' : 'pause', still ? 'Resume' : 'Pause');
  now.textContent = text ? text + ' Go live' : behind ? 'Go live' : 'Live'; now.disabled = false; now.classList.toggle('on', !behind); now.title = 'Jump to the newest moment';
  gone.hidden = !behind; gone.textContent = guest() ? (still ? 'Paused by the host' : text ? text + ' behind live' : 'Rewound') : text ? text + ' Go live' : 'Go live';
  t.bar.disabled = !known;
  if (known && !t.scrub) { t.bar.min = Math.floor(w.start); t.bar.max = Math.ceil(w.end); t.bar.value = w.pos; }
  t.bar.setAttribute('aria-valuetext', behind ? clockText(back) + ' behind live' : 'Live');
}
setInterval(() => { if (!document.hidden) { tiles.forEach(clock); pauseLook(); } }, 1000);
const pauseLook = (p = allPaused()) => icon($('bPause'), p ? 'play' : 'pause', (p ? 'Resume all' : 'Pause all') + ' (Shift+Space)');
const allPaused = () => { const c = tiles.filter(t => t.playing && t.api?.paused); return c.length > 0 && c.every(t => { try { return t.api.paused(); } catch { return false; } }); };

// Signing in happens on twitch.tv. This page only receives a key that can look up public information.
const here = () => location.origin + location.pathname;
function twitchBox() {
  const on = !!token();
  $('twState').textContent = on ? 'Connected. Pause and rewind work on channels that publish their recordings.' : 'Twitch needs a one-time connection before lives can be paused and rewound here, and to show who is live. This page can read which channels you follow, nothing else.';
  $('twSetup').hidden = on || !!CLIENT_ID; $('twGo').hidden = on; $('twOut').hidden = !on;
  $('twUrl').textContent = here(); if (!$('twId').value) $('twId').value = store.get('twId', '');
}
$('twGo').onclick = () => {
  const id = CLIENT_ID || $('twId').value.trim();
  if (!/^[a-z0-9]{20,40}$/.test(id)) return toast('Paste the Client ID from the Twitch developer console first.');
  store.set('twId', id);
  const state = crypto.randomUUID();
  store.set('twAuth', { state, hash: hash() });
  location.href = 'https://id.twitch.tv/oauth2/authorize?' + new URLSearchParams({ client_id: id, redirect_uri: here(), response_type: 'token', scope: 'user:read:follows', state });
};
$('twOut').onclick = () => { fetch('https://id.twitch.tv/oauth2/revoke', { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ client_id: clientId(), token: token() }) }).catch(() => {}); store.set('twToken', ''); twitchBox(); };
function backFromTwitch() {                                 // returns the set of streams that was open before signing in
  const a = store.get('twAuth', null), h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
  if (!a || !(h.has('access_token') || q.has('error'))) return null;
  store.set('twAuth', null);
  history.replaceState(null, '', location.pathname);
  if (h.get('access_token') && h.get('state') === a.state) { store.set('twToken', h.get('access_token')); store.set('twFollows', /user:read:follows/.test(h.get('scope') || '')); toast('Twitch connected.'); }
  else toast('Twitch was not connected. Try again from Options.');
  return a.hash;
}

/* ---------- Background ---------- */
const THEMES = [['Dusk', '#2a2b3d'], ['Graphite', '#26272a'], ['Lagoon', '#173b40'], ['Moss', '#2f3a2a'], ['Plum', '#40263a'], ['Fog', '#dcdfe4']];
const look = Object.assign({ bg: THEMES[0][1], dim: 45, blur: 0, url: '', file: false }, store.get('look', {}));
const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
const shelf = mode => new Promise((ok, no) => {              // the picture itself is kept in this browser
  const q = indexedDB.open('mv', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('bg');
  q.onerror = () => no(q.error); q.onsuccess = () => ok(q.result.transaction('bg', mode).objectStore('bg'));
});
const wait = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
let picture = '';
function dress() {
  const s = document.documentElement.style, light = lum(look.bg) > .22, src = look.file ? picture : look.url;
  s.setProperty('--bg', look.bg); s.setProperty('--ink', light ? '#17181d' : '#f3f2f8'); s.colorScheme = light ? 'light' : 'dark';
  s.setProperty('--dim', look.dim / 100); s.setProperty('--blur', look.blur + 'px');
  $('wall').hidden = !src; $('wall').firstElementChild.style.backgroundImage = src ? `url("${src}")` : '';
  document.body.classList.toggle('img', !!src);
  $('gOff').hidden = $('gMore').hidden = !src; $('gMore').style.display = src ? 'grid' : 'none'; $('gDim').value = look.dim; $('gBlur').value = look.blur; if (document.activeElement !== $('gUrl')) $('gUrl').value = look.url;
  for (const b of $('themes').children) b.setAttribute('aria-pressed', b.dataset.c === look.bg || (!b.dataset.c && !THEMES.some(t => t[1] === look.bg)));
  store.set('look', look);
}
for (const [n, c] of THEMES) { const b = document.createElement('button'); b.type = 'button'; b.style.background = b.dataset.c = c; b.title = n; b.setAttribute('aria-label', n); b.onclick = () => { look.bg = c; dress(); }; $('themes').append(b); }
{
  const l = document.createElement('label'), i = document.createElement('input'); i.type = 'color'; i.id = 'gColor'; i.setAttribute('aria-label', l.title = 'Your own color'); i.value = look.bg; i.oninput = () => { look.bg = i.value; dress(); }; l.append(i); $('themes').append(l);
}
$('gDim').oninput = e => { look.dim = +e.target.value; dress(); }; $('gBlur').oninput = e => { look.blur = +e.target.value; dress(); };
$('gPick').onclick = () => $('gFile').click();
$('gFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {                                                      // shrink big photos so they cost nothing while streams play
    const m = await createImageBitmap(f), k = Math.min(1, 2560 / Math.max(m.width, m.height)), c = document.createElement('canvas');
    c.width = m.width * k; c.height = m.height * k; c.getContext('2d').drawImage(m, 0, 0, c.width, c.height);
    const b = await new Promise(ok => c.toBlob(ok, 'image/webp', .88));
    if (picture) URL.revokeObjectURL(picture);
    picture = URL.createObjectURL(b); look.file = true; look.url = ''; dress();
    try { await wait((await shelf('readwrite')).put(b, 'pic')); } catch { toast('Shown for now, but this browser would not save the image.'); }
  } catch { toast('That file is not an image this browser can open.'); }
};
$('gUrl').onchange = () => {
  const v = $('gUrl').value.trim(); if (!v) { if (!look.file) { look.url = ''; dress(); } return; }
  let u; try { u = new URL(v); } catch {} if (!u || !/^https?:$/.test(u.protocol)) return toast('Paste a full image address starting with https://');
  const m = new Image(); m.onload = () => { look.url = u.href.replace(/["\\\n]/g, encodeURIComponent); look.file = false; dress(); }; m.onerror = () => toast('No image loaded from that address. Its site may not allow it.'); m.src = u.href;
};
$('gOff').onclick = async () => { look.url = ''; look.file = false; dress(); try { (await shelf('readwrite')).delete('pic'); } catch {} };
dress();
if (look.file) (async () => { try { const b = await wait((await shelf('readonly')).get('pic')); if (b) picture = URL.createObjectURL(b); else look.file = false; } catch { look.file = false; } dress(); })();

/* ---------- Volume booster ----------
   Sound inside YouTube's and Twitch's players is out of a page's reach. The small companion extension sits inside those players and
   turns the sound up when this page asks. Without it, volume stops at 100%. */
const inner = t => t.fit.querySelector('iframe')?.contentWindow;
const whisper = (t, m) => { const f = t.fit.querySelector('iframe'); try { f?.contentWindow.postMessage(m, new URL(f.src).origin); } catch {} };
let booster = false;
function boost(t) { if (t.boost) whisper(t, { mvBoost: Math.max(1, t.vol / 100) }); }
addEventListener('message', e => {
  if (!e.data || e.data.mvBoost !== 'ready' || !/^https:\/\/(www\.youtube(-nocookie)?\.com|(player|clips)\.twitch\.tv)$/.test(e.origin)) return;
  const t = tiles.find(t => inner(t) === e.source); if (!t) return;
  t.ears = !!e.data.mvEars; t.boost = booster = true; t.range.max = 300; t.range.value = t.vol; boost(t); volume(t); boostLook();
});
function volume(t) { const o = t.el.querySelector('.strip output'); o.hidden = !t.boost; o.textContent = t.vol + '%'; }
function boostLook() {
  const s = $('boState');
  if (booster) { s.textContent = 'Installed. Streams can be matched by sound, and volume sliders go up to 300%. Quiet and normal sounds only get louder; peaks that would distort are held back.'; return; }
  s.textContent = 'Lets each stream go up to 300% volume, and lines up streams of the same event by sound. A page cannot do either alone, so it needs a small browser extension: ';
  const a = document.createElement('a'); a.href = 'samecast-companion.zip'; a.download = ''; a.textContent = 'download it'; s.append(a, ', unzip it, then open chrome://extensions, turn on Developer mode, press “Load unpacked” and pick the folder. A tab-wide booster extension works here too, but raises every stream together.');
}
boostLook();

/* ---------- Sound and quality ---------- */
function sound(t) { volume(t); boost(t); try { t.api?.volume(Math.min(100, t.vol)); t.api?.mute(t.muted || !awake()); } catch {} }
// Browsers only allow sound after the first click or key press on a page. Until then streams play silently
const awake = () => navigator.userActivation?.hasBeenActive ?? touched;
let touched = false, silent = true, hinted = false;
function wake() {
  touched = true;
  if (silent && awake()) { silent = false; tiles.forEach(sound); }
}
for (const e of ['pointerup', 'keydown']) addEventListener(e, () => setTimeout(wake), true);
// While one stream is large the others are muted (t.auto), and get their sound back in the grid. What a person mutes stays muted
let heard = null;
function mix() {
  const f = opt.solo ? focus : null;
  if (f === heard) return;
  heard = f;
  for (const t of tiles) {
    const want = f && t !== f ? true : t.auto ? false : t.muted;
    t.auto = !!f && t !== f && (t.auto || !t.muted);
    if (want !== t.muted) { t.muted = want; if (t.kind === 'kick' && !t.api) mount(t); else sound(t); }
  }
}
function setMuted(t, m) {
  t.muted = m; t.auto = false;
  if (t.api) sound(t); else if (t.kind === 'kick') mount(t);   // Kick has no remote control, only a start setting
  paint();
}
// Every quality change costs a moment of blur, twice: going down and coming back. So a stream is only lowered once it has stayed small for a
// while, and quick swaps between streams change nothing. The grid counts as large.
const LOWER_AFTER = 10000;
let lowerTimer;
const lowered = t => opt.small !== 'keep' && t.smallAt != null && Date.now() - t.smallAt >= LOWER_AFTER;
function quality(t) { if (t.playing) try { const all = +opt.quality || 0, sm = lowered(t) ? +opt.small : 0; t.api?.small?.(all && sm ? Math.min(all, sm) : all || sm); } catch {} }
function sizes() {                                          // notes which streams just became small, and checks back when the wait is over
  for (const t of tiles) if (!focus || t === focus) t.smallAt = null; else t.smallAt ??= Date.now();
  clearTimeout(lowerTimer);
  const next = opt.small === 'keep' ? [] : tiles.filter(t => t.smallAt != null && !lowered(t)).map(t => t.smallAt + LOWER_AFTER - Date.now());
  if (next.length) lowerTimer = setTimeout(() => { layout(); tiles.forEach(quality); sizes(); }, Math.min(...next) + 50);
}

/* ---------- Tiles ---------- */
const I = {
  plus: '<path d="M12 5v14M5 12h14"/>', focus: '<rect x="3" y="5" width="12" height="14" rx="2"/><path d="M19 5h2M19 12h2M19 19h2"/>', side: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
  pause: '<path d="M9 5v14M15 5v14"/>', play: '<path d="M7 4.5v15l12-7.5z"/>', back: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5"/><path d="M10 9.5v5M13.2 9.5h1.6v5h-1.6z"/>', live: '<path d="M5 5l9 7-9 7zM18 5v14"/>',
  line: '<path d="M12 3v18M4 7h5M4 12h5M4 17h5M15 7h5M15 12h5M15 17h5"/>', dot: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.7 4.7a10.3 10.3 0 0 0 0 14.6M19.3 4.7a10.3 10.3 0 0 1 0 14.6"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.4-3.4 2.8-5 6-5s5.600 1.600 6 5M16 5.200a3.200 3.200 0 0 1 0 5.600M18 14.400c1.800.7 2.800 2.200 3 4.600"/>', chat: '<path d="M4 5h16v11H11l-4.500 3.500V16H4z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>', split: '<rect x="4" y="4" width="16" height="7" rx="1.500"/><rect x="4" y="13" width="16" height="7" rx="1.500"/>', out: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', prev: '<path d="M14.500 6l-6 6 6 6"/>', next: '<path d="M9.500 6l6 6-6 6"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13M10 11v5.500M14 11v5.500"/>', send: '<path d="M5 12h13M12 5.500l6.500 6.500-6.500 6.500"/>', full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  off: '<path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/>', on: '<path d="M4 9v6h4l5 4V5L8 9zM17 9q3 3 0 6M20 6q5 6 0 12"/>',
  big: '<path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6"/>', grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
  hand: '<path d="M5 3l14 8-6 2-3 6z"/>', re: '<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>'
};
const svg = i => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[i]}</svg>`;
function icon(b, i, label) { if (b.dataset.i !== i || !b.querySelector('svg')) { b.querySelector('svg')?.remove(); b.insertAdjacentHTML('afterbegin', svg(i)); b.dataset.i = i; } if (label) { b.title = label; b.setAttribute('aria-label', label); } }
function make(info) {
  const t = { ...info, id: ++seq, sid: crypto.randomUUID?.() || String(Math.random()), muted: !!(opt.solo && focus), auto: !!(opt.solo && focus), vol: 80, playing: false };
  const el = t.el = document.createElement('article');
  el.className = 'tile';
  const key = (k, icon, cls = '') => `<button type="button" data-k="${k}" class="${cls}"><svg viewBox="0 0 24 24" aria-hidden="true">${I[icon]}</svg></button>`;
  el.innerHTML = `<div class="fit"></div><div class="strip" draggable="true"><b></b><pre class="stats" hidden></pre>
    <div class="time" hidden><button type="button" class="tog q"></button><button type="button" class="b30 q" title="Back 30 seconds">-30</button><button type="button" class="b10 q" title="Back 10 seconds">-10</button><input class="q" type="range" step="1" aria-label="Position in the stream"><button type="button" class="fwd q" title="Forward 10 seconds">+10</button><button type="button" class="now"></button></div>
    <span class="gone" hidden></span><input class="vol q" type="range" min="0" max="100" value="80"><output class="q" hidden></output>${key('re', 're', 'x q')}${key('big', 'big', 'q')}${key('del', 'x', 'q')}${key('mute', 'on')}</div>`;
  { const n = document.createElement('div'); n.className = 'note'; n.hidden = true; if (t.kind.startsWith('tw')) el.querySelector('b').after(n); else el.append(n); }   // even a message on top would pause Twitch
  t.fit = el.querySelector('.fit'); t.noteEl = el.querySelector('.note'); t.range = el.querySelector('.vol');
  t.k = Object.fromEntries([...el.querySelectorAll('[data-k]')].map(b => [b.dataset.k, b]));
  t.range.oninput = () => { t.vol = +t.range.value; if (t.muted && t.vol) setMuted(t, false); else sound(t); };
  t.k.mute.onclick = () => setMuted(t, !t.muted);
  t.k.re.onclick = () => mount(t);
  t.k.big.onclick = () => setFocus(focus === t ? null : t);
  t.k.del.onclick = () => remove(t);
  const q = c => el.querySelector(c), bar = q('.time input');
  t.bar = bar;
  q('.tog').onclick = () => toggle(t);
  q('.b30').onclick = () => skip(t, -30); q('.b10').onclick = () => skip(t, -10); q('.fwd').onclick = () => skip(t, 10);
  q('.now').onclick = () => goLive(t);
  bar.oninput = () => { t.scrub = true; clock(t); };
  bar.onchange = () => { t.scrub = false; seek(t, +bar.value); };
  const strip = el.querySelector('.strip');
  strip.onclick = e => { if (!e.target.closest('button,input,a') && t !== focus) setFocus(t); };
  for (const x of [t.range, bar]) { x.onpointerdown = () => { strip.draggable = false; }; x.onpointerup = x.onpointercancel = () => { strip.draggable = true; }; }   // moving a slider must not drag the tile
  strip.ondragstart = e => { if (e.target !== strip || guest()) return e.preventDefault(); drag = t; e.dataTransfer.setData('text/x-tile', t.id); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => stage.classList.add('busy')); };
  strip.ondragend = () => { drag = null; stage.classList.remove('busy'); };
  el.ondragover = e => { if (drag && drag !== t) { e.preventDefault(); el.classList.add('drop'); } };
  el.ondragleave = () => el.classList.remove('drop');
  el.ondrop = e => {
    el.classList.remove('drop');
    if (!drag || drag === t) return;
    e.preventDefault(); e.stopPropagation();
    const a = tiles.indexOf(drag), b = tiles.indexOf(t);
    [tiles[a], tiles[b]] = [t, drag];                       // order changes, DOM does not: nothing reloads
    if (focus === t) focus = drag; else if (focus === drag) focus = t;
    changed();
  };
  name(t, t.label);
  return t;
}
let drag = null;
function name(t, s) {
  if (s) t.label = s;
  t.el.querySelector('b').textContent = t.label;
  t.el.setAttribute('aria-label', t.label);
}
function popup(url, w = 420, h = 720, x, y) {
  x ??= screenX + Math.max(0, outerWidth - w - 24); y ??= screenY + 70;      // over this window, not on another screen
  const p = window.open('', '_blank', `popup,width=${Math.round(w)},height=${Math.round(h)},left=${Math.round(x)},top=${Math.round(y)}`);
  if (p) { p.opener = null; p.location.replace(url); p.focus(); return; }
  toast('Your browser blocked the new window. Allow pop-ups for this site, or use a tab.', 'Open in a tab', () => { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click(); });
}
function say(t, text, link, own) {
  t.noteEl.hidden = !text; t.noteEl.textContent = text;
  if (text && link) { const a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Open the original'; t.noteEl.append(' ', a);
    if (own) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Play in its own window';
      b.onclick = () => { const q = t.el.getBoundingClientRect(); popup(link, Math.max(480, q.width), Math.max(320, q.height), screenX + q.left, screenY + q.top + outerHeight - innerHeight); };
      t.noteEl.append(b);
    }
  }
}
function add(text, restoring) {
  if (guest() && !restoring) { if (!speak(text)) return 0; toast('Sent to the host.'); return 1; }
  const bad = []; let n = 0, pending = 0;
  for (const part of text.split(/[\s,]+(?=\S)/).filter(s => s.trim())) {
    const info = parse(part);
    if (!info) continue;
    if (info.at && ytKey()) { fromChannel(info.at); n++; pending++; continue; }
    if (info.error) { bad.push(info.error); continue; }
    if (tiles.length >= MAX) { bad.push(`${MAX} streams is the limit.`); break; }
    const t = make(info);
    tiles.push(t); stage.append(t.el); n++;
  }
  if (n > pending) { layout(); tiles.slice(-(n - pending)).forEach(mount); if (!restoring) changed(); }
  if (bad.length) toast(bad[0]);
  return n;
}
function remove(t) {
  if (locked()) return;
  const i = tiles.indexOf(t), was = focus === t;
  t.run++; clearTimeout(t.timer); t.api?.stop?.(); t.api = null; t.el.remove(); tiles.splice(i, 1);
  if (was) focus = tiles.length > 1 ? tiles[Math.min(i, tiles.length - 1)] : null;
  if (tiles.length < 2) focus = null;
  changed();
  toast(`Removed ${t.label}.`, 'Undo', () => {
    if (guest() || tiles.length >= MAX) return;
    t.playing = false; tiles.splice(i, 0, t); stage.append(t.el); if (was && tiles.length > 1) focus = t; layout(); mount(t); changed();
  });
}
function setFocus(t) {
  if (tiles.length < 2) t = null;
  focus = t;
  changed();
}

/* ---------- Layout ---------- */
// Every tile is a 16:9 picture with a bar of controls above it. Largest ones that fit n items in w × h
function pack(n, w, h) {
  let best = { tw: 0 };
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c), tw = Math.min((w - GAP * (c - 1)) / c, ((h - GAP * (r - 1)) / r - BAR) * 16 / 9);
    if (tw > best.tw) best = { tw, th: tw * 9 / 16 + BAR, c, r };
  }
  return best;
}
function place(n, x, y, w, h) {
  const { tw, th, c, r } = pack(n, w, h), out = [], top = y + (h - r * th - GAP * (r - 1)) / 2;
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / c), inRow = row === r - 1 ? n - c * (r - 1) : c;
    const left = x + (w - inRow * tw - GAP * (inRow - 1)) / 2;
    out.push([left + (i % c) * (tw + GAP), top + row * (th + GAP), tw, th]);
  }
  return out;
}
// rail: share of the width for the small streams, or null to size the stack exactly as tall as the large stream
function arrange(n, big, W, H, side, rail) {
  const PX = W < 700 ? 8 : 12, PB = W < 700 ? 8 : 12;       // breathing room; the top row already gives some above
  W -= PX * 2; H -= PB;
  const out = (rects, grip) => ({ rects: rects.map(([x, y, w, h]) => [x + PX, y, w, h]), grip: grip == null ? null : grip + PX });
  if (n < 2) return out(n ? place(1, 0, 0, W, H) : []);
  if (big < 0) return out(place(n, 0, 0, W, H));
  let main, rest, grip = null;
  if (W < H * 1.1) {                                        // portrait: large on top, the rest below
    const mh = Math.min(W * 9 / 16 + BAR, H * .7), mw = (mh - BAR) * 16 / 9;
    main = [(W - mw) / 2, 0, mw, mh]; rest = place(n - 1, 0, mh + GAP, W, H - mh - GAP);
  } else {
    const m = n - 1; let mw, mh, rw, col = m > 5 ? 2 : 1, rows = Math.ceil(m / col);
    if (rail == null && m > 1) {                            // height h satisfies: main 16:9 + gap + stack of the same height = width
      const share = h => ((h - GAP * (rows - 1)) / rows - BAR) * 16 / 9 * col + GAP * (col - 1);
      mh = Math.min(H, (W - GAP * col + 16 / 9 * (BAR + col * (GAP * (rows - 1) / rows + BAR))) / (16 / 9 * (1 + col / rows)));
      mw = (mh - BAR) * 16 / 9; rw = share(mh);
    } else {
      const p = pack(m, W * (rail ?? .24), H); rw = p.c * p.tw + GAP * (p.c - 1);
      mh = Math.min(H, (W - rw - GAP) * 9 / 16 + BAR); mw = (mh - BAR) * 16 / 9;
    }
    const x0 = (W - mw - GAP - rw) / 2, right = side === 'right', y = (H - mh) / 2;
    main = [right ? x0 : x0 + rw + GAP, y, mw, mh];
    rest = place(m, right ? x0 + mw + GAP : x0, 0, rw + .01, H);
    grip = right ? x0 + mw + GAP / 2 : x0 + rw + GAP / 2;
  }
  rest.splice(big, 0, main);
  return out(rest, grip);
}
const calm = matchMedia('(prefers-reduced-motion:reduce)');
let base = null, baseN = 0, settle;
// hold = the stage is still being resized: only scale for now, resize the players once it stops
function layout(animate, hold) {
  clearTimeout(settle);
  if (hold && base) settle = setTimeout(layout, 250);
  const W = stage.clientWidth, H = stage.clientHeight;
  const { rects, grip } = arrange(tiles.length, focus ? tiles.indexOf(focus) : -1, W, H, opt.side, opt.rail);
  if (tiles.length && (!hold || !base || baseN !== tiles.length)) {
    const [, , w, h] = arrange(tiles.length, 0, W, H, opt.side, opt.rail).rects[0], bw = Math.min(w, (h - BAR) * 16 / 9);
    base = [bw, bw * 9 / 16]; baseN = tiles.length;
  }
  tiles.forEach((t, i) => {
    const r = rects[i].map(Math.round), [x, y, w, h] = r, o = t.r, s = t.el.style;
    // The player gets the size of its tile, so its own buttons keep their normal size. Players also choose quality by size, so a small one is given
    // more pixels per point, like a sharp phone screen: as many pixels as the large one has (zoom up, then scale down)
    const tw = t.kind.startsWith('tw'), ph = h - BAR, [mw, mh] = tw ? [400, 300] : [200, 200];   // smallest sizes Twitch and YouTube allow
    const up = Math.max(1, mw / w, mh / ph), [fw, fh] = hold && t.size ? t.size : [Math.round(w * up), Math.round(ph * up)];
    const aim = +opt.quality ? +opt.quality / fh / (window.devicePixelRatio || 1) : Math.max(1, base[0] / fw);   // a chosen quality asks for that many lines of pixels
    const z = tw ? 1 : +Math.max(.3, Math.min(10, lowered(t) ? Math.min(1, aim) : aim)).toFixed(3), id = [...r, fw, fh, z].join();
    if (t.at === id) return;
    t.at = id; t.size = [fw, fh];
    t.covered = Date.now();                                  // Twitch can lose sight of a player for an instant while it moves: start it again
    s.left = x + 'px'; s.top = y + 'px'; s.width = w + 'px'; s.height = h + 'px';
    const k = Math.min(w / fw, ph / fh), dx = (w - fw * k) / 2, dy = BAR + (ph - fh * k) / 2, f = t.fit.style;
    f.width = fw + 'px'; f.height = fh + 'px';
    if (tw) { f.zoom = k; f.left = dx / k + 'px'; f.top = dy / k + 'px'; }   // Twitch pauses players shrunk by a transform, but accepts zoom
    else { f.zoom = z; f.transform = `translate(${dx / z}px,${dy / z}px) scale(${Math.abs(k / z - 1) < .005 ? 1 : k / z})`; }
    t.el.classList.toggle('wide', w >= 760); t.el.classList.toggle('mid', w < 620); t.el.classList.toggle('slim', w < 480); t.el.classList.toggle('tiny', w < 330);
    // One resize, then a GPU-only slide from the old place
    if (animate && !tiles.some(t => t.kind.startsWith('tw')) && o && o.join() !== r.join() && !calm.matches) t.el.animate([{ transform: `translate(${o[0] - x}px,${o[1] - y}px) scale(${o[2] / w},${o[3] / h})` }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    t.r = r;
  });
  const g = $('grip'); g.hidden = grip == null;
  if (grip != null) { g.style.left = Math.round(grip) - 4 + 'px'; g.style.top = '0'; g.style.bottom = '0'; }
}
function paint() {
  for (const t of tiles) {
    const lab = (b, s) => { b.title = s; b.setAttribute('aria-label', `${s}: ${t.label}`); };
    lab(t.k.mute, t.kind === 'kick' ? (t.muted ? 'Unmute (reloads)' : 'Mute (reloads)') : t.muted ? 'Unmute' : 'Mute');
    lab(t.k.big, t === focus ? 'Back to grid' : 'Make large');
    lab(t.k.re, 'Reload'); lab(t.k.del, 'Remove'); lab(t.range, 'Volume');
    t.k.mute.firstChild.innerHTML = t.muted ? I.off : I.on;
    t.k.big.firstChild.innerHTML = t === focus ? I.grid : I.big;
    t.k.mute.hidden = t.range.hidden = !t.api; if (t.kind === 'kick') t.k.mute.hidden = false;
    t.k.big.hidden = tiles.length < 2;
    t.el.querySelector('.strip').title = tiles.length > 1 && !(t === focus) ? 'Click to make large, drag to swap' : '';
  }
  $('empty').hidden = tiles.length > 0;
  { const m = tiles.some(t => !t.muted), b = $('bMute'); icon(b, m ? 'off' : 'on'); b.lastChild.textContent = m ? 'Mute all' : 'Unmute all'; }
  const few = tiles.length < 2;
  icon($('bView'), focus ? 'grid' : 'focus', focus ? 'All the same size (G)' : 'One large, the rest beside it (1 to 9)');
  $('bView').hidden = $('bLine').hidden = few; $('bSide').hidden = few || !focus;
  $('bChat').setAttribute('aria-pressed', opt.chat); $('bChat').querySelector('.badge')?.remove();
  if (unread && !opt.chat) { const n = document.createElement('span'); n.className = 'badge'; n.textContent = unread; $('bChat').append(n); }
  $('bHost').querySelector('.t').textContent = net ? 'Session' : 'Watch together'; $('bHost').setAttribute('aria-pressed', !!net);
  document.body.classList.toggle('guest', guest()); document.body.classList.toggle('tw', tiles.some(t => t.kind.startsWith('tw'))); document.body.classList.toggle('home', !tiles.length);
  $('url').placeholder = guest() ? 'Suggest a link to the host' : 'Add a link'; $('hUrl').placeholder = guest() ? 'Suggest a link to the host' : 'Paste a YouTube or Twitch link';
  $('oSolo').checked = opt.solo; $('oEdge').checked = opt.edge; $('oSmall').value = opt.small; $('oQual').value = opt.quality; $('oStats').checked = opt.stats; $('deco').hidden = !opt.stats;
}
// One tab per stream. A chat loads when first opened and then stays loaded, so switching tabs keeps your draft
const rooms = new Map(); let tab = null, tabFor = null;
function room(t) {
  if (t.kind === 'tw') return { src: `https://www.twitch.tv/embed/${t.ref}/chat?darkpopout&parent=${HOST}`, pop: `https://www.twitch.tv/popout/${t.ref}/chat?popout=`, site: 'https://www.twitch.tv/login' };
  if (t.kind === 'kick') return { pop: `https://kick.com/popout/${t.ref}/chat`, site: 'https://kick.com' };
  if (t.room) return { src: `https://www.youtube.com/live_chat?v=${t.room}&embed_domain=${HOST}&dark_theme=1`, pop: `https://www.youtube.com/live_chat?is_popout=1&v=${t.room}`, site: 'https://www.youtube.com' };
  return null;
}
let shownTab = null;
function arrows() {                                         // only scroll the row of tabs, never switch chat
  const r = $('tabs'), more = r.scrollWidth - r.clientWidth, end = r.scrollLeft >= more - 2;
  $('tPrev').hidden = $('tNext').hidden = r.scrollWidth <= r.clientWidth + ($('tPrev').hidden ? 0 : 60);
  $('tPrev').disabled = r.scrollLeft <= 2; $('tNext').disabled = end;
}
$('tabs').onscroll = arrows;
$('tabs').onwheel = e => { if (!e.deltaX && e.deltaY) { e.preventDefault(); $('tabs').scrollLeft += e.deltaY; } };
for (const [id, d] of [['tPrev', -1], ['tNext', 1]]) $(id).onclick = () => $('tabs').scrollBy({ left: d * $('tabs').clientWidth * .75, behavior: calm.matches ? 'auto' : 'smooth' });
new ResizeObserver(arrows).observe($('chat'));
$('cWhy').onclick = () => { const h = $('cHelp'); h.hidden = !h.hidden; $('cWhy').setAttribute('aria-expanded', !h.hidden); };
const beside = new Set();                                   // chats on screen when several are shown
const SPLIT = 4, onScreen = t => opt.chat && (opt.split ? beside.has(t) : tab === t);
function bring(t) {                                         // put a chat on screen
  tab = t;
  if (opt.split) { beside.delete(t); beside.add(t); while (beside.size > SPLIT) beside.delete(beside.values().next().value); }
}
function roomFor(t) {
  const { src } = room(t), el = document.createElement('section'), h = document.createElement('header'), b = document.createElement('b');
  el.className = 'room'; h.append(b);
  for (const [i, label, f] of [['out', 'Pop out', () => popChat(t)], ['x', 'Hide this chat', () => { if (beside.size > 1) { beside.delete(t); if (tab === t) tab = [...beside].pop(); chat(); } }]]) {
    const x = document.createElement('button'); x.type = 'button'; icon(x, i, label); x.onclick = f; h.append(x);
  }
  el.append(h);
  const c = document.createElement(src ? 'iframe' : 'p');
  if (src) { c.title = 'Chat: ' + t.label; c.src = src; } else c.textContent = 'Kick chat opens in its own window. Use Pop out.';
  el.append(c); return el;
}
function chat() {
  const all = opt.chat ? [...(net ? [SES] : []), ...tiles.filter(room)] : [], big = focus || tiles[0];
  for (const t of beside) if (opt.chat && !all.includes(t)) beside.delete(t);
  if (big !== tabFor && tab !== SES && all.includes(big)) { tabFor = big; if (!opt.split) tab = big; }   // follows the large stream until you pick another tab
  if (!all.includes(tab)) tab = [...beside].pop() || all[0] || null;
  if (opt.split && tab && !beside.size) for (const t of [tab, ...all.filter(t => t !== tab)].slice(0, 3)) beside.add(t);
  if (opt.split && tab && !beside.has(tab)) tab = [...beside].pop();
  const shown = all.filter(onScreen), split = opt.split && all.length > 1;
  for (const [t, el] of rooms) if (!all.includes(t)) { el.remove(); rooms.delete(t); }
  $('chat').hidden = !tab;
  $('chat').classList.toggle('split', split); $('chat').classList.toggle('two', split && shown.length > 2);
  $('cSplit').hidden = all.length < 2; $('cSplit').setAttribute('aria-pressed', split);
  const row = $('tabs'), at = row.scrollLeft;
  row.replaceChildren(...all.map(t => {
    const b = document.createElement('button'), on = shown.includes(t); b.type = 'button'; b.setAttribute('role', 'tab');
    b.title = t === SES ? 'Session' + (unread && !on ? ` (${unread})` : '') : t.label;
    // titles often start with a red dot, which says nothing here
    b.textContent = b.title.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+(?=\S)/u, '');
    b.setAttribute('aria-selected', on);
    b.onclick = () => {
      if (split && on && beside.size > 1) { beside.delete(t); if (tab === t) tab = [...beside].pop(); }   // with several chats, a tab switches its chat on and off
      else if (!(split && on)) bring(t);
      chat();
    };
    return b;
  }));
  row.scrollLeft = at;
  if (tab !== shownTab) { shownTab = tab; const b = row.children[all.indexOf(tab)]; if (b) row.scrollLeft = Math.max(0, b.offsetLeft - row.offsetLeft - (row.clientWidth - b.offsetWidth) / 2); }
  arrows();
  if (shown.includes(SES)) unread = 0;
  for (const t of shown) if (t !== SES && !rooms.has(t)) { const el = roomFor(t); $('rooms').append(el); rooms.set(t, el); }
  const place = (el, t) => { const i = shown.indexOf(t); el.hidden = i < 0; el.style.order = i; el.style.gridColumn = split && shown.length === 3 && i === 2 ? '1 / -1' : ''; };
  place($('ses'), SES);
  for (const [t, el] of rooms) { place(el, t); el.querySelector('header b').textContent = t.label; }
  $('talk').hidden = shown.every(t => t === SES);
  if (shown.includes(SES)) { const l = $('sLog'); l.scrollTop = l.scrollHeight; }
}
$('cSplit').onclick = () => { opt.split = !opt.split; beside.clear(); changed(); };
function popChat(t) { const r = t && t !== SES && room(t); r ? popup(r.pop) : toast('This chat is not available any more.'); }
$('cPop').onclick = () => popChat(tab);
$('cIn').onclick = () => tab && popup(room(tab).site, 1000, 760);
$('cRe').onclick = () => { rooms.get(tab)?.remove(); rooms.delete(tab); chat(); };
function changed() {
  mix();
  sizes(); chat(); layout(true); paint(); tiles.forEach(quality);
  lineShow();
  const h = guest() ? '#join=' + net.code : hash(); mine = h; history.replaceState(null, '', h || location.pathname + location.search);
  if (tiles.length && !guest()) store.set('last', h);
  if (net?.role === 'host') publish(true);
  store.set('opt', opt);
}

/* ---------- Line up streams of the same event ----------
   Every position is turned into a clock time: "what is on screen now happened at ...". Twitch recordings know when they began, and a
   YouTube live is measured from its live edge. All chosen streams are then kept on the same clock time. Streamers' own delays differ by a
   few seconds and nobody publishes them, so the last bit is a trim that a person sets by watching one shared moment. */
let lineup = null;                                          // { e: clock time at `at`, at, still, ref }
const picked = new Set(), clockNow = () => Date.now() / 1000;
const eventNow = () => lineup.still ? lineup.e : lineup.e + (Date.now() - lineup.at) / 1000;
const canLine = t => t.playing && t.api?.where && t.api.paused;
const liveClock = t => clockNow() - (t.lag || 5);           // Twitch live has no position, only a delay
function epoch(t) {                                         // clock time of position 0
  const w = t.api.where();
  if (t.kind === 'tw') return t.cast.t0 / 1000;
  if (t.isLive) return Math.min(...tiles.filter(o => o.isLive && o.zero != null && work(o) === work(t)).map(o => o.zero));   // the same live opened twice shares one clock
  return null;
}
const work = t => t.kind.startsWith('yt') ? 'yt:' + (t.kind === 'yt' ? t.ref : t.room || t.sid) : t.kind + ':' + t.ref;   // which video this is
const lead = t => Math.min(t.best || 4, 20);                // how close to the live edge this player usually gets
const edge = t => t.isLive && t.kind !== 'tw' ? epoch(t) + t.api.where().end - lead(t) : t.kind === 'tw' ? clockNow() - 45 : Infinity;
async function lineStart(taped0) {
  const list = tiles.filter(t => picked.has(t) && canLine(t));
  if (list.length < 2) return toast('Pick at least two streams that are playing.');
  const near = list.filter(t => t.kind === 'tw' && !t.past);
  const shown = t => t.kind === 'tw' && !t.past ? liveClock(t) : t.isLive ? epoch(t) + t.api.where().pos : Infinity;
  // One Twitch live can stay live if it is the slowest, because the others can wait for it. Otherwise Twitch needs its recordings
  let ref = taped0 !== true && near.length === 1 && list.every(t => t === near[0] || Math.max(shown(t), edge(t)) >= shown(near[0]) - 1) ? near[0] : null;
  if (!ref) for (const t of near) if (!await ready(t)) { picked.delete(t); lineShow(); if (picked.size < 2) return; }
  const set = tiles.filter(t => picked.has(t) && canLine(t)); if (set.length < 2) return;
  const taped = !ref && set.some(t => t.kind === 'tw' && !t.past);
  // Everyone joins the stream that is furthest ahead, as far as the others can follow
  const trimOf = t => t.isLive || t.kind === 'tw' ? t.trim || 0 : 0, clocks = set.map(t => shown(t) - trimOf(t)).filter(isFinite);
  if (ref?.trim) { for (const t of set) if (t !== ref) t.trim = +((t.trim || 0) - ref.trim).toFixed(2); ref.trim = 0; }
  const e = ref ? liveClock(ref) : clocks.length ? Math.min(taped ? clockNow() - 100 : clockNow(), Math.max(...clocks), ...set.map(t => edge(t) - trimOf(t))) : clockNow();
  const starts = new Map();                                 // copies of one video follow the copy that is furthest
  for (const t of set) if (!t.isLive && t.kind !== 'tw') starts.set(work(t), Math.min(starts.get(work(t)) ?? Infinity, e - t.api.where().pos));
  let jumped = false;
  for (const t of set) {
    t.epoch = t === ref ? null : epoch(t) ?? starts.get(work(t));    // different plain videos have no shared clock: they start from where they are now
    t.trim ||= 0; if (!t.isLive && t.kind !== 'tw') t.trim = 0; t.rewound = true; t.fast = false; t.hold = 0; t.fixes = 0; t.lined = true;
    if (t.kind === 'tw' && t !== ref && !t.past) { t.api.seek(e + t.trim - t.epoch); t.hold = Date.now() + 6000; }
    if (t.api.paused()) t.api.play();
    if (t.isLive && t.kind !== 'tw' && shown(t) - t.trim < e - 1.5 && edge(t) - t.trim - e < 8) { t.api.live(); jumped = true; }   // the player's own jump to live lands closest
  }
  lineup = { e: isFinite(e) ? e : clockNow(), at: Date.now(), still: false, ref, grace: Date.now() + 3000 };
  if (jumped && !ref) lineSettle();
  if (taped) toast('Twitch can only wait for the others in its recording, so this group plays about a minute and a half behind live.');
  lineShow(); poke();
}
// After a jump to live, players land where they can. Wait for that, then hold everyone to the one that landed furthest back
function lineSettle() { lineup.settle = Date.now() + 3000; lineup.waited = 0; lineup.still = false; lineup.grace = Date.now() + 6000; }
function lineSettled(set) {
  const on = set.filter(t => t.isLive && t.kind !== 'tw');
  if (on.some(t => !t.api.moving()) && lineup.waited++ < 8) { lineup.settle = Date.now() + 700; return; }
  lineup.settle = 0; lineup.grace = Date.now() + 1500;
  const at = on.filter(t => t.api.moving()).map(t => (t.epoch = epoch(t)) + t.api.where().pos - t.trim);
  if (at.length) { lineup.e = Math.min(...at, ...set.filter(t => t.kind === 'tw').map(t => edge(t) - t.trim)); lineup.at = Date.now(); }
  for (const t of on) { t.hold = 0; t.nudge = null; t.rewound = false; const gap = t.api.where().end - t.api.where().pos; if (t.best == null || gap < t.best) t.best = Math.max(0, gap); }
  lineup.live = true; poke();
}
async function lineLive() {                                 // takes the whole group to live, together
  const set = tiles.filter(t => t.lined), tw = set.filter(t => t.kind === 'tw'), on = set.filter(t => t.isLive);
  if (!on.length) return;
  if (lineup.ref) return toast('These streams are already as live as they can be together.');
  if (tw.length === 1) {                                    // the others can wait for one Twitch live
    lineStop(); tw[0].api.live(); for (const t of on) if (t !== tw[0]) { relearn(t); t.api.live(); }
    const mine = lining = {};
    for (let i = 0; i < 40 && lining === mine && (tw[0].past || tw[0].lag == null || on.some(t => !t.api?.moving())); i++) { await new Promise(r => setTimeout(r, 250)); chase(tw[0]); }
    for (const t of on) if (t !== tw[0]) t.best = Math.max(0, t.api.gap?.() ?? 4);          // where YouTube really landed
    if (lining === mine && !lineup) { picked.clear(); set.forEach(t => picked.add(t)); await lineStart(); }
    return;
  }
  if (tw.length) { lineup.still = false; for (const t of set) if (t.api.paused()) t.api.play(); lineup.grace = Date.now() + 3000; return lineShift(1e6); }   // several Twitch streams: as close as their recordings allow
  for (const t of on) { t.nudge = null; t.api.live(); }
  lineSettle(); lineShow(); poke();
}
let lining = null;
function lineStop() { if (!lineup) return; lineup = null; heardNote = ''; for (const t of tiles) if (t.lined) { t.lined = false; t.off = null; if (t.nudge) { t.nudge = null; try { t.api.rate(1); } catch {} } } lineShow(); }
function lineShift(by) {                                    // moves every lined-up stream together
  let to = eventNow() + by;
  for (const t of tiles) if (t.lined && t.isLive && t.epoch != null) to = Math.min(to, (t.kind === 'tw' ? clockNow() - 45 : t.epoch + t.api.where().end - (t.best || 4)) - t.trim);
  if (lineup.ref) return toast(`${lineup.ref.label} is live on Twitch, so this group cannot move. Rewind it first, then line up again.`);
  lineup.e = to; lineup.at = Date.now(); lineup.settle = 0; lineup.live = false; for (const t of tiles) if (t.lined) { t.hold = 0; t.fixes = 0; t.nudge = null; } lineTick(); poke();
}
function linePause(still) {
  if (!lineup || lineup.still === still) return;
  lineup.e = eventNow(); lineup.at = Date.now(); lineup.settle = 0; lineup.live = false; lineup.still = still; lineup.grace = Date.now() + 1500;
  if (!still && lineup.ref) return lineStop();              // Twitch live cannot resume where it paused without its recording
  for (const t of tiles) if (t.lined) { try { still ? t.api.pause() : t.api.play(); } catch {} t.hold = 0; } poke();
}
function lineTick() {
  if (!lineup) return;
  const set = tiles.filter(t => t.lined);
  if (guest() || set.length < 2) return lineStop();
  if (lineup.settle) { if (Date.now() > lineup.settle) lineSettled(set); return; }
  if (lineup.ref && !lineup.still) { const c = liveClock(lineup.ref); if (Math.abs(c - eventNow()) > .7) { lineup.e = c; lineup.at = Date.now(); } }
  for (const t of set) {
    if (t === lineup.ref || !canLine(t)) continue;
    try {
      if (t.isLive && t.kind !== 'tw') t.epoch = epoch(t);
      const still = t.api.paused(), to = eventNow() + t.trim - t.epoch;
      if (Date.now() > lineup.grace && still !== lineup.still) return linePause(still);        // paused or resumed in one player: all follow
      if (still) { if (lineup.still && Math.abs(t.api.where().pos - to) > .2 && Date.now() > t.hold) { t.hold = Date.now() + 1500; t.api.seek(to, true); } continue; }
      if (!lineup.still) steer(t, to);
    } catch {}
  }
}
setInterval(lineTick, 200);
function nudge(t, d) {
  if (lineup?.ref === t) { for (const o of tiles) if (o.lined && o !== t) o.trim = +(o.trim - d).toFixed(2); }
  else t.trim = +((t.trim || 0) + d).toFixed(2);
  for (const o of tiles) { o.fixes = 0; if (o.kind.startsWith('tw')) o.hold = 0; }
  if (lineup) lineShift0(); lineShow();
}
const lineShift0 = () => { if (!lineup.ref) { const live = lineup.live; lineShift(0); lineup.live = live; } };   // keeps everyone within what is already broadcast
function lineShow() {
  if ($('line').hidden) return;
  for (const t of picked) if (!tiles.includes(t)) picked.delete(t);
  $('lHint').textContent = lineup ? 'Watch for something both show, like a kill or a goal. If one stream shows it late, press + on it.' : 'Pick streams of the same event. Lives are matched by time, and copies of one video by position. Different videos have no clock, so first put each one at the same moment.';
  $('lEar').hidden = !lineup; $('lEar').disabled = !!hearing || !tiles.filter(t => t.lined).every(t => t.ears); $('lEar').title = $('lEar').disabled && !hearing ? 'Needs the companion extension (Settings, Sound)' : '';
  if (hearing || (lineup && heardNote)) lineHead();
  $('lGo').textContent = lineup ? 'Stop lining up' : 'Line up';
  $('lList').replaceChildren(...tiles.map(t => {
    const li = document.createElement('li'), l = document.createElement('label'), c = document.createElement('input'), n = document.createElement('span');
    c.type = 'checkbox'; c.checked = picked.has(t); c.disabled = !!lineup || !canLine(t); c.onchange = () => c.checked ? picked.add(t) : picked.delete(t);
    n.textContent = t.label; l.append(c, n); li.append(l);
    if (t.lined) {
      const b = (x, d) => { const e = document.createElement('button'); e.type = 'button'; e.textContent = x; e.setAttribute('aria-label', `${x} seconds: ${t.label}`); e.onclick = () => nudge(t, d); li.append(e); }, o = document.createElement('output');
      b('-1', -1); b('-0.2', -.2); o.textContent = (t.trim > 0 ? '+' : '') + (t.trim || 0).toFixed(Math.round((t.trim || 0) * 100) % 10 ? 2 : 1) + ' s'; li.append(o); b('+0.2', .2); b('+1', 1);
    }
    return li;
  }));
}
/* Matching by sound. The companion extension describes what each player is playing as loudness per pitch. If two streams share any sound
   (the casters of the same tournament, the game, a voice chat, music), sliding one description along the other makes the shared part add up
   at exactly one spot, while whatever only one of them has, like the streamer talking, cancels out. So nothing has to be separated first. */
const HEAR = 90, REACH = 45;                                // longest listen, and largest gap searched, in seconds
let hearing = null, heardNote = '';
addEventListener('message', e => {
  const m = e.data?.mvHeard; if (!m || !hearing || m.id !== hearing.id) return;
  const t = tiles.find(t => inner(t) === e.source), h = t && hearing.got.get(t); if (!h) return;
  if (m.error || !(m.data instanceof Float32Array) || m.bands !== 32 || h.parts.length > 200) h.error = String(m.error || 'no sound');
  else { h.parts.push(m.data); h.zero = m.zero; h.step = m.step; }
});
function whiten(h) {                                        // keep only how each pitch moves against the others
  const B = 32, W = 12, x = new Float32Array(h.parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of h.parts) { x.set(p, o); o += p.length; }
  const F = x.length / B, y = new Float32Array(x.length);
  for (let b = 0; b < B; b++) {
    let sum = 0, n = 0, e = 0;
    for (let i = 0; i < Math.min(W, F); i++) { sum += x[i * B + b]; n++; }
    for (let i = 0; i < F; i++) {
      if (i + W < F) { sum += x[(i + W) * B + b]; n++; } if (i - W - 1 >= 0) { sum -= x[(i - W - 1) * B + b]; n--; }
      const v = Math.max(-4, Math.min(4, x[i * B + b] - sum / n)); y[i * B + b] = v; e += v * v;
    }
    const k = e / F > 1e-4 ? 1 / Math.sqrt(e / F) : 0; for (let i = 0; i < F; i++) y[i * B + b] *= k;
  }
  for (let i = 0; i < F; i++) {                             // overall loudness is mostly the streamer's own voice: take it out
    let m = 0; for (let b = 0; b < B; b++) m += y[i * B + b]; m /= B; for (let b = 0; b < B; b++) y[i * B + b] -= m;
  }
  const Q = 4, G = Math.floor(F / Q), rough = new Float32Array(G * B);
  for (let i = 0; i < G * Q; i++) for (let b = 0, r = (i / Q | 0) * B; b < B; b++) rough[r + b] += y[i * B + b];
  return { y, F, rough: { y: rough, F: G }, Q, zero: h.zero, step: h.step };
}
function slide(a, b, lo, hi, least) {
  const out = [];
  for (let k = lo; k <= hi; k++) {                          // b frame i + k sounds like a frame i
    const from = Math.max(0, -k), to = Math.min(a.F, b.F - k); let s = 0;
    if (to - from < least) { out.push(null); continue; }
    for (let i = from * 32, j = (from + k) * 32, z = to * 32; i < z; i++, j++) s += a.y[i] * b.y[j];
    out.push(s / Math.sqrt((to - from) * 32));
  }
  return out;
}
const peak = list => list.reduce((at, v, i) => v != null && (at < 0 || v > list[at]) ? i : at, -1);
function compare(a, b) {                                    // how much later b plays the same sound than a, and how sure that is
  if (Math.abs(a.step - b.step) > .01) return { sure: 0, lead: 0 };
  const Q = a.Q, base = (b.zero - a.zero) / a.step, mid = -Math.round(base / Q), R = Math.round(REACH * 1000 / a.step / Q);
  const s = slide(a.rough, b.rough, mid - R, mid + R, 100), at = peak(s); if (at < 0) return { sure: 0, lead: 0 };
  const rest = s.filter((v, i) => v != null && Math.abs(i - at) > 12); if (rest.length < 50) return { sure: 0, lead: 0 };
  const mean = rest.reduce((x, y) => x + y, 0) / rest.length, dev = Math.sqrt(rest.reduce((x, y) => x + (y - mean) ** 2, 0) / rest.length) || 1, next = rest.reduce((x, y) => Math.max(x, y));
  const c = (mid - R + at) * Q, f = slide(a, b, c - 8, c + 8, 300), g = peak(f);
  const p = f[g - 1] ?? 0, q = f[g + 1] ?? 0, bend = p - 2 * f[g] + q, part = bend < 0 ? Math.max(-.5, Math.min(.5, .5 * (p - q) / bend)) : 0;
  return { late: (c - 8 + g + part + base) * a.step / 1000, sure: (s[at] - mean) / dev, lead: (s[at] - mean) / Math.max(1e-6, next - mean) };
}
const breathe = () => new Promise(r => setTimeout(r));
async function placeBySound(got, root) {                    // start from one stream, keep attaching whichever other one matches best with any already placed
  const ear = new Map(); for (const [t, h] of got) if (!h.error && h.parts.length > 5) { ear.set(t, whiten(h)); await breathe(); }
  const placed = new Map(); if (ear.size) placed.set(ear.has(root) ? root : [...ear.keys()][0], 0);
  const known = new Map();
  for (;;) {
    let best = null;
    for (const a of placed.keys()) for (const b of ear.keys()) if (!placed.has(b)) {
      const k = a.id + ':' + b.id; if (!known.has(k)) { known.set(k, compare(ear.get(a), ear.get(b))); await breathe(); }
      const m = known.get(k); if (m.sure > 8.5 && m.lead > 2.2 && (!best || m.sure > best.m.sure)) best = { a, b, m };   // unrelated streams stay under 5 and 1.6
    }
    if (!best) return placed;
    placed.set(best.b, placed.get(best.a) + best.m.late);
  }
}
async function matchSound() {
  const set = tiles.filter(t => t.lined); if (!lineup || hearing || set.length < 2) return;
  if (lineup.still) return toast('Resume the streams first.');
  if (!set.every(t => t.ears)) return toast('Every lined-up stream needs the companion extension. Reload the page if you just installed it.');
  const mine = lineup; heardNote = 'Waiting for the streams to settle…'; lineHead(); $('lEar').disabled = true;
  // Streams still catching up play faster or slower than normal, which would throw the comparison off
  for (let i = 0; i < 60 && lineup === mine && set.some(t => t !== mine.ref && (t.nudge || Math.abs(t.off ?? 9) > .6)); i++) await new Promise(r => setTimeout(r, 250));
  if (lineup !== mine) return; heardNote = '';
  const got = new Map(set.map(t => [t, { parts: [] }])), root = mine.ref || (focus && got.has(focus) ? focus : set[0]);
  hearing = { id: String(Math.random()), got, from: Date.now(), found: 1 };
  for (const t of set) whisper(t, { mvListen: { seconds: HEAR, id: hearing.id } });
  lineShow();
  let placed = new Map();
  for (const stopAt of [20, 32, 45, 60, 75, HEAR + 1]) {    // stop as soon as every stream is placed
    while (lineup === mine && !lineup.still && Date.now() - hearing.from < stopAt * 1000) { await new Promise(r => setTimeout(r, 250)); lineHead(); }
    if (lineup !== mine || lineup.still) break;
    placed = await placeBySound(got, root); hearing.found = placed.size;
    if (placed.size === set.length || [...got.values()].every(h => h.error)) break;
  }
  for (const t of set) whisper(t, { mvListen: { seconds: 0 } });
  const errors = [...got.values()].filter(h => h.error).length; hearing = null;
  if (lineup !== mine) return lineShow();
  if (placed.size > 1) {
    for (const [t, late] of placed) if (late) t.trim = Math.round(((t.trim || 0) + late) * 100) / 100;     // plays it late, so move it later
    for (const t of set) { t.fixes = 0; t.nudge = null; t.hold = 0; }
    // A Twitch live cannot wait for a stream that is further behind, so in that case everyone moves back using Twitch's recording
    if (lineup.ref && set.some(t => t !== lineup.ref && t.isLive && eventNow() + t.trim > t.epoch + t.api.where().end - (t.best || 4))) { lineStop(); await lineStart(true); if (!lineup) return; }
    else lineShift0();
  }
  const lost = set.filter(t => !placed.has(t));
  heardNote = placed.size < 2 ? (errors ? 'The players gave no sound to compare. Click inside each stream once, then try again.' : 'No shared sound found, so nothing was moved. Fine-tune by eye, or try again when the game or the casters are easier to hear.')
    : lost.length ? `Matched by sound, except ${lost.map(t => t.label).join(', ')}: no sound in common.` : 'Matched by sound.';
  poke(); lineShow();
}
const lineHead = () => { $('lHint').textContent = hearing ? `Listening for sound the streams share, like the game or the casters… ${Math.floor((Date.now() - hearing.from) / 1000)} s${hearing.found > 1 ? `, ${hearing.found} of ${hearing.got.size} matched` : ''}` : heardNote; };
$('lEar').onclick = matchSound;
$('bLine').onclick = () => { $('line').hidden = false; if (!lineup && picked.size < 2) tiles.filter(canLine).forEach(t => picked.add(t)); lineShow(); };
$('lNo').onclick = () => { $('line').hidden = true; };
{                                                           // drag the panel by its title
  const p = $('line'), h = p.querySelector('header'); let from = null;
  h.onpointerdown = e => { if (e.target.closest('button') || innerWidth < 900) return; const r = p.getBoundingClientRect(); from = [e.clientX - r.left, e.clientY - r.top]; h.setPointerCapture(e.pointerId); stage.classList.add('busy'); };
  h.onpointermove = e => { if (from) Object.assign(p.style, { right: 'auto', bottom: 'auto', left: Math.max(4, Math.min(innerWidth - p.offsetWidth - 4, e.clientX - from[0])) + 'px', top: Math.max(4, Math.min(innerHeight - 60, e.clientY - from[1])) + 'px' }); };
  h.onlostpointercapture = () => { from = null; stage.classList.remove('busy'); };
  addEventListener('resize', () => p.removeAttribute('style'));   // back to its corner, so it cannot end up off screen
}
$('lGo').onclick = () => lineup ? lineStop() : lineStart();

/* ---------- Sessions: watch together ----------
   The host's browser is the centre: it owns the list of streams and where each one is,
   and guests follow. Focus, layout, volume and quality never leave the viewer's own browser.
   With a rooms address in config.js, everything passes through that server and nobody sees anybody's IP address. Without one, browsers
   connect to each other directly, introduced by the public PeerJS service (PEER holds its options). */
const PEER = {};
const SES = { label: 'Session' }, ROOM = 30, KINDS = /^(yt|ytlist|ytlive|tw|twvod|twclip|kick|frame)$/;
let net = null, unread = 0;                                 // net = { role, code, name, peer, people, log, ... }
const guest = () => net?.role === 'guest';
const locked = () => guest() && (toast('Only the host can do that.'), true);
const tidy = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const note = m => m && typeof m === 'object' ? m.sys ? { sys: 1, x: tidy(m.x, 500) } : { n: tidy(m.n, 24), x: tidy(m.x, 500) } : null;
const notes = l => Array.isArray(l) ? l.slice(-100).map(note).filter(Boolean) : [];
const keep = v => { try { v ? sessionStorage.setItem('mv.host', JSON.stringify(v)) : sessionStorage.removeItem('mv.host'); } catch {} };
const peerLib = () => SET.rooms ? Promise.resolve() : lib('https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js', 'sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu');
// The rooms server, behind the few PeerJS calls used below
class Link {
  constructor(code, as) { this.code = code; this.as = as; this.f = {}; this.ends = new Map(); this.destroyed = false; setTimeout(() => this.dial()); }
  on(k, f) { this.f[k] = f; }
  say(k, x) { this.f[k]?.(x); }
  put(m) { if (this.w?.readyState === 1) this.w.send(JSON.stringify(m)); }
  dial() {
    if (this.destroyed) return;
    let w, ok = false, over = false;
    try { w = this.w = new WebSocket(SET.rooms.replace(/^http/, 'ws').replace(/\/+$/, '') + '/r/' + this.code); } catch { return this.say('error', { type: 'network' }); }
    w.onopen = () => this.put({ t: 'in', as: this.as, key: ME });
    w.onmessage = e => {
      if (this.w !== w || this.destroyed) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'ok') { ok = this.met = true; this.say('open'); }
      else if (m.t === 'taken') { over = true; this.say('error', { type: 'unavailable-id' }); }
      else if (m.t === '+') { const c = new End(this, m.id); this.ends.set(m.id, c); this.say('connection', c); }
      else if (m.t === '-') this.drop(m.id);
      else if (m.t === 'm') this.ends.get(m.f || 'host')?.say('data', m.d);
    };
    w.onclose = () => {
      if (this.w !== w || this.destroyed || over) return;
      for (const id of [...this.ends.keys()]) this.drop(id);
      if (this.as === 'host' && this.met) this.say('disconnected'); else if (!ok) this.say('error', { type: 'network' });
    };
  }
  drop(id) { const c = this.ends.get(id); if (c) { this.ends.delete(id); c.open = false; c.say('close'); } }
  connect() { const c = new End(this, 'host'); this.ends.set('host', c); setTimeout(() => c.say('open')); return c; }
  cast(d) { this.put({ t: 'm', to: '*', d }); }
  reconnect() { this.dial(); }
  destroy() { this.destroyed = true; try { this.w?.close(); } catch {} }
}
class End {
  constructor(link, peer) { this.link = link; this.peer = peer; this.open = true; this.f = {}; }
  on(k, f) { this.f[k] = f; }
  say(k, x) { this.f[k]?.(x); }
  send(d) { this.link.put(this.peer === 'host' ? { t: 'm', d } : { t: 'm', to: this.peer, d }); }
  admit() { this.link.put({ t: 'in', to: this.peer }); }
  close() { if (this.peer === 'host') this.link.destroy(); else this.link.put({ t: 'shut', to: this.peer }); }
}
const AGAIN = SET.rooms ? 500 : 1500;
const newCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

const ME = (() => { try { return sessionStorage['mv.me'] ||= newCode(); } catch { return newCode(); } })();   // this person, across reconnects
const print = async s => { try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('samecast ' + s)))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join(''); } catch { return s; } };
// ME is a secret that only the host is told. Everyone else sees its fingerprint MY, so nobody can pose as somebody else
let MY = ''; const known = print(ME).then(v => { MY = v; });
const byStay = list => list.filter(p => !p.h && p.id).sort((a, b) => a.j - b.j);                          // longest in the session first
const keepHost = n => keep({ code: n.code, name: n.name, log: n.log, since: n.since });
function begin(role, code, name, log = []) {
  if (net) close();
  net = { role, code, name, log, people: [], since: {}, conns: new Map(), sent: '', beat: 0, tries: 0, up: false };
  opt.chat = true; bring(SES);
  $('sLog').replaceChildren(); log.forEach(line);
  changed(); status(role === 'host' ? 'Opening the session…' : 'Joining…');
  return net;
}
function close() {                                          // leaves without telling anyone; the caller decides what to say
  const n = net; net = null; unread = 0;
  clearTimeout(n.retry); try { n.peer?.destroy(); } catch {}
  for (const t of tiles) { t.sync = null; if (t.nudge) { t.nudge = null; try { t.api.rate(1); } catch {} } }
  beside.delete(SES); if (tab === SES) tab = null;
}
function status(text) { $('ses').classList.remove('up'); $('sState').textContent = text; }

/* Host side */
// how: new = fresh session, crown = handed over, resume = same host reloaded, take = the host vanished
async function host(code, name, log, how = 'new', since = {}, said, crew) {
  if (!MY) await known;
  const n = begin('host', code, name, log), limit = { new: 20, crown: 20, resume: 6, take: 5 }[how];
  n.since = { ...since, [MY]: since[MY] || Date.now() };
  if (how !== 'take') keepHost(n);
  try { await peerLib(); } catch { if (net === n) { status('The connection service could not load. An ad blocker or your network may be stopping it.'); } return; }
  const start = () => {
    if (net !== n) return;
    const p = n.peer = SET.rooms ? new Link(code, 'host') : new Peer('samecast-' + code, PEER);
    p.on('open', () => { if (net !== n) return; const first = !n.up; n.up = true; n.tries = 0; keepHost(n); if (first && said) { tell({ sys: 1, x: said }); toast('You are the host now.'); } people(); });
    p.on('connection', c => greet(n, c));
    p.on('disconnected', () => { if (net === n && !p.destroyed) n.retry = setTimeout(() => { if (net === n && !p.destroyed) p.reconnect(); }, AGAIN * 2); });
    p.on('error', e => {
      if (net !== n || e.type === 'peer-unavailable') return;
      if (e.type === 'unavailable-id') {
        p.destroy(); clearTimeout(n.retry);
        if (++n.tries < (n.up ? 4 : limit)) n.retry = setTimeout(start, AGAIN);      // the previous holder is still letting go
        else { keep(null); join(code, name, n.log, true, n.since, crew); }          // someone else is the host by now
        return;
      }
      if (n.up) return;
      p.destroy(); clearTimeout(n.retry); n.retry = setTimeout(start, 4000);
      status('The session could not open yet. Trying again… If this stays, your network or an ad blocker may be stopping it.');
    });
  };
  start();
}
function greet(n, c) {
  let sent = [];
  let busy = false;
  c.on('data', async m => {
    if (net !== n || !m || typeof m !== 'object') return;
    const g = n.conns.get(c.peer);
    if (m.k === 'ping') { c.send({ k: 'pong', t: m.t, h: Date.now() }); return; }
    if (m.k === 'hello' && !g && !busy) {
      busy = true;
      if (n.conns.size >= ROOM) { c.send({ k: 'bye', why: 'This session is full.' }); return; }
      const id = /^[a-z0-9]{12}$/.test(m.id) && m.id !== ME ? await print(m.id) : c.peer;
      if (net !== n || c.open === false) return;
      for (const [k, g] of n.conns) if (g.id === id) { n.conns.delete(k); g.c.close(); }   // the same person, reconnecting
      if (!m.again || !n.since[id]) n.since[id] = Date.now();
      n.conns.set(c.peer, { c, id, name: tidy(m.name, 24) || 'Guest' }); c.admit?.(); keepHost(n);
      c.send({ k: 'log', log: n.log.slice(-100) }); c.send(state());
      if (!m.again) tell({ sys: 1, x: `${n.conns.get(c.peer).name} joined.` });
      people();
    } else if (g && m.k === 'chat') {
      const now = Date.now(), x = tidy(m.x, 500);
      sent = sent.filter(t => now - t < 5000);
      if (x && sent.length < 8) { sent.push(now); tell({ n: g.name, x }); }   // stops floods, not quick typists
    }
  });
  const gone = () => { const g = n.conns.get(c.peer); if (net === n && g?.c === c) { n.conns.delete(c.peer); people(); if (!n.passing) setTimeout(() => { if (net === n && ![...n.conns.values()].some(x => x.id === g.id)) tell({ sys: 1, x: `${g.name} left.` }); }, 5000); } };
  c.on('close', gone); c.on('error', gone);
}
const all = m => { if (net.peer?.cast) return net.peer.cast(m); for (const g of net.conns.values()) try { g.c.send(m); } catch {} };
function tell(m) { net.log.push(m); net.log = net.log.slice(-200); line(m); all({ k: 'chat', m }); keepHost(net); }
function people() {
  const n = net;
  if (n.role === 'host') {
    n.people = [{ n: n.name, h: 1, id: MY, j: n.since[MY] }, ...[...n.conns].map(([peer, g]) => ({ peer, id: g.id, n: g.name, j: n.since[g.id] })).sort((a, b) => a.j - b.j)];
    all({ k: 'people', people: n.people.map(({ n, h, id, j }) => ({ n, h, id, j })) });
    if (n.up) status(/^(localhost|127\.|\[::1)/.test(location.hostname) || location.protocol === 'file:'
      ? 'You are the host. The site is only on this computer for now, so invite links will not work for others until you put it online.'
      : 'You are the host. Share the invite link to let people in.');
  }
  $('sPeople').replaceChildren(...n.people.map(p => {
    const li = document.createElement('li'), a = document.createElement('span');
    a.textContent = p.n; li.append(face(li, p.n), a);
    if (p.h) { const h = document.createElement('small'); h.textContent = 'Host'; li.append(h); }
    if (n.role === 'host' && p.peer) {
      const b = (text, f) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.setAttribute('aria-label', `${text}: ${p.n}`); x.onclick = f; li.append(x); };
      b('Make host', () => pass(p.peer));
      b('Remove', () => { const g = n.conns.get(p.peer); if (!g) return; g.c.send({ k: 'bye', why: 'The host removed you from the session.' }); setTimeout(() => g.c.close(), 300); });
    }
    return li;
  }));
  $('ses').classList.toggle('up', n.up && !/only on this computer/.test($('sState').textContent));
  $('sEnd').textContent = n.role === 'host' ? 'End for everyone' : 'Leave session';
  $('sGo').hidden = !(n.role === 'host' && n.conns.size);
}
// Where a stream is, in terms every viewer's player can follow
function whereIs(t) {
  const a = t.api;
  try {
    if (!t.playing || !a?.paused) return null;
    const p = a.paused();
    if (!a.where) return { m: 'free', p };
    const w = a.where(), tw = t.kind === 'tw';
    if (t.isLive && !p && !(tw ? t.past || t.halt : t.rewound)) return { m: 'live', p, cast: t.cast, pos: tw ? null : w.pos, end: tw ? null : w.end, back: tw ? null : w.end - w.pos, lag: tw ? t.lag : null };
    return { m: 'at', p, pos: tw && !t.cast ? null : w.pos, back: t.isLive && !tw ? w.end - w.pos : null, end: t.isLive && !tw ? w.end : null, past: !!t.past, cast: t.cast, r: t.isLive ? null : a.speed?.() };
  } catch { return null; }
}
const state = () => ({ k: 'state', at: Date.now(), tiles: tiles.map(t => ({ i: t.sid, u: t.url, s: whereIs(t) })) });
const poke = () => { if (net?.role === 'host') [0, 60, 250].forEach(ms => setTimeout(() => net?.role === 'host' && publish(true), ms)); };
function publish(now) {                                     // sends at once when something changed, otherwise every 2 seconds
  const n = net, at = Date.now(), m = state();
  const same = !now && n.last && n.last.m.tiles.length === m.tiles.length && m.tiles.every((x, i) => {
    const y = n.last.m.tiles[i], a = x.s, b = y.s;
    if (x.i !== y.i || !a !== !b) return false;
    return !a || a.m === b.m && a.p === b.p && a.r === b.r && !!a.cast === !!b.cast && (a.m !== 'at' || a.pos == null || b.pos == null || Math.abs(a.pos - b.pos - (b.p ? 0 : (at - n.last.at) / 1000)) < .3);
  });
  if (same && at - n.last.at < 2000) return;
  n.last = { m, at }; all(m);
}
function pass(id, leave) {                                         // the chosen guest takes over the same code, so the invite link stays valid
  const n = net, g = n.conns.get(id);
  if (!g || n.passing) return;
  n.passing = true;
  tell({ sys: 1, x: `${leave ? n.name + ' left. ' : ''}${g.name} is now the host.` });
  if (leave) delete n.since[MY];
  publish(true); g.c.send({ k: 'crown', log: n.log.slice(-100), since: n.since });
  status(`Handing over to ${g.name}…`);
  setTimeout(() => { if (net !== n) return; keep(null); if (leave) { close(); changed(); return; } const { code, name, log } = n; join(code, name, log, true, n.since); }, 700);
}

/* Guest side */
async function join(code, name, log, again, since, crew) {
  if (!MY) await known;
  const n = begin('guest', code, name, log);
  if (since) { n.met = true; n.since = since; }
  if (crew) n.people = crew;
  try { await peerLib(); } catch { if (net === n) status('The connection service could not load. An ad blocker or your network may be stopping it.'); return; }
  const gone = () => Date.now() - n.lost;
  n.lost = Date.now();
  const retry = () => {
    if (net !== n) return;
    clearTimeout(n.retry); n.up = false;
    // The host is gone without handing over: whoever has been here the longest takes the session, then the next one if they do not
    const line = byStay(n.people), rank = n.people.length ? line.findIndex(p => p.id === MY) : 5;
    if (n.met && rank >= 0 && gone() > 9000 + rank * 9000) {
      const old = n.people.find(p => p.h)?.n;
      host(code, name, n.log, 'take', n.people.length ? Object.fromEntries(line.map(p => [p.id, p.j])) : n.since, `${old || 'The host'} dropped out. ${name} is now the host.`, n.people);
      return;
    }
    if (gone() > 180000) { status('The host is gone. Leave the session, or keep watching on your own.'); return; }
    status(n.met ? 'Connection to the host lost. Trying again…' : 'Waiting for the host…');
    n.retry = setTimeout(dial, 2000);
  };
  const dial = () => {
    if (net !== n) return;
    const last = n.peer; n.peer = null; try { last?.destroy(); } catch {}   // detach first, or closing it would count as a new drop
    const p = n.peer = SET.rooms ? new Link(code, 'guest') : new Peer(PEER), old = () => net !== n || n.peer !== p;
    n.heard = Date.now();
    p.on('open', () => {
      if (old()) return;
      const c = n.conn = p.connect('samecast-' + code, { reliable: true, serialization: 'json' });
      c.on('open', () => { if (old()) return; c.send({ k: 'hello', id: ME, name, again: !!(n.met || again) }); n.rtt = Infinity; for (let i = 0; i < 6; i++) setTimeout(() => ping(n), i * 150); });
      c.on('data', m => { if (!old() && m && typeof m === 'object') { n.heard = n.lost = Date.now(); hear(n, m); } });
      c.on('close', () => { if (!old()) retry(); });
    });
    p.on('error', () => { if (!old()) retry(); });
  };
  n.redial = retry; dial();
}
const ping = n => { try { if (net === n && n.conn?.open) n.conn.send({ k: 'ping', t: performance.now() }); } catch {} };
function hear(n, m) {
  if (m.k === 'pong') {                                     // the quickest round trip gives the best estimate of the clock difference
    const rtt = performance.now() - m.t;
    if (rtt <= n.rtt * 1.05 + 1) { n.rtt = Math.min(n.rtt, rtt); n.skew = m.h + rtt / 2 - Date.now(); }
    return;
  }
  if (!n.up) { clearTimeout(n.retry); n.up = n.met = true; status('You are a guest. The host picks the streams and controls pause and live. Your view, sound and quality are yours.'); }
  if (m.k === 'state' && Array.isArray(m.tiles)) mirror(m.tiles, typeof m.at === 'number' && n.skew != null ? Math.min(Date.now(), m.at - n.skew) : Date.now());
  else if (m.k === 'people' && Array.isArray(m.people)) { n.people = m.people.slice(0, ROOM + 1).map(p => ({ n: tidy(p?.n, 24), h: !!p?.h, id: tidy(p?.id, 40), j: +p?.j || 0 })); people(); }
  else if (m.k === 'log' && Array.isArray(m.log)) { n.log = notes(m.log); $('sLog').replaceChildren(); n.log.forEach(line); }
  else if (m.k === 'chat' && note(m.m)) { const x = note(m.m); n.log = [...n.log, x].slice(-200); line(x, true); }
  else if (m.k === 'crown') { const { code, name } = n; host(code, name, m.log ? notes(m.log) : n.log, 'crown', Object.fromEntries(Object.entries(m.since && typeof m.since === 'object' ? m.since : {}).filter(([k, v]) => k.length < 41 && typeof v === 'number').slice(0, 200))); toast('You are the host now.'); }
  else if (m.k === 'bye') { close(); changed(); toast(tidy(m.why, 100)); }
}
const trusted = new Set(), asked = new Set();
function mirror(list, got) {                                     // same streams and order as the host, without touching what already plays
  const next = [], fresh = [];
  for (const x of list.slice(0, MAX)) {
    if (!x || typeof x.i !== 'string' || typeof x.u !== 'string') continue;
    let t = tiles.find(t => t.sid === x.i);
    if (!t) {
      const info = parse(x.u.replace(/\s/g, ''));
      if (!info || info.error || !(KINDS.test(info.kind) || info.kind === 'file')) continue;
      if (info.kind === 'file' && !trusted.has(new URL(info.url).host)) {   // a file can come from any server, which would see this person's address
        const h = new URL(info.url).host;
        if (!asked.has(h)) { asked.add(h); toast(`The host added a video file from ${h}. Playing it shows that site your IP address.`, 'Play it', () => trusted.add(h)); }
        continue;
      }
      t = make(info); t.sid = x.i; fresh.push(t);
    }
    next.push(t);
    const s = x.s, num = v => typeof v === 'number' && isFinite(v) ? v : null;
    t.sync = s && typeof s === 'object' ? {
      m: s.m, p: !!s.p, pos: num(s.pos), back: num(s.back), past: !!s.past, r: num(s.r), end: num(s.end), lag: num(s.lag), got,
      cast: s.cast && /^\d+$/.test(s.cast.id) && num(s.cast.t0) ? { id: String(s.cast.id), t0: s.cast.t0 } : null
    } : null;
  }
  const same = next.length === tiles.length && next.every((t, i) => t === tiles[i]);
  if (!same) {
    for (const t of tiles) if (!next.includes(t)) { t.run++; clearTimeout(t.timer); t.api?.stop?.(); t.api = null; t.el.remove(); if (focus === t) focus = null; }
    tiles = next; fresh.forEach(t => stage.append(t.el));
    if (tiles.length < 2) focus = null;
    layout(); fresh.forEach(mount); changed();
  }
  tiles.forEach(follow);
}
// Brings a playing stream to a position: YouTube by playing slightly faster or slower, Twitch recordings by small jumps
function steer(t, to, base = 1) {
  const a = t.api, now = Date.now(), free = now > (t.hold || 0), hold = ms => { t.hold = now + ms; };
  const off = t.off = a.where().pos - to, far = Math.abs(off);
  if (!a.moving()) return;                                // loading: wait
  if (a.rate) {                                           // YouTube: play slightly faster or slower until in step, no jump
    if (far > 4) { if (free) { hold(2500); t.nudge = null; a.rate(base); a.seek(to + (t.bias || 0)); t.landed = false; } return; }
    if (t.nudge) {
      const done = far < .06 || (off < 0) !== (t.nudge.dir < 0);
      if (done || now - t.nudge.at > 25000) { if (!done) hold(30000); t.nudge = null; a.rate(base); }   // cannot get closer: do not strain the buffer
      return;
    }
    if (far > .15 && free) { t.nudge = { at: now, dir: off }; a.rate(base * (far > 1.5 ? (off < 0 ? 1.5 : .5) : off < 0 ? 1.25 : .75)); }
    else if (a.speed() !== base && free) a.rate(base);
    return;
  }
  if (!free) return;                                      // right after a jump the reported position is the target, not what is on screen
  if (far < .4) { t.fixes = 0; return; }                  // Twitch recording: only jumps are possible, so learn how late a jump lands
  if (t.fixes < 4 || far > 1.5) {
    if (t.fixes > 0 && far < 6) t.bias = Math.max(-1, Math.min(6, (t.bias || 0) - off));
    t.fixes = (t.fixes | 0) + 1; hold(3500); a.seek(to + (t.bias || 0));
  }
}
function follow(t) {                                        // keeps this viewer's player on the host's exact moment
  const s = t.sync, a = t.api, now = Date.now();
  if (!guest() || !s || !t.playing || !a?.paused) return;
  try {
    if (s.cast && t.kind === 'tw') t.cast = s.cast;
    const tw = t.kind.startsWith('tw'), still = a.paused(), free = now > (t.hold || 0), hold = ms => { t.hold = now + ms; };
    if (s.m === 'free') { if (s.p !== still) s.p ? a.pause() : a.play(); return; }
    const age = (now - s.got) / 1000;
    if (s.m === 'live' && t.kind === 'tw') {                // Twitch's live player cannot be slowed or sped up, only sent to the newest moment
      t.off = t.lag != null && s.lag != null ? s.lag - t.lag : null;
      if (free && (still || t.past || t.halt)) { hold(6000); relearn(t); a.live(); }
      else if (free && t.off < -2) { hold(45000); relearn(t); a.live(); }
      return;
    }
    if (s.m !== 'live' && s.m !== 'at') return;
    if (t.kind === 'tw' && !t.past) {
      if (s.p && !s.past) { if (!still) a.pause(); return; }     // host paused at live: stop here, the exact spot follows on resume
      if (s.pos != null && t.cast && free) { hold(5000); t.fixes = 0; a.seek(s.pos + (s.p ? 0 : age)); }
      return;
    }
    const w = a.where(), run = s.p ? 0 : age * (s.r || 1);
    // YouTube counts a live from its start, so everyone shares one timeline. If this one does not match, compare distance to live instead
    const shared = !t.isLive || s.end == null || Math.abs(s.end + age - w.end) < 30;
    const to = shared && s.pos != null ? s.pos + run : w.end - s.back - (s.p ? age : 0);
    const off = t.off = w.pos - to, far = Math.abs(off), base = !t.isLive && s.r || 1;
    if (s.p) { if (!still) a.pause(); t.nudge = null; if (far > .15 && free) { hold(1500); a.seek(to, true); } return; }
    if (still) { a.play(); return; }
    t.rewound = s.m === 'at';
    steer(t, to, base);
  } catch {}
}
setInterval(() => {
  if (net?.role === 'host') publish();
  else if (guest()) { tiles.forEach(follow); if (net.up && Date.now() - net.heard > 8000) net.redial(); }
}, 200);
setInterval(() => { if (guest() && net.up) { net.rtt *= 1.1; ping(net); } }, 5000);   // clocks drift, so let old measurements expire
setInterval(() => { if (net) for (const t of tiles) if (t.playing && t.api?.time) try { fine(t); } catch {} }, 60);

/* Messages */
function face(el, name) {                                   // a circle with the first letter, in a color that stays the same for a name
  let h = 7; for (const c of name) h = (h * 31 + c.codePointAt(0)) % 9973;
  el.style.setProperty('--hue', h * 47 % 360);
  const i = document.createElement('i'); i.setAttribute('aria-hidden', 'true'); i.textContent = ([...name][0] || '?').toUpperCase(); return i;
}
function line(m, live) {
  const li = document.createElement('li'), text = tidy(m?.x, 500);
  if (m.sys) { li.className = 'sys'; li.textContent = text; }
  else {
    const b = document.createElement('b'), who = tidy(m.n, 24), p = document.createElement('p');
    b.textContent = who; li.append(face(li, who), b, p); li.dataset.n = who;
    if ($('sLog').lastChild?.dataset.n === who) li.className = 'more';   // one after another from the same person
    for (const part of text.split(/(https?:\/\/\S+)/)) {
      if (!/^https?:\/\//.test(part)) { p.append(part); continue; }
      const a = document.createElement('a'); a.href = part; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = part; p.append(a);
      const info = parse(part);
      if (info && !info.error && KINDS.test(info.kind)) {   // hidden for guests, shown again if they become the host
        const x = document.createElement('button'); x.type = 'button'; x.className = 'put'; x.textContent = 'Add'; x.setAttribute('aria-label', 'Add to the session: ' + part);
        x.onclick = () => { if (!locked() && add(part)) { x.textContent = 'Added'; x.disabled = true; } };
        p.append(x);
      }
    }
  }
  const l = $('sLog'), end = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
  l.append(li); while (l.children.length > 200) l.firstChild.remove();
  if (end) l.scrollTop = l.scrollHeight;
  if (net && !m.sys && !onScreen(SES)) { unread++; chat(); paint(); }
}
function speak(text) {
  const x = tidy(text, 500);
  if (!x || !net) return false;
  if (net.role === 'host') { tell({ n: net.name, x }); return true; }
  if (!net.up || !net.conn?.open) { toast('Not connected to the host right now.'); return false; }
  net.conn.send({ k: 'chat', x }); return true;
}
$('sForm').onsubmit = e => { e.preventDefault(); if (speak($('sText').value)) $('sText').value = ''; };

/* Starting, joining, leaving */
let door = null;
function ask(title, text, go, then) {
  $('dTitle').textContent = title; $('dText').textContent = text; $('dGo').textContent = go; $('dName').value = store.get('name', ''); door = then;
  if (!$('door').open) $('door').showModal();
}
$('dForm').onsubmit = e => { e.preventDefault(); const name = tidy($('dName').value, 24); if (!name) return; store.set('name', name); $('door').close(); door(name); };
$('dNo').onclick = () => $('door').close();
$('door').onclose = () => { if (!net && /^#join=/.test(location.hash)) history.replaceState(null, '', location.pathname); };
$('bHost').onclick = () => {
  if (net) { if (onScreen(SES)) opt.chat = false; else { opt.chat = true; bring(SES); } changed(); return; }
  ask('Host a session', 'You choose the streams and control pause, rewind and live for everyone. Guests pick their own view, sound and quality. The session runs from this tab, so keep it open. If you drop out, the guest who has been here the longest takes over.' + (SET.rooms ? '' : ' Guests connect to you directly, so they could see your IP address, and you theirs.'), 'Start session', name => host(newCode(), name));
};
function joining() {
  const m = /^#join=([a-z0-9]{8,20})$/.exec(location.hash);
  if (!m) return false;
  ask('Join the session', 'The host controls the streams. You choose your own view, sound and quality.' + (SET.rooms ? '' : ' You connect directly to the host, who could see your IP address.'), 'Join', name => { for (const t of tiles.splice(0)) { t.run++; clearTimeout(t.timer); t.api?.stop?.(); t.el.remove(); } focus = null; join(m[1], name); });
  return true;
}
async function invite() {
  const url = here() + '#join=' + net.code;
  try { await navigator.clipboard.writeText(url); toast('Invite link copied.'); } catch { toast(url); }
}
$('sCopy').onclick = invite;
$('sGo').onclick = () => { const next = byStay(net.people)[0]; if (next) pass(next.peer, true); };
$('sEnd').onclick = () => {
  if (net.role === 'host') { all({ k: 'bye', why: 'The host ended the session.' }); keep(null); const n = net; net = { ...n, peer: null }; setTimeout(() => n.peer?.destroy(), 400); }
  close(); changed();
};
function resumeHost() {                                     // a host who reloads the page gets the same session back
  let v = null; try { v = JSON.parse(sessionStorage.getItem('mv.host')); } catch {}
  if (/^[a-z0-9]{12}$/.test(v?.code)) host(v.code, v.name, notes(v.log), 'resume', v.since);
}
addEventListener('pagehide', () => { const p = net?.peer; net = null; try { p?.destroy(); } catch {} });   // net first, so closing connections are not announced as guests leaving
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

/* ---------- Who's live ---------- */
const YT_KEY = SET.youtube;
const ytKey = () => YT_KEY || store.get('ytKey', '');
async function ytGet(what, q) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${what}?` + new URLSearchParams({ ...q, key: ytKey() }));
  if (!res.ok) throw new Error(res.status === 403 ? 'YouTube refused: the key is limited, or today\'s free checks are used up.' : res.status === 400 ? 'YouTube did not accept the API key.' : 'YouTube did not answer. Try again in a moment.');
  return (await res.json()).items || [];
}
async function ytLives(channels) {                          // newest uploads of each channel, then which of those are live now
  const ids = (await Promise.all(channels.map(c => ytGet('playlistItems', { part: 'contentDetails', playlistId: 'UU' + c.id.slice(2), maxResults: 8 }).catch(e => { if (/refused|accept/.test(e.message)) throw e; return []; })))).flat().map(v => v.contentDetails.videoId);
  const out = [];
  for (let i = 0; i < ids.length; i += 50) out.push(...await ytGet('videos', { part: 'snippet,liveStreamingDetails', id: ids.slice(i, i + 50).join() }));
  return out.filter(v => v.snippet.liveBroadcastContent !== 'none').map(v => ({
    chan: v.snippet.channelId, name: v.snippet.channelTitle, title: v.snippet.title, url: 'https://youtu.be/' + v.id, live: v.snippet.liveBroadcastContent === 'live',
    seen: +v.liveStreamingDetails?.concurrentViewers || null, when: v.liveStreamingDetails?.scheduledStartTime }));
}
const ytFind = async at => { const [c] = await ytGet('channels', { part: 'snippet', forHandle: at }); if (!c) throw new Error(`YouTube has no channel called ${at}.`); return { p: 'yt', id: c.id, n: c.snippet.title }; };
async function fromChannel(at) {                            // a pasted youtube.com/@channel link opens whatever is live there
  try {
    const c = await ytFind(at), v = (await ytLives([c])).filter(v => v.live);
    if (!v.length) return toast(`${c.n} is not live right now.`);
    add(v[0].url);
  } catch (e) { toast(e.message); }
}
let whoAt = 0, whoRows = [], whoRun = 0;
const watch = () => store.get('watch', []);
async function who(force) {
  if (!force && Date.now() - whoAt < 45000) return whoShow();
  const run = ++whoRun, list = watch(), tw = list.filter(c => c.p === 'tw'), yt = list.filter(c => c.p === 'yt'), rows = [], notes = [];
  whoAt = Date.now(); $('wNote').textContent = 'Checking…'; whoShow();
  const twRow = (s, own) => ({ key: 'tw:' + s.user_login.toLowerCase(), name: s.user_name, title: [s.game_name, s.title].filter(Boolean).join(': '), seen: s.viewer_count, url: 'https://www.twitch.tv/' + s.user_login, live: true, own });
  await Promise.all([(async () => {
    if (!token()) { if (tw.length || !yt.length) notes.push('Connect Twitch in Options to see which Twitch channels are live, including the ones you follow there.'); tw.forEach(c => rows.push({ key: 'tw:' + c.id, name: c.id, own: true, title: 'Not checked' })); return; }
    try {
      if (store.get('twFollows', false)) {
        const [me] = await helix('users');
        for (const s of await helix(`streams/followed?user_id=${me.id}&first=100`)) rows.push(twRow(s, tw.some(c => c.id === s.user_login.toLowerCase())));
      }
      for (let i = 0; i < tw.length; i += 100) for (const s of await helix('streams?first=100&' + tw.slice(i, i + 100).map(c => 'user_login=' + c.id).join('&'))) if (!rows.some(r => r.key === 'tw:' + s.user_login.toLowerCase())) rows.push(twRow(s, true));
      tw.forEach(c => rows.some(r => r.key === 'tw:' + c.id) || rows.push({ key: 'tw:' + c.id, name: c.id, own: true }));
    } catch (e) { notes.push(e.message); }
  })(), (async () => {
    if (!yt.length) return;
    let got = [];
    if (!ytKey()) notes.push('Add a YouTube key below to check YouTube channels.');
    else try { got = await ytLives(yt); } catch (e) { notes.push(e.message); }
    for (const c of yt) {
      const mine = got.filter(v => v.chan === c.id), live = mine.filter(v => v.live), next = mine.filter(v => !v.live && v.when && Date.parse(v.when) > Date.now() - 36e5).sort((a, b) => Date.parse(a.when) - Date.parse(b.when))[0];
      if (live.length) live.forEach(v => rows.push({ key: 'yt:' + c.id, name: v.name, title: v.title, seen: v.seen, url: v.url, live: true, own: true }));
      else rows.push({ key: 'yt:' + c.id, name: c.n || c.id, own: true, title: next ? `Starts ${new Date(next.when).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}: ${next.title}` : '' });
    }
  })()]);
  if (run !== whoRun) return;
  whoRows = rows.sort((a, b) => !!b.live - !!a.live || (b.seen || 0) - (a.seen || 0) || a.name.localeCompare(b.name));
  $('wNote').textContent = notes.join(' ') || (rows.length ? 'Checked just now.' : 'Add a channel above to see it here when it goes live.');
  whoShow();
}
function whoShow() {
  $('hLive').replaceChildren(...whoRows.filter(r => r.live).slice(0, 8).map(r => {
    const b = document.createElement('button'), i = document.createElement('i'); b.type = 'button'; b.append(i, r.name); b.title = r.title || ''; b.onclick = () => add(r.url); return b;
  }));
  $('wSet').hidden = !!YT_KEY;
  $('wList').replaceChildren(...whoRows.map(r => {
    const li = document.createElement('li'), i = document.createElement('i'), d = document.createElement('div'), b = document.createElement('b'), sub = document.createElement('span');
    if (r.live) li.className = 'on';
    i.textContent = r.live ? 'Live' : r.title === 'Not checked' ? '?' : 'Offline'; d.className = 't'; b.textContent = r.name;
    sub.textContent = (r.seen ? r.seen.toLocaleString() + ' watching. ' : '') + (r.title || ''); sub.title = r.title || ''; d.append(b, sub); li.append(i, d);
    const btn = (text, label, f) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.setAttribute('aria-label', label); x.onclick = () => f(x); li.append(x); };
    if (r.live) btn(guest() ? 'Suggest' : 'Watch', `Watch ${r.name}`, x => { if (add(r.url)) { x.textContent = guest() ? 'Sent' : 'Added'; x.disabled = true; } });
    if (r.own) btn('Remove', `Remove ${r.name} from this list`, () => { store.set('watch', watch().filter(c => c.p + ':' + c.id !== r.key)); whoRows = whoRows.filter(x => x.key !== r.key); whoShow(); });
    return li;
  }));
}
$('wForm').onsubmit = async e => {
  e.preventDefault();
  const raw = $('wText').value.trim(), info = parse(raw); let c = null;
  try {
    const at = /^@[^/\s]{2,60}$/.test(raw) ? raw : info?.at;
    if (at) { if (!ytKey()) { $('wSet').open = true; $('wKey').focus(); throw new Error('Add a YouTube key first, then add the channel.'); } c = await ytFind(at); }
    else if (info?.kind === 'ytlive') c = { p: 'yt', id: info.ref };
    else if (info?.kind === 'tw') c = { p: 'tw', id: info.ref };
    if (!c) throw new Error('Enter a Twitch name, a YouTube @channel, or a channel link.');
    const list = watch();
    if (!list.some(x => x.p === c.p && x.id === c.id)) { if (list.length >= 100) throw new Error('100 channels is the limit.'); store.set('watch', [...list, c]); }
    $('wText').value = ''; who(true);
  } catch (err) { $('wNote').textContent = err.message; }
};
$('wKey').value = store.get('ytKey', '');
$('wKey').onchange = () => { store.set('ytKey', $('wKey').value.trim()); who(true); };
$('wNo').onclick = () => $('who').close();
$('bWho').onclick = () => act.who();
setInterval(() => { if ($('who').open && !document.hidden && Date.now() - whoAt > 150000) who(true); }, 15000);

/* ---------- The address bar holds the set of streams ---------- */
let mine = '';
const hash = () => tiles.length ? '#s=' + tiles.map(t => encodeURIComponent(t.url)).join('|') + (focus ? '&f=' + (tiles.indexOf(focus) + 1) : '') : '';
function load(h) {
  const m = /^#s=([^&]*)(?:&f=(\d+))?/.exec(h);
  if (!m) return;
  for (const t of tiles.splice(0)) { t.run++; clearTimeout(t.timer); t.api?.stop?.(); t.el.remove(); }
  focus = null;
  for (const s of m[1].split(/\||%7C/i)) { try { add(decodeURIComponent(s).replace(/[\s,]/g, encodeURIComponent), true); } catch {} }
  if (m[2] && tiles.length > 1) focus = tiles[m[2] - 1] || null;
  changed();
}
addEventListener('hashchange', () => { if (location.hash !== mine && !joining()) load(location.hash); });

/* ---------- Controls ---------- */
let toastTimer;
function toast(text, label, act) {
  const el = $('toast'); el.hidden = false; el.textContent = text;
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { el.hidden = true; act(); }; el.append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}
const shiftAll = by => { if (!locked() && lineup) lineShift(by); tiles.forEach(t => { if (!t.lined) skip(t, by); }); };
const act = {
  grid: () => setFocus(null), focus: () => setFocus(focus || tiles[0]),
  side: () => { opt.side = opt.side === 'right' ? 'left' : 'right'; changed(); },
  mute: () => { const m = tiles.some(t => !t.muted); for (const t of tiles) if (t.muted !== m) setMuted(t, m); },
  live: () => !locked() && ((lineup && lineLive()), tiles.filter(t => !t.lined)).forEach(t => canMove(t) ? goLive(t) : t.kind === 'file' && t.api?.live()),
  pause: () => { const p = !allPaused(); tiles.forEach(t => { toggle(t, p); }); pauseLook(p); },
  back: () => shiftAll(-10),
  clear: () => {
    if (locked() || !tiles.length) return;
    const was = hash(), n = tiles.length;
    lineStop(); for (const t of tiles.splice(0)) { t.run++; clearTimeout(t.timer); t.api?.stop?.(); t.el.remove(); }
    focus = null; changed();
    toast(n > 1 ? `Removed all ${n} streams.` : 'Removed the stream.', 'Undo', () => { if (!guest() && !tiles.length) load(was); });
  },
  who: () => { $('who').showModal(); who(); },
  chat: () => { opt.chat = !opt.chat; changed(); if (opt.chat && $('chat').hidden) toast('Chat shows for Twitch, Kick and live YouTube streams once they are playing.'); },
  full: () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {})
};
$('bView').onclick = () => focus ? act.grid() : act.focus(); $('bSide').onclick = act.side; $('bMute').onclick = act.mute;
$('bLive').onclick = act.live; $('bClear').onclick = act.clear; $('bPause').onclick = act.pause; $('bBack').onclick = act.back; $('bChat').onclick = act.chat; $('bFull').onclick = act.full;
$('bCopy').onclick = async () => {
  if (net) return invite();
  if (!tiles.length) return toast('Add a stream first.');
  try { await navigator.clipboard.writeText(location.href); toast('Link copied.'); } catch { toast('Copy the address from the address bar.'); }
};
$('oSolo').onchange = e => { opt.solo = e.target.checked; changed(); };
$('oEdge').onchange = e => { opt.edge = e.target.checked; if (!opt.edge) for (const t of tiles) try { t.api?.rate?.(1); } catch {} changed(); };
$('oSmall').onchange = e => { opt.small = e.target.value; for (const t of tiles) if (t.smallAt != null) t.smallAt = 1; changed(); };   // chosen by hand: apply at once
$('oQual').onchange = e => { opt.quality = e.target.value; changed(); };
$('oStats').onchange = e => { opt.stats = e.target.checked; changed(); stats(); };
function stats() {
  for (const t of tiles) {
    const el = t.el.querySelector('.stats'); el.hidden = !opt.stats;
    if (opt.stats) { let x = []; try { x = t.api?.stats?.() || []; } catch {} el.textContent = x.filter(Boolean).join('  ') || 'No stats from this player'; }
  }
}
// Which video formats this browser decodes on the graphics chip. The platforms' players pick the format themselves.
$('opts').ontoggle = async () => {
  if (!$('opts').open || !navigator.mediaCapabilities) return;
  const out = await Promise.all([['H.264', 'video/mp4;codecs="avc1.64002a"'], ['VP9', 'video/webm;codecs="vp09.00.41.08"'], ['AV1', 'video/mp4;codecs="av01.0.09M.08"']].map(async ([n, contentType]) => {
    try {
      const d = await navigator.mediaCapabilities.decodingInfo({ type: 'media-source', video: { contentType, width: 1920, height: 1080, bitrate: 6e6, framerate: 60 } });
      return [n, !d.supported ? 'not supported' : d.powerEfficient ? 'graphics chip' : 'processor (slower)'];
    } catch { return [n, 'unknown']; }
  }));
  $('deco').textContent = 'Video decoding at 1080p60\n' + out.map(x => x.join(': ')).join('\n')
    + (out.some(x => /slower/.test(x[1])) ? '\nIf streams lag, turn on hardware acceleration in the browser settings, or let the browser use your faster graphics chip.' : '');
};
$('hAdd').onsubmit = e => { e.preventDefault(); if (add($('hUrl').value)) { $('hUrl').value = ''; $('hUrl').blur(); } };
// Not a popover: Twitch pauses every player on the page while one is open, wherever it is
const menu = open => { $('menu').hidden = !open; $('bMore').setAttribute('aria-expanded', open); };
$('bMore').onclick = () => menu($('menu').hidden);
$('menu').addEventListener('click', e => { if (e.target.closest('button')) menu(false); });
$('bSet').onclick = () => { $('opts').open = true; };
addEventListener('pointerdown', e => { if (!e.target.closest?.('#menu,#bMore')) menu(false); });
addEventListener('blur', () => menu(false));                 // a click inside a player
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('menu').hidden) { menu(false); $('bMore').focus(); } });
$('add').onsubmit = e => { e.preventDefault(); if (add($('url').value)) { $('url').value = ''; $('url').blur(); } };
addEventListener('paste', e => {
  const s = e.clipboardData?.getData('text') || '';
  if (/https?:\/\//.test(s) && !(/^(url|hUrl)$/.test(e.target.id) && e.target.value) && !e.target.closest?.('dialog,#opts,#ses')) { e.preventDefault(); add(s); }
});
addEventListener('dragover', e => { if (!drag) e.preventDefault(); });
addEventListener('drop', e => { if (drag) return; e.preventDefault(); const s = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text'); if (/^https?:/.test(s)) add(s); });
addEventListener('keydown', e => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input,select')) return;
  const big = focus || tiles[0];
  if (e.key === ' ' && big && !e.target.matches('button,summary')) { e.preventDefault(); if (e.shiftKey) act.pause(); else toggle(big); return; }
  const by = { ArrowLeft: -10, ArrowRight: 10 }[e.key];
  if (by && big && !e.target.matches('[role=separator]')) { e.preventDefault(); if (e.shiftKey) shiftAll(by); else skip(big, by); return; }
  if (/^[1-9]$/.test(e.key)) { if (tiles[e.key - 1]) setFocus(tiles[e.key - 1]); return; }
  if (document.querySelector('dialog[open],#opts[open]')) return;
  const k = { g: 'grid', s: 'side', m: 'mute', l: 'live', c: 'chat', f: 'full', w: 'who' }[e.key.toLowerCase()];
  if (k) act[k]();
});
addEventListener('pointerdown', e => { if (!$('opts').contains(e.target)) $('opts').open = false; });
{
  const g = $('grip'), set = v => { opt.rail = Math.min(.5, Math.max(.1, v)); layout(false, true); };
  g.onpointerdown = e => { g.setPointerCapture(e.pointerId); stage.classList.add('busy'); };
  let raf;
  g.onpointermove = e => {
    if (!g.hasPointerCapture(e.pointerId)) return;
    const b = stage.getBoundingClientRect(), x = (e.clientX - b.left) / b.width;
    cancelAnimationFrame(raf); raf = requestAnimationFrame(() => set(opt.side === 'right' ? 1 - x : x));
  };
  g.ondblclick = () => { opt.rail = null; changed(); };
  g.onlostpointercapture = () => { stage.classList.remove('busy'); store.set('opt', opt); };
  g.onkeydown = e => {
    const d = { ArrowLeft: -.02, ArrowRight: .02 }[e.key];
    if (d) { e.preventDefault(); set((opt.rail ?? .24) + (opt.side === 'right' ? -d : d)); store.set('opt', opt); }
  };
}
// Mute buttons follow changes made inside the players themselves
setInterval(() => {
  if (document.hidden) return;
  if (+opt.quality) tiles.forEach(quality);                  // Twitch lists its qualities a moment after it starts
  if (silent) { if (awake()) wake(); else if (!hinted && tiles.some(t => t.playing && !t.muted)) { hinted = true; toast('Click anywhere to turn the sound on.'); } return; }
  let diff = false;
  for (const t of tiles) if (t.api && t.playing) { try { const m = !!t.api.muted(); if (m !== t.muted) { t.muted = m; t.auto = false; diff = true; } } catch {} }
  if (diff) paint();
  tiles.forEach(t => chase(t));
  if (opt.stats) stats();
}, 2000);

/* ---------- Start ---------- */
{
  let raf; new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => layout(false, true)); }).observe(stage);
  document.querySelectorAll('[data-i]').forEach(b => icon(b, b.dataset.i, b.title));
  const last = store.get('last', ''), n = last ? last.split('|').length : 0;
  if (n) { $('again').hidden = false; $('again').textContent = n > 1 ? `Reopen your last ${n} streams` : 'Reopen your last stream'; $('again').onclick = () => load(last); }
  paint();
  if (location.protocol === 'file:') toast('Opened as a file, YouTube and Twitch will refuse to play. Start it from a local server instead.');
  const before = backFromTwitch();
  twitchBox();
  if (token() || (watch().some(c => c.p === 'yt') && ytKey())) who(true);
  if (!joining()) { load(before ?? location.hash); resumeHost(); }
}
