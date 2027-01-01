'use strict';
const SET = Object.assign({ rooms: '', twitch: '', youtube: '' }, window.SAMECAST);
const $ = id => document.getElementById(id);
const put = (el, k, v) => { if (el[k] !== v) el[k] = v; };  // writing an unchanged value still costs a style pass
const stage = $('stage'), MAX = 16, GAP = 10, HOST = location.hostname || 'localhost';
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('mv.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mv.' + k, JSON.stringify(v)); } catch {} }
};
const opt = Object.assign({ side: 'right', rail: null, solo: true, edge: true, small: 'keep', quality: 'auto', stats: false, chat: false, split: false }, store.get('opt', {}));
if (!opt.v) { opt.v = 2; opt.rail = null; }
let tiles = [], focus = null, seq = 0;  // focus: the large tile, or null for the grid

/* Links */
// Streaming sites do not allow being shown inside another page, so they open in their own window
const APART = /(^|\.)(crunchyroll|netflix|hidive|disneyplus|primevideo|max|hbomax|hulu|paramountplus|peacocktv|animationdigitalnetwork|bilibili\.tv|iq|viki|tubitv|crave|adn)\.?(com|tv|ca|fr)?$|^tv\.apple\.com$/;
const siteName = h => { const n = h.replace(/^www\./, '').split('.').slice(-2)[0]; return n[0].toUpperCase() + n.slice(1); };
function parse(raw) {
  let s = raw.trim(), u;
  if (!s) return null;
  const mine = /^local:(\d{1,15}):([^\s]{1,1800})$/.exec(s);
  if (mine) { const n = tidy(decodeName(mine[2]), 200); return n ? { kind: 'local', ref: mine[1] + ':' + n, label: n.replace(/\.\w{2,4}$/, ''), url: s, file: n, bytes: +mine[1] } : null; }
  if (s.startsWith('embed:')) {
    try {
      const e = new URL(s.slice(6));
      if (e.protocol !== 'https:' || e.username || e.password || e.port || e.origin === location.origin || APART.test(e.hostname) || e.href.length > 1500) throw Error();
      return { kind: 'embed', ref: e.href, label: e.hostname, url: 'embed:' + e.href };
    } catch { return { error: 'This embedded player address is not supported.' }; }
  }
  const apart = s.startsWith('window:'); if (apart) s = s.slice(7);
  if (/^[A-Za-z0-9_]{3,25}$/.test(s)) s = 'https://www.twitch.tv/' + s;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { u = new URL(s); } catch { return { error: `“${raw}” is not a link.` }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'Only http and https links work.' };
  if (!/[.:]/.test(u.hostname)) return { error: `“${raw}” is not a link.` };
  const h = u.hostname.replace(/^(www|m|music)\./, ''), p = u.pathname.split('/').filter(Boolean), q = u.searchParams;
  const ok = (kind, ref, label, url, more) => ({ kind, ref, label, url, ...more });

  if (apart || APART.test(h) || h === 'bilibili.com' && p[0] === 'bangumi') return u.protocol === 'https:' ? ok('site', u.href, siteName(u.hostname), (apart ? 'window:' : '') + u.href) : { error: 'Only https links can open in their own window.' };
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
    if (p[0]?.toLowerCase() === 'directory') return { error: 'This is a Twitch directory. Paste a channel, recording or clip link.' };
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
  if (h === 'bilibili.com' && /^BV\w+$/.test(p[1] || '')) return ok('frame', `https://player.bilibili.com/player.html?bvid=${p[1]}&autoplay=1&muted=1&danmaku=0&high_quality=1&page=${+q.get('p') || 1}`, 'Bilibili', 'https://www.bilibili.com/video/' + p[1] + (+q.get('p') > 1 ? '?p=' + +q.get('p') : ''));
  if (/\.(mp4|webm|ogv|mov|m4v|mkv|m3u8|mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i.test(u.pathname)) return ok('file', u.href, decodeName(p[p.length - 1]), u.href);
  return ok('other', u.href, h, u.href);
}
const decodeName = s => { try { return decodeURIComponent(s); } catch { return s; } };
function secs(t) {
  if (!t) return 0;
  if (/^\d+s?$/.test(t)) return parseInt(t, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  return m ? (m[1] | 0) * 3600 + (m[2] | 0) * 60 + (m[3] | 0) : 0;
}

/* Player libraries */
const trusted = new Set(store.get('hosts', []));  // sites this person agreed to load content from
const trust = h => { trusted.add(h); store.set('hosts', [...trusted].slice(-50)); };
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

/* Players */
// Twitch's script reports the page address, which can hold an invite code or private links. Hide it while a player is created
function bare(f) {
  const was = location.href; history.replaceState(null, '', location.pathname);
  try { return f(); } finally { history.replaceState(null, '', was); }
}
function frame(src, sandbox) {
  const f = document.createElement('iframe');
  f.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
  f.allowFullscreen = true;
  if (sandbox) f.sandbox = sandbox;
  f.src = src;
  return f;
}
async function mount(t) {
  resetChapters(t);
  if (!t.restorePaused) t.finishedBack = false;
  t.api?.stop?.(); t.api = null;
  clearTimeout(t.timer);
  const run = t.run = (t.run | 0) + 1, live = () => t.run === run;
  t.seen = t.probe = 0; t.far = t.main = null; t.playing = false; t.boost = t.ears = false; t.range.max = 100; t.vol = Math.min(t.vol, booster ? 300 : 100); relearn(t); t.past = t.halt = t.cast = t.end = t.cur = t.zero = t.goal = t.asked = t.sought = null; t.over = false; t.staying = 0; t.seekOnly = false; t.aimed = t.cold = false; t.parked = t.lined = false; t.hold = t.bias = t.fixes = 0; t.nudge = null; t.off = null; t.isLive = false; say(t, ''); t.fit.replaceChildren();
  const started = () => { if (!live()) return; if (!t.playing) { const pause = t.restorePaused; t.back = t.restorePaused = null; t.playing = true; sound(t); quality(t); if (pause) t.api?.pause(); } say(t, ''); paint(); };
  if (t.ask && !trusted.has(t.ask)) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Show it'; b.onclick = () => {
      trust(t.ask);
      for (const o of tiles) if (o !== t && o.ask === t.ask && !o.api && !o.fit.childElementCount) mount(o);  // the same site was approved for all of them
      mount(t);
    };
    say(t, guest() ? `The host added media from ${t.ask}. Playing it shares your IP address with that site.` : `This link includes content from ${t.ask}. Only show it if you trust that site.`); t.noteEl.append(b); return;
  }
  const box = el => { t.fit.append(el); return el; };
  // These players report nothing, so assume they started after 5 seconds
  const plain = el => { box(el); t.timer = setTimeout(() => { if (live()) { t.playing = true; paint(); } }, 5000); };

  if (t.kind.startsWith('yt')) {
    const a = new URLSearchParams({ enablejsapi: 1, autoplay: 1, mute: 1, playsinline: 1, rel: 0, origin: location.origin });
    if (t.back ?? t.start) a.set('start', Math.floor(t.back ?? t.start));
    if (t.kind === 'ytlist') { a.set('listType', 'playlist'); a.set('list', t.ref); }
    if (t.kind === 'ytlive') a.set('channel', t.ref);
    const path = { yt: t.ref, ytlist: 'videoseries', ytlive: 'live_stream' }[t.kind];
    const f = box(frame(`https://www.youtube.com/embed/${path}?${a}`));
    try { await youtube(); } catch { if (live()) { t.playing = true; paint(); } return; }
    if (!live()) return;
    const LOCKED = 'YouTube will not play this here. It may have ended, or the owner only allows it on YouTube.';
    const why = { 2: 'This YouTube link is not valid.', 100: 'This video was removed or is private.', 101: LOCKED, 150: LOCKED, 153: 'YouTube needs this page to be opened from http://localhost or a website.' };
    const y = bare(() => new YT.Player(f, { events: {
      onReady() {
        if (!live()) return;
        t.api = {
          mute: m => m ? y.mute() : y.unMute(), muted: () => y.isMuted(), volume: v => y.setVolume(v),
          live() {
            if (!t.isLive) return;
            const from = this.gap(), run = t.toLive = (t.toLive | 0) + 1;
            y.setPlaybackRate(1); y.seekTo(Math.max(y.getDuration() || 0, y.playerInfo?.progressState?.seekableEnd || 0) + 60, true); y.playVideo();
            setTimeout(() => {  // reopen the live if the player ignored the jump
              if (!live() || t.toLive !== run || t.lined || guest() || y.getPlayerState() === 2) return;
              const now = this.gap(), id = y.getVideoData?.()?.video_id;
              if (id && now != null && now > 20 && (from == null || now > from - 5)) y.loadVideoById(id);
            }, 3500);
          },
          gap() { const e = y.playerInfo?.progressState?.seekableEnd || y.getDuration(); return e > 0 ? e - y.getCurrentTime() : null; },
          behind() {
            if (y.getPlayerState() !== 1 || !y.getVideoData?.()?.isLive) return null;
            return this.gap();
          },
          ended: () => y.getPlayerState() === 0, paused: () => y.getPlayerState() === 2, moving: () => y.getPlayerState() === 1, time: () => y.getCurrentTime() || 0,
          where() {
            const g = y.playerInfo?.progressState || {}, end = g.seekableEnd || y.getDuration() || 0;
            t.zero = Math.min(t.zero ?? Infinity, Date.now() / 1000 - end);  // the live edge is reported in steps, the smallest value is the true start
            if (end !== t.end) { t.end = end; t.endAt = Date.now(); }
            return { pos: fine(t), start: g.seekableStart || 0, end: t.isLive ? end + (Date.now() - t.endAt) / 1000 : end, locked: g.allowSeeking === false };
          },
          seek(x, stay) { t.finishedBack = false; t.rewound = true; t.toLive = (t.toLive | 0) + 1; if (t.fast || t.isLive) { t.fast = false; y.setPlaybackRate(1); } y.seekTo(x, true); if (!stay) y.playVideo(); },
          speed: () => y.getPlaybackRate(), rates: () => y.getAvailablePlaybackRates?.(),
          pause: () => y.pauseVideo(), play: () => y.playVideo(),
          rate: x => { if (y.getPlaybackRate() !== x) y.setPlaybackRate(x); },
          stats: () => [y.getPlaybackQuality?.(), late(t)],
          stop: () => { try { y.destroy(); } catch {} }
        };
        const info = y.getVideoData?.() || {};
        name(t, info.title); sound(t); paint();
        if (t.kind !== 'ytlive' && !info.isLive && y.getDuration() > 0)
          loadChapters(t,info.video_id || (t.kind === 'yt' ? t.ref : ''));
      },
      onStateChange(e) {
        if (!live()) return;
        if (t.chapters && y.getVideoData?.()?.video_id !== t.chapters.id) resetChapters(t);
        if (e.data === 1) { if (t.playing) t.finishedBack = false; const d = y.getVideoData?.() || {}; name(t, d.title); t.isLive = t.kind === 'ytlive' || !!d.isLive; t.room = d.isLive === false ? null : d.video_id || (t.kind === 'yt' ? t.ref : null); started(); loadChapters(t,d.video_id || (t.kind === 'yt' ? t.ref : '')); chat(); } },
      onAutoplayBlocked() { if (live()) { t.playing = false; say(t, 'Your browser blocked autoplay. Press play.'); paint(); } },
      onError(e) { if (live()) { t.playing = false; say(t, why[e.data] || 'YouTube could not play this video.', t.url, e.data === 101 || e.data === 150); paint(); } }
    } }));
  } else if (t.kind === 'tw' || t.kind === 'twvod') {
    const who = t.kind === 'tw' ? { channel: t.ref } : { video: 'v' + t.ref };
    try { await lib('https://player.twitch.tv/js/embed/v1.js'); }
    catch { if (live()) plain(frame('https://player.twitch.tv/?' + new URLSearchParams({ ...who, parent: HOST, muted: true, autoplay: true }))); return; }
    if (!live()) return;
    openTwitch(t.back ?? t.start);
    function openTwitch(from) {
    const d = box(document.createElement('div'));
    t.cold = t.kind === 'twvod' && !awake();
    const p = bare(() => new Twitch.Player(d, { ...who, width: '100%', height: '100%', parent: [HOST], muted: true, autoplay: true, ...(from ? { time: Math.floor(from) + 's' } : {}) }));
    const T = Twitch.Player, on = (e, f) => p.addEventListener(e, () => live() && !disposed && f());
    const go = () => { t.want = true; if (pausedByApp) settling = 0; pausedByApp = false; t.staying = 0; t.tries = 0; t.tried = Date.now(); p.play(); };  // retried by uncover()
    let disposed = false, pausedByApp = false, settling = 0;
    // Twitch can undo a pause during startup.
    const hold = () => {
      const until = t.staying = Date.now() + 5000;
      const again = () => {
        if (!live() || t.staying !== until || Date.now() > until) return;
        if (!p.isPaused()) { t.asked = Date.now(); t.hid = t.want = false; p.pause(); }
        setTimeout(again, 200);
      };
      again();
    };
    on(T.READY, () => {
      t.api = {
        mute: m => p.setMuted(m), muted: () => p.getMuted(), volume: v => p.setVolume(v / 100),
        live() {
          if (t.kind !== 'tw') return;
          t.quiet = Date.now() + 5000; t.halt = null;
          if (t.past) { t.past = null; p.setChannel(t.ref); go(); }
          else { p.pause(); setTimeout(() => live() && go(), 150); }
        },
        ended: () => !!t.over, paused: () => t.past?.want != null ? !!t.past.stay : (pausedByApp && Date.now() < t.staying) || (!t.hid && p.isPaused()), moving: () => t.past?.want == null && !p.isPaused(),
        // A paused recording keeps reporting the position from before a jump
        time: () => {
          const at = p.getCurrentTime() || 0;
          if (t.sought && at === t.sought.from) return t.sought.to;
          t.sought = null;  // a later visit to the old timestamp is genuine
          return at;
        },
        where() {
          if (t.kind !== 'tw') { const end = p.getDuration() || 0; return { start: 0, end, pos: t.over ? end : fine(t) }; }
          const end = t.cast ? (Date.now() + (guest() && net.skew || 0) - t.cast.t0) / 1000 : 0;
          return { start: 0, end, pos: t.past ? t.past.want ?? fine(t) : t.halt ? (t.halt.at - (t.cast?.t0 || 0)) / 1000 - t.halt.lag : end - (t.lag || 0) };
        },
        seek(x, stay) {
          if (t.kind !== 'tw') {
            t.finishedBack = t.over = false; t.quiet = Date.now() + 5000;
            if (stay) { pausedByApp = true; settling = Date.now() + 60000; t.hid = t.want = false; }
            t.sought = stay ? { from: p.getCurrentTime() || 0, to: x } : null;
            p.seek(x);
            if (!stay) go();
            else if (!p.isPaused()) t.api.pause();
            return;
          }
          t.quiet = Date.now() + 5000; t.halt = null;
          // Still opening the recording: change where it starts instead of opening it again for every press
          if (t.past?.want != null && Date.now() - t.past.at < 8000) { Object.assign(t.past, { want: Math.max(0, x), stay: !!stay, off: 1 }); if (!stay) go(); return; }
          const known = t.past ? p.getDuration() : 0;
          if (t.past && t.past.want == null && x < known - 5) { p.seek(x); if (!stay) go(); return; }
          t.past = { want: Math.max(0, x), tries: 0, stay: !!stay, at: Date.now() };
          p.setVideo('v' + t.cast.id, Math.floor(t.past.want));
          if (t.past?.want != null) go();
        },
        pause: () => {
          if (t.past?.want != null) { t.past.stay = true; return; }
          if (t.kind === 'twvod') pausedByApp = true;
          t.asked = Date.now(); t.hid = t.want = false; p.pause();
        },
        play: () => { if (t.past) t.past.stay = false; go(); }, stuck: () => p.isPaused(), again: () => p.play(),
        behind() {
          if (t.kind !== 'tw' || t.past || p.isPaused()) return null;
          const x = p.getPlaybackStats?.()?.hlsLatencyBroadcaster;
          return x > 0 ? x : null;
        },
        small(max) {
          if (!max) { if (t.before) { p.setQuality(t.before); t.before = t.low = null; } return; }
          if (t.low === max) return;
          // "chunked" is Twitch's name for the original quality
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
      const pause = t.restorePaused, staying = Date.now() < (t.staying || 0);
      // A restored pause can be undone late. Ordinary playback only needs
      // protection during initial startup, measured from the first frame.
      if (!t.playing && !pausedByApp) settling = Date.now() + (pause ? 60000 : 5000);
      // Twitch may restart after the startup retries expire. SameCast play
      // clears the pause in go(). A click on Twitch's own play focuses its frame.
      // Media keys and picture-in-picture do not, so accept them once the guard expires.
      if (pausedByApp) {
        if (staying || Date.now() < settling && document.activeElement !== t.fit.querySelector('iframe')) {
          t.asked = Date.now(); p.pause(); return;
        }
        pausedByApp = false; settling = 0;
      }
      if (!staying) { t.over = false; if (t.playing) t.finishedBack = false; }
      t.hid = false; t.tries = 0;
      started();
      if (pause) hold();
      if (t.kind === 'tw') { t.isLive = true; if (token() && !guest()) recording(t).catch(() => {}); }
      if (t.past?.want != null) {
        const want = t.past.want, end = p.getDuration(), to = Math.max(0, Math.min(want, end - 8));
        t.past.want = null;
        if (Math.abs(p.getCurrentTime() - to) > (t.past.off || 4)) p.seek(to);
        if (want - to > 5) toast(`Twitch's recording is ${clockText(want - to)} short of that moment, so it starts a little earlier.`);
        // Twitch has to start the recording to resolve a pending seek.
        if (t.past.stay) { t.past.stay = false; t.api.pause(); }
        sound(t);
      }
      clock(t);
    });
    on(T.PAUSE, () => {
      // A late acknowledgement of our pause is never an overlay interruption.
      if (pausedByApp) { clock(t); return; }
      // Paused by Twitch, not by a person
      if (Date.now() - (t.asked || 0) > 1500 && Date.now() > (t.quiet || 0) && !document.hidden && !t.over && (Date.now() - (t.covered || 0) < 1500 || document.activeElement !== t.fit.querySelector('iframe'))) { t.hid = true; t.tries = 0; return; }
      if (Date.now() > (t.quiet || 0)) t.want = false;
      if (t.kind === 'tw' && !t.past && Date.now() > (t.quiet || 0)) t.halt = { at: Date.now(), lag: t.lag || 5 }; clock(t); });
    on(T.PLAY, () => {
      const h = t.halt; t.halt = null;
      if (h && !guest() && !t.past && t.cast && Date.now() - h.at > 2000 && Date.now() > (t.quiet || 0)) t.api.seek((h.at - t.cast.t0) / 1000 - h.lag);
    });
    on(T.ENDED, () => {
      t.over = true;
      if (!t.past) {
        t.want = t.hid = false;
        if (t.kind !== 'twvod') return;
        t.finishedBack = true;
        // Twitch can switch recordings even after a successful seek and pause.
        // Retire the embed but keep a seekable end position for groups and guests.
        const end = p.getDuration() || p.getCurrentTime() || 0;
        disposed = true;
        t.staying = 0;
        d.remove();
        const reopen = (x, stay = false) => {
          if (!live() || t.api !== finished) return;
          t.api = t.cur = t.sought = null;
          t.playing = t.over = t.finishedBack = false;
          t.restorePaused = !!stay;
          t.back = x;
          say(t, '');
          openTwitch(x);
        };
        const finished = t.api = {
          time: () => end, where: () => ({ start: 0, end, pos: end }),
          moving: () => false, ended: () => true, paused: () => true,
          pause() {}, mute() {}, muted: () => t.muted, volume() {},
          play: () => reopen(0), seek: reopen
        };
        say(t, 'Recording finished.');
        if (!guest()) {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = 'Replay'; b.onclick = () => toggle(t);
          const label = document.createElement('span'); label.textContent = t.noteEl.textContent;
          t.noteEl.textContent = ''; t.noteEl.append(label, b);
        }
        clock(t); paint();
        return;
      }
      const at = p.getDuration();
      if (at - (t.past.from || 0) > 20) { t.past = { want: at, from: at, at: Date.now() }; t.quiet = Date.now() + 5000; p.setVideo('v' + t.cast.id, Math.floor(at)); go(); }
      else { toast(`${t.label} caught up with the recording. Back to live.`); goLive(t); }
    });
    on(T.PLAYBACK_BLOCKED, () => { t.playing = false; say(t, 'Twitch blocked autoplay. Press play.'); paint(); });
    on(T.OFFLINE, () => { if (!t.past) say(t, t.label + ' is offline.'); });
    on(T.ONLINE, () => say(t, ''));
    }
  } else if (t.kind === 'twclip') plain(frame('https://clips.twitch.tv/embed?' + new URLSearchParams({ clip: t.ref, parent: HOST, autoplay: true, muted: true })));
  else if (t.kind === 'kick') plain(frame(`https://player.kick.com/${t.ref}?autoplay=true&muted=${t.muted || !awake()}`));
  else if (t.kind === 'frame') plain(frame(t.ref));
  else if (t.kind === 'embed') {
    // A cross-origin iframe cannot prove that a picture is a video, even on load.
    // Keep its native controls, sandbox and an escape hatch; never pretend it is playing.
    const f = box(frame(t.ref, 'allow-scripts allow-same-origin allow-presentation'));
    const help = () => {
      if (!live()) return;
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = 'No video? Open original'; b.onclick = () => useOriginal(t);
      say(t, ''); t.noteEl.append(b); t.noteEl.hidden = false; t.noteEl.classList.add('calm');
    };
    f.onerror = help; t.timer = setTimeout(help, 6000);
  }
  else if (t.kind === 'other' && !t.looked && SET.rooms) {
    t.looked = true; say(t, `Looking for the video on ${new URL(t.url).host}…`);
    const page = t.url, got = await findVideo(page); if (!live()) return;
    if (got) {
      t.page = page;
      replacePlayer(t, got.info, got.title); changed();
    }
    mount(t);
  } else if (t.kind === 'other') {
    // A general web page is not a verified player. No more blank/white website
    // iframe when discovery is unavailable or returns no useful public media.
    const w = parse('window:' + t.url);
    if (w && !w.error) {
      const label = t.label; Object.assign(t, w, { ask: null, page: t.page || t.url });
      name(t, label); mount(t); changed();
    } else {
      const c = document.createElement('div'), p = document.createElement('p'), b = document.createElement('button');
      c.className = 'site'; p.textContent = 'No compatible video player was found. Open the original website to watch it.';
      b.type = 'button'; b.className = 'main'; b.textContent = 'Open original website'; b.onclick = () => popup(t.ref);
      c.append(p, b); box(c);
    }
  } else if (t.kind === 'site') { box(card(t)); wants(); }
  else {
    const own = t.kind === 'local', file = own && t.localFile;
    if (own && !file) {
      say(t, guest() ? `The host is playing “${t.file}” from their device. Choose your own copy and it stays in time with theirs.` : `“${t.file}” plays from your device. Choose it again to continue.`);
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Choose the file'; b.onclick = () => pickFiles(f => { if (f[0].size !== t.bytes) toast('This is not the exact same file. It is lined up by its position, so check that the picture matches.'); t.localFile = remember(t.ref, f[0]); mount(t); });
      t.noteEl.append(b); return;
    }
    const v = document.createElement('video');
    Object.assign(v, { controls: true, muted: true, autoplay: true, playsInline: true });
    box(v);
    let hls, src, restoredEnd = false;
    const atEnd = () => restoredEnd && v.paused && v.currentTime >= v.duration - .01;
    const bad = () => { if (!live()) return; waiting = false; t.api.recovering = false; if (!guest() && t.from) { Object.assign(t, parse('window:' + t.from), { from: null }); name(t); mount(t); changed(); } else if (live()) { t.playing = false; if (own) say(t, 'Your browser cannot play this file. MP4 with H.264 video, WebM and MP3 work everywhere.'); else say(t, 'This file could not be played. Its server may not allow other sites.', t.url); paint(); } };
    // What was playing works, so a network error is the connection and not the file
    let had = false, tries = 0, waiting = false, rest = false, at = 0;
    // A browser that loses the connection may pause the video or put it at 0 by itself, so these come from before
    v.addEventListener('play', () => { rest = restoredEnd = false; }); v.addEventListener('pause', () => { if (!v.error) rest = true; });
    for (const e of ['timeupdate', 'seeking']) v.addEventListener(e, () => { if (!v.error && v.readyState) at = v.currentTime; });
    const lost = () => {
      if (!live() || waiting) return;
      if (!had || tries >= (t.from ? 6 : 120)) return bad();  // an address found on a page may have run out
      tries++; waiting = true;
      if (!hls) {
        if (t.playing) { t.back = at; t.restorePaused = rest; v.defaultPlaybackRate = v.playbackRate; }
        t.api.recovering = true; t.playing = false; paint();
      }
      say(t, 'The connection to this file was lost. Trying again…', t.url);
      setTimeout(() => {
        if (!live() || !waiting) return;
        waiting = false;
        if (hls) return hls.startLoad();
        // Some browsers keep playing buffered frames even after reporting the network error.
        // Firefox puts a video that lost its connection at its very end instead.
        if (tries === 1 && v.currentTime > t.back && !(v.currentTime >= v.duration)) t.back = v.currentTime;
        v.autoplay = true;  // a finished file restored on refresh had autoplay disabled
        v.load();
      }, 5000);
    };
    v.onloadedmetadata = () => {
      if (!live()) return;
      t.el.classList.toggle('tune', !v.videoWidth);
      if (!Number.isFinite(v.duration)) return;
      // A paused seek to the end can land one frame early and never fire playing.
      restoredEnd = !!t.restorePaused && t.back === v.duration && v.duration > 0;
      if (restoredEnd) { v.autoplay = false; v.pause(); }
      if (t.back) v.currentTime = t.back;
      Object.assign(t.api, {
        ended: () => v.ended || atEnd(), time: () => v.currentTime, moving: () => !v.paused && !v.seeking && v.readyState > 2, speed: () => v.playbackRate, rate: x => { if (v.playbackRate !== x) v.playbackRate = x; },
        where: () => ({ start: 0, end: v.duration, pos: atEnd() ? v.duration : v.currentTime }), seek(x, stay) { v.currentTime = Math.max(0, Math.min(x, v.duration - .1)); if (!stay) v.play().catch(() => {}); }
      });
      if (restoredEnd) started();
    };
    t.api = {
      mute: m => { v.muted = m; }, muted: () => v.muted, volume: x => { v.volume = x / 100; },
      // While a lost file loads again, pausing it would cancel its start. started() applies the pause instead
      paused: () => v.paused, pause: () => { if (!t.api.recovering || v.error) v.pause(); }, play: () => { if (atEnd()) v.currentTime = 0; v.play().catch(() => {}); },
      live() { if (hls?.liveSyncPosition) v.currentTime = hls.liveSyncPosition; v.play().catch(() => {}); },
      stats() {
        const q = v.getVideoPlaybackQuality?.(), b = v.buffered;
        return [v.videoWidth + 'x' + v.videoHeight, q && q.droppedVideoFrames + ' dropped', b.length && Math.max(0, b.end(b.length - 1) - v.currentTime).toFixed(1) + ' s buffer'];
      },
      stop() { hls?.destroy(); v.onerror = null; v.removeAttribute('src'); v.load(); if (src) URL.revokeObjectURL(src); t.el.classList.remove('tune'); }
    };
    // Firefox can still report playing after the error. Only what plays after loading again counts
    v.onplaying = () => { if (!live() || !hls && waiting) return; had = true; if (!hls) { tries = 0; t.api.recovering = false; } started(); }; for (const e of ['play', 'pause', 'seeked']) v.addEventListener(e, () => { if (live() && t.playing) { clock(t); poke(); } });
    if (own) { v.onerror = bad; v.src = src = URL.createObjectURL(file); }
    else if (/\.m3u8$/i.test(new URL(t.ref).pathname) && window.MediaSource) {  // also where the browser says it can play these itself: that player fails on more broadcasts and cannot jump to live
      try { await lib('https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.min.js', 'sha384-OYXwUsBNRex9vwWB4Qxhv5BJQXmysScivKT6Q/AC3xiCOcczxtUcVMrTZ4DbM7M2'); } catch { if (!live()) return; if (!v.canPlayType('application/vnd.apple.mpegurl')) return bad(); v.onerror = bad; v.src = t.ref; return; }
      if (!live()) return;
      hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 30, backBufferLength: 30, enableWorker: true });
      hls.on(Hls.Events.ERROR, (_, e) => { if (e.frag) busy = false; if (e.fatal) (e.type === Hls.ErrorTypes.NETWORK_ERROR ? lost() : bad()); });
      // An encoder that restarts begins its segment numbers and its clock again. The player then waits for
      // moments that never come, often without any error, so the stream is opened again.
      const lastSegment = new Map();
      let still = 0, pos = 0, busy = false;
      const reopen = () => {
        lastSegment.clear(); still = 0; busy = false;
        setTimeout(() => {
          if (!live()) return;
          v.autoplay = !v.paused;
          hls.loadSource(t.ref);
        }, 0);
      };
      hls.on(Hls.Events.FRAG_LOADING, () => { busy = true; });
      hls.on(Hls.Events.LEVEL_LOADED, (_, { level, details }) => {
        if (!live() || !details?.live) return;
        const previous = lastSegment.get(level);
        // Polls can repeat the same segment or alternate between two stale servers.
        // Reopening those playlists only replays the last few seconds.
        const advanced = previous == null || details.endSN > previous;
        if (advanced) lastSegment.set(level, details.endSN);
        // Two servers of one stream may be a few segments apart, so without a lost connection it takes more
        if (details.endSN < previous - (tries ? 0 : 5)) return reopen();
        // Standing still for ten seconds with nothing on its way, while the playlist goes on
        if (!had || busy || v.paused || v.readyState > 2 || v.currentTime !== pos) { still = 0; pos = v.currentTime; }
        else if (previous == null || !advanced) return;
        else if (!still) still = Date.now();
        else if (Date.now() - still >= 10000) reopen();
      });
      hls.on(Hls.Events.FRAG_LOADED, () => { busy = false; if (tries && live()) { tries = 0; say(t, ''); } });
      hls.loadSource(t.ref); hls.attachMedia(v);
    } else { v.onerror = () => v.error?.code === 3 ? bad() : lost(); v.src = t.ref; }
  }
}

// Ask the Worker for a single compatible public media source.
function safeDiscoveredMedia(u) {
  const where = u.hostname + u.pathname;
  return !/doubleclick|googlesyndication|googletagmanager|adservice|adnxs|adform|taboola|outbrain|amazon-adsystem|criteo/i.test(u.hostname)
    && !/(^|[./_-])(ads?|adbox|advert[a-z]*|analytics|tracking|pixel|banner|sponsor[a-z]*|avatars?|profile|account|login|signup|comments?|chat|widget|captcha|recaptcha|thumbnails?|poster|logo)(?=$|[./_-])/i.test(where)
    && !/\.(png|jpe?g|webp|gif|svg|ico|avif|css|m?js|json|woff2?|ttf|pdf)$/i.test(u.pathname);
}
function apparentPlayer(u) {
  return /(^|[./_-])(embed|emb|player|video)(?=$|[./_-])/i.test(u.hostname + u.pathname);
}
function discoverCandidate(raw, type) {
  if (typeof raw !== 'string' || raw.length > 1500) return null;
  let u; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.origin === location.origin || !safeDiscoveredMedia(u)) return null;
  const i = parse(u.href);
  if (!i || i.error || i.kind === 'site' || i.kind === 'local') return null;
  if (type === 'file') return i.kind === 'file' ? i : null;
  if (i.kind !== 'other') return i;
  if (type !== 'embed' && (type !== 'legacyEmbed' || !apparentPlayer(u))) return null;
  const e = parse('embed:' + u.href);
  return e.error ? null : e;
}
function discoveryResult(r, page) {
  if (!r || typeof r !== 'object' || r.shown === null) return null;
  const title = tidy(r.title, 90);
  const list = k => Array.isArray(r[k]) ? r[k].slice(0, 12) : [];
  // Legacy /find responses and ordinary pages: select ONE best candidate,
  // never silently treat unrelated media or alternate encodings as servers.
  for (const [urls, type] of [[list('players'), 'known'], [list('frames'), 'known'], [list('files'), 'file'], [list('embeds'), 'legacyEmbed'], [list('players'), 'legacyEmbed']]) {
    for (const raw of urls) {
      const info = discoverCandidate(raw, type);
      if (info) return { title, info };
    }
  }
  const w = parse('window:' + page);
  return w.error ? null : { title, info: w };
}
async function findVideo(url) {
  try {
    const response = await fetch(SET.rooms.replace(/\/+$/, '') + '/find?url=' + encodeURIComponent(url), { signal: AbortSignal.timeout(9000) });
    if (!response.ok) return null;
    return discoveryResult(await response.json(), url);
  } catch { return null; }
}

/* Files from this device. They are never uploaded: everyone plays their own copy */
// A file belongs to its tile. Name and byte count are only shared metadata.
// Files chosen before are remembered, so a tile that comes back does not ask again. Two different ones that look the same are not guessed
const chosen = new Map();
function remember(ref, file) {
  // Even matching modification times do not identify a file across folders.
  // A restored tile can safely reuse the original File object.
  const previous = chosen.get(ref);
  chosen.set(ref, previous === undefined || previous === file ? file : null);
  return file;
}
function pickFiles(f) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'video/*,audio/*,.mkv'; i.multiple = true;
  i.onchange = () => { if (i.files.length) f([...i.files]); }; i.click();
}
function addFiles(list) {
  if (locked()) return;
  const ok = list.filter(f => /^(video|audio)\//.test(f.type) || /\.(mkv|flac|m4a|opus)$/i.test(f.name));
  if (!ok.length) return toast('Only video and sound files can be added.');
  for (const f of ok) {
    // A 200-unit name can expand to 1800 characters when URL-encoded.
    // Drop a lone surrogate if the length limit splits an emoji.
    const n = tidy(f.name, 200).replace(/[\uD800-\uDFFF]/gu, '') || 'File';
    add(`local:${f.size}:${encodeURIComponent(n)}`, false, f);
  }
}

/* Players that the companion extension moves for us: Kick, Bilibili, Vimeo, Dailymotion, and sites in their own window */
const DRIVEN = /^https:\/\/(player\.kick\.com|(player|www)\.bilibili\.com|(player\.)?vimeo\.com|geo\.dailymotion\.com)$/;
function driven(t, s, send) {
  if (!s || !Number.isFinite(s.t) || !Number.isFinite(s.r)) return;
  const now = performance.now(), f = t.far, at = now - Math.max(0, Math.min(1000, Date.now() - s.at));
  if (f && now < f.deaf && (s.p !== f.p || Math.abs(s.t - f.t) > 2)) return;  // sent before our last command arrived
  t.far = { t: s.t, d: +s.d || 0, p: !!s.p, r: s.r, m: !!s.m, w: !!s.w, live: !!s.live, at, deaf: f?.deaf || 0, ad: !!s.ad, moves: !s.live && !s.still && !s.ad && s.d > 0 };
  if (t.far.moves) t.main = { pos: s.t, d: s.d }; else if (!s.ad) t.main = null;
  if (!t.api) {
    const tell = (k, x, set) => { send({ k, x }); if (set) Object.assign(t.far, set, { deaf: performance.now() + 500, at: performance.now() }); };
    const time = () => t.far.t + (t.far.p || t.far.w ? 0 : (performance.now() - t.far.at) / 1000 * t.far.r);
    t.api = {
      mute: m => tell('mute', m, { m }), muted: () => t.far.m, volume: x => tell('volume', x / 100),
      paused: () => t.far.p, moving: () => !t.far.p && !t.far.w, time, speed: () => t.far.r,
      pause: () => tell('pause', null, { p: true, t: time() }), play: () => tell('play', null, { p: false }), live: () => tell('live')
    };
    clearTimeout(t.timer); t.playing = true; sound(t); paint(); changed();
  }
  const a = t.api, has = !!a.where;
  if (t.far.moves && !has) Object.assign(a, {
    where: () => ({ start: 0, end: t.far.d, pos: Math.min(t.far.d, a.time()) }),
    rate: r => { if (t.far.r !== r) tell2('rate', r, { t: a.time(), r }); },
    seek(x, stay) { x = Math.max(0, Math.min(x, t.far.d - .1)); tell2('seek', x, { t: x }); if (!stay && t.far.p) a.play(); }
  });
  else if (!t.far.moves && has) { delete a.where; delete a.rate; delete a.seek; }
  function tell2(k, x, set) { send({ k, x }); Object.assign(t.far, set, { deaf: performance.now() + 500, at: performance.now() }); }
  if (!f || f.p !== t.far.p || Math.abs(t.far.t - f.t - (f.p ? 0 : (at - f.at) / 1000 * f.r)) > 1) { clock(t); poke(); }
  if (document.hidden) beat();  // timers slow down in a covered window, messages do not
}
addEventListener('message', e => {
  if (!e.data?.mvState || !DRIVEN.test(e.origin)) return;
  const t = tiles.find(t => inner(t) === e.source); if (t && !t.api?.stats) driven(t, e.data.mvState, m => whisper(t, { mvDo: m }));
});

let bridge = false;
const link = m => window.postMessage({ mvLink: m }, location.origin);
const wants = () => { if (bridge) link({ k: 'want', list: tiles.filter(t => t.kind === 'site').map(t => ({ id: t.sid, host: new URL(t.ref).hostname, url: t.ref })) }); };
const plainPath = u => { try { const x = new URL(u); return x.hostname + x.pathname.replace(/\/$/, ''); } catch { return ''; } };
function useOriginal(t) {
  const url = t.page || t.from || t.ref;
  if (!url || !/^https?:\/\//.test(url)) return;
  if (guest() || !['embed', 'other'].includes(t.kind)) return popup(url);
  const info = parse('window:' + url);
  if (!info || info.error) return popup(url);
  const label = t.label;
  t.page = url; replacePlayer(t, info, label); mount(t); changed(); openSite(t);
}
function openSite(t) {
  t.moved = false; card(t);
  if (bridge) { wants(); link({ k: 'open', id: t.sid, url: t.ref }); }
  else popup(t.ref, Math.min(1280, screen.availWidth - 80), Math.min(760, screen.availHeight - 80));
}
function card(t) {
  const c = t.card ||= document.createElement('div'), on = !!t.far, checking = on && Date.now() - t.seen > 6000;
  const quiet = t.joined === 'yes' && Date.now() - t.joinedAt > 8000, key = [t.label, on, checking, bridge, t.moved, guest(), t.inside, t.far?.p, t.far?.ad, t.joined, quiet].join(); if (t.cardKey === key) return c;
  const p = document.createElement('p'), b = document.createElement('button'), h = document.createElement('b');
  t.cardKey = key; c.className = 'site'; h.textContent = t.label; b.type = 'button'; b.className = 'main';
  b.textContent = t.moved ? 'Follow the host' : on ? 'Show its window' : 'Open original website'; b.onclick = () => openSite(t);
  p.textContent = t.moved ? 'The host moved to another page, like the next episode.'
    : checking ? 'Checking whether the video is still connected…'
    : on && t.far.ad ? (guest() ? 'An ad is playing. You catch up with the others afterwards.' : 'An ad is playing. The others wait until it is over.')
    : on && t.far.p ? 'Paused in its own window.'
    : on ? 'Playing in its own window. Pause and move it from here or there, everyone in the session follows the host.'
    : t.inside ? `A possible video frame on ${t.inside} needs permission. Stay on the original page, start the video, then click the Samecast extension button there again. Do not open the frame's site separately.`
    : t.joined === 'no' ? 'This page could not be connected. Click the Samecast button of your browser on it once more, and allow it when your browser asks.'
    : t.joined ? (quiet ? 'Connected, but no video was found yet. Start it there. If it already plays, click the Samecast button on that page once more.' : 'Connected. Start the video in its window.')
    : bridge ? 'Opens in its own window, with your own account. The first time on each site, start the video there and click the Samecast button of your browser.'
    : 'No verified in-page player is available. Watch on the original website without an extension; the optional companion can synchronize supported players.';
  c.replaceChildren(h, p, b); return c;
}
addEventListener('message', e => {
  const m = e.source === window && e.origin === location.origin && e.data?.mvSite; if (!m) return;
  if (m.k === 'ready') { bridge = true; boostLook(); wants(); tiles.forEach(t => t.kind === 'site' && card(t)); return; }
  if (m.k === 'offer') return offered(m);
  const t = tiles.find(t => t.kind === 'site' && t.sid === m.id); if (!t) return;
  if (m.k === 'joined' || m.k === 'refused') { t.joined = m.k === 'joined' ? 'yes' : 'no'; t.joinedAt = Date.now(); t.inside = ''; card(t); return; }
  if (m.k === 'gone') return siteGone(t);
  if (m.k === 'inside') { t.inside = tidy(m.host, 60); card(t); return; }
  if (m.k !== 'state') return;
  t.probe = 0; t.seen = Date.now(); const first = !t.api;
  driven(t, m.s, x => link({ k: 'do', id: t.sid, m: x }));
  const there = plainPath(m.url);
  if (there && guest()) { if (there === plainPath(t.ref)) t.moved = false; }
  else if (there && there !== plainPath(t.ref) && new URL(m.url).hostname.split('.').slice(-2).join() === new URL(t.ref).hostname.split('.').slice(-2).join()) {
    // Same site, other page: the next episode. The rest of the address stays out, it can hold private codes
    t.ref = 'https://' + there; t.url = (t.url.startsWith('window:') ? 'window:' : '') + t.ref; changed();
  }
  t.inside = m.inside || '';
  if (m.title && !guest() && tidy(m.title, 90) !== t.label) name(t, tidy(m.title, 90));
  card(t); if (first) paint();
});
// Addresses added by the button end up in shared links, so codes that look private stay out
function publicUrl(raw) {
  const u = new URL(raw); u.username = u.password = '';
  for (const [k, v] of [...u.searchParams]) if (/token|auth(?!or)|sess|secret|passw|pwd|signature|jwt|csrf|nonce|api_?key|credential|ticket|e-?mail/i.test(k) || /^(sid|key|sig|code|state|pass|otp)$/i.test(k)
    || /^[\w.+\/=-]{32,}$/.test(v) && /\d/.test(v) && /[a-z]/.test(v) && /[A-Z]/.test(v) || /^[0-9a-f]{32,}$/i.test(v)) u.searchParams.delete(k);
  if (!/^#!?\/[^=]*$/.test(u.hash)) u.hash = '';  // some sites keep the page itself there
  return u.href.replace(/[\s,]/g, encodeURIComponent);
}
// The person is looking at the other page now, so wait until they are back
const later = text => document.hidden ? addEventListener('visibilitychange', () => toast(text), { once: true }) : toast(text);
// The extension's button was clicked on a page that is not here yet
function offered(m) {
  if (!Number.isInteger(m.tab) || !/^https:\/\//.test(m.url)) return;
  const discard = () => link({ k: 'discard', tab: m.tab });
  if (guest()) { discard(); return later('Only the host can add pages to the session.'); }
  let url; try { url = publicUrl(m.url); } catch { discard(); return; }
  const own = parse(url); if (!own || own.error) { discard(); return later(own?.error || 'That page could not be added.'); }
  if (!/^(other|site|file)$/.test(own.kind)) { if (add(own.url)) later('Added. This one plays here, so you can close its page.'); discard(); return; }
  const info = parse('window:' + url), label = tidy(m.title, 90) || info.label;
  let t = tiles.find(t => (['other', 'file', 'embed', 'frame', 'site'].includes(t.kind)) && publicUrl(t.kind === 'site' ? t.ref : t.page || t.from || t.url.replace(/^embed:/, '')) === url);  // shown in the grid until now
  if (t && t.kind !== 'site') { t.page = null; replacePlayer(t, info, label); layout(); mount(t); }
  else if (!t) { const had = tiles.length; if (!add('window:' + url) || tiles.length === had) { discard(); return; } t = tiles[had]; }
  name(t, label); changed();  // tells the extension about this tile before it is connected
  link({ k: 'took', tab: m.tab, id: t.sid });
}
link({ k: 'hi' });  // the extension may have started first
function siteGone(t) { t.joined = t.inside = ''; t.seen = t.probe = 0; t.far = t.main = t.cur = t.api = null; t.playing = false; card(t); clock(t); paint(); poke(); }
setInterval(() => { for (const t of tiles) if (t.kind === 'site') {
  // A silent window may only be slowed down by the browser, for example when it is covered and paused. Ask before giving up on it
  const now = Date.now(), quiet = now - t.seen;
  if (t.api && quiet > 6000 && !t.probe) { t.probe = now; link({ k: 'do', id: t.sid, m: { k: 'ask' } }); }
  if (t.api && quiet > 8000 && now - t.probe > 1800) siteGone(t);
  else card(t);
} }, 1500);

/* Staying close to live */
// Every broadcast has its own normal delay. Learn the smallest one, then correct only when the player drifts past it
const late = t => (t.lag == null ? '' : t.lag.toFixed(1) + ' s behind live') + (guest() && t.off != null ? `\n${Math.abs(t.off).toFixed(2)} s ${t.off < 0 ? 'behind' : 'ahead of'} host` : '');
const relearn = t => { t.best = t.lag = null; t.slow = 0; t.rewound = t.fast = false; };
function chase(t, now = Date.now()) {
  let d = null;
  try { d = t.playing ? t.api?.behind?.() ?? null : null; } catch {}
  try { if (t.api?.rate && t.playing && t.api.paused()) t.rewound = true; } catch {}
  const before = t.lag; t.lag = d;
  if (d == null || !opt.edge || guest() || t.lined) return;
  if (t.api.rate && before != null && d - before > 5) t.rewound = true;
  if (t.rewound) return;
  if (t.best == null || d < t.best) t.best = Math.max(0, d);
  const over = d - t.best;
  if (t.fast) { if (over < 1.5) { t.fast = false; t.api.rate(1); } return; }
  t.slow = over > 4 ? (t.slow | 0) + 1 : 0;
  if (t.slow < 3) return;
  if (t.api.rate && over < 25) { t.fast = true; t.api.rate(1.25); }
  else if (!t.halt && now - (t.jumped || 0) > 60000) { t.jumped = now; t.slow = 0; t.api.live(); }
}

// Players report their position a few times per second, and each report is noticed a little late, never early.
// So among the last reports, the one furthest ahead is the most accurate
function fine(t) {
  const v = t.api.time(), now = performance.now() / 1000, rate = t.api.speed?.() || 1;
  if (!t.api.moving()) { t.cur = null; return v; }
  const at = v - now * rate; let c = t.cur;
  // After a jump or a change of speed, the first position may be a picture that still loads, so counting starts with the next one
  if (!c || c.rate !== rate || v < c.v || at < c.ahead - 1 || at > c.ahead + .3) t.cur = { rate, v, at: now, seen: [], ahead: at };
  else if (c.v !== v) {
    c.v = v; c.at = now; c.seen.push(at); if (c.seen.length > 8) c.seen.shift();
    c.ahead = Math.max(...c.seen);
  }
  c = t.cur;
  return Math.max(v, c.ahead + Math.min(now, c.at + 1.2) * rate);
}
// True once there are enough reports since the last jump or change of speed
const sureOf = t => (t.cur?.seen.length || 0) >= 5;
// Loading a new position while paused can look like playing. Twitch does not tell them apart, so there the position has to advance
const runs = t => t.api.moving() && (!!t.api.rate || (t.cur?.seen.length || 0) >= 2);
async function sharpen(set) {
  for (const end = Date.now() + 1600; Date.now() < end && !set.every(t => !t.api?.moving?.() || (t.api.where(), !t.cur || sureOf(t)));) await new Promise(r => setTimeout(r, 40));
}

/* Pause and rewind */
const clockText = x => { x = Math.max(0, Math.round(x)); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, s = String(x % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
const canMove = t => t.playing && t.api?.where;

// Twitch's live player cannot go back, but the recording of the current broadcast can
const CLIENT_ID = SET.twitch;
const clientId = () => CLIENT_ID || store.get('twId', '');
const token = () => store.get('twToken', '');
async function helix(path) {
  const res = await fetch('https://api.twitch.tv/helix/' + path, { headers: { Authorization: 'Bearer ' + token(), 'Client-Id': clientId() } });
  if (res.status === 401) { store.set('twToken', ''); twitchBox(); throw new Error('Your Twitch connection expired. Connect again in Settings.'); }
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
async function ready(t) {
  if (!canMove(t)) return false;
  if (!t.isLive || t.cast) return true;
  if (t.kind !== 'tw') {
    if (!t.api.where().locked) return true;
    toast(`${t.label}: the streamer turned off rewinding.`); return false;
  }
  if (!token()) { $('opts').open = true; $('twGo').scrollIntoView({ block: 'center' }); toast('Connect Twitch once in Settings to pause and rewind Twitch lives.'); return false; }
  const run = t.run;
  try { await recording(t); return t.run === run; } catch (e) { toast(e.message); return false; }
}
async function seek(t, to) {
  if (locked()) return;
  if (lineup && t.lined) {
    // A scrub or chapter selection is absolute even when this tile stopped hours ago.
    if (t !== lineup.ref) lineShift(to + t.epoch - t.trim - eventNow()); else lineShift(0);
    return clock(t);
  }
  poke();
  if (!await ready(t)) return clock(t);
  if (!t.isLive) { const w = t.api.where(); t.api.seek(Math.max(0, Math.min(to, w.end - 1)), t.api.paused()); poke(); return clock(t); }
  const w = t.api.where(), normal = t.kind === 'tw' ? (t.lag || 5) : (t.best || 0);
  if (to >= w.end - normal - 2) return goLive(t);
  t.api.seek(Math.max(w.start, to), t.api.paused());
  clock(t); poke();
  if (t.kind !== 'tw') { const run = t.run; setTimeout(() => { if (t.run === run && canMove(t) && t.rewound && Math.abs(t.api.where().pos - to) > 15) toast(`${t.label}: this stream did not allow going back that far.`); }, 4000); }
}
async function skip(t, by) {
  if (locked() || !canMove(t)) return;
  if (t.kind === 'tw' && !await ready(t)) return;
  if (lineup && t.lined) { lineShift(t === lineup.ref ? 0 : by); return clock(t); }
  return seek(t, t.api.where().pos + by);
}
async function toggle(t, want) {
  if (locked()) return;
  if (t.api?.recovering) {  // not playing now, but it can still be told how to come back
    if (lineup && t.lined) return linePause(!lineup.still);
    t.restorePaused = !t.restorePaused;
    if (t.restorePaused) t.api.pause();
    return pauseLook();
  }
  if (!t.api?.pause || !t.playing) return;
  if (lineup && t.lined && want !== true && ended(t)) {
    const group = tiles.filter(o => o.lined);
    if (group.every(ended)) {
      // Restart from the first shared frame, preserving the existing offsets.
      const start = Math.max(...group.map(o => o.epoch - o.trim + (o.api.where().start || 0)));
      lineup.wait = lineup.still = false; lineup.grace = Date.now() + 2500;
      lineShift(start - eventNow());
      return;
    }
  }
  const is = lineup && t.lined ? lineup.still : t.api.paused() || ended(t);
  if (want === is) return;
  if (lineup && t.lined) { linePause(!is); setTimeout(() => clock(t), 300); return; }
  if (!is) {
    if (t.kind === 'tw' && !t.past) t.halt = { at: Date.now(), lag: t.lag || 5 };
    t.api.pause();
    if (t.kind === 'tw' && !t.past && !token()) toast('Paused. Without Twitch connected in Settings, it will resume at live.');
  } else if (t.kind === 'tw' && !t.past && t.halt && t.cast && Date.now() - t.halt.at > 2000) t.api.seek(t.api.where().pos);
  else if (t.finishedBack && ended(t)) t.api.seek(0, false);
  else t.api.play();
  poke(); setTimeout(() => clock(t), 300);
}
function goLive(t) { if (locked() || !canMove(t) || !t.isLive) return; if (t.lined) { lineLive(); return clock(t); } relearn(t); t.nudge = null; t.hold = 0; try { t.api.live(); } catch {} clock(t); poke(); }
// Twitch pauses players that are covered, even by a shadow (up to 90 px). Restart them once they are visible again
const COVERS = '#scChapters,#menu:not([hidden]),#opts[open]>div,#line:not([hidden]),#toast:not([hidden]),:fullscreen #desk';
function againLook() {
  const last = store.get('last', ''), n = groups(last.replace(/^#s=|&.*$/g, '')).length, b = $('again');
  b.hidden = !n; b.textContent = n > 1 ? `Reopen your last ${n} streams` : 'Reopen your last stream'; b.onclick = () => load(last);
}
let covers = 0;
function uncover() {
  if (document.hidden || !tiles.some(t => t.kind.startsWith('tw'))) return;
  const all = !!document.querySelector('dialog[open]'), over = [...document.querySelectorAll(COVERS)].map(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e).boxShadow === 'none' ? 0 : 90; return { left: r.left - s, right: r.right + s, top: r.top - s, bottom: r.bottom + s }; }), now = Date.now();
  if (over.length < covers) for (const t of tiles) t.tries = 0;  // something closed: worth asking again
  covers = over.length;
  for (const t of tiles) if (t.kind.startsWith('tw')) {
    const r = over.length ? t.el.getBoundingClientRect() : null;
    if (all || r && over.some(o => o.left < r.right && o.right > r.left && o.top < r.bottom && o.bottom > r.top + BAR)) { t.covered = now; continue; }
    const wait = [400, 900, 2000, 5000, 10000][t.tries || 0];
    if (!wait || now - (t.covered || 0) < 300 || !t.api?.stuck || now - (t.asked || 0) < 1500 || !(t.hid || t.want)) continue;
    if (now - Math.max(t.covered || 0, t.ready || 0, t.tried || 0) < wait) continue;
    t.tried = now;
    try {
      if (t.api.stuck()) { t.tries = (t.tries || 0) + 1; t.api.again(); }
      else { t.hid = false; t.tries = 0; }
    } catch {}
  }
}
setInterval(uncover, 200);
function clock(t) {
  const { time, gone, tog, now } = t.ui, bar = t.bar, move = canMove(t);
  put(time, 'hidden', !move);
  if (t.isLive || !t.chapters) t.ui.chapter.hidden=true;
  else if (!move && t.api?.where) chapterClock(t,t.api.where().pos);
  if (!move) return put(gone, 'hidden', true);
  let w, still; try { w = t.api.where(); still = t.api.paused() || ended(t); } catch { return; }
  // A tile's button controls the whole line-up, even after this tile finishes.
  if (!t.isLive) {
    if (lineup && t.lined) still = lineup.still || (still && tiles.every(o => !o.lined || ended(o)));
    icon(tog, still ? 'play' : 'pause', still ? 'Resume' : 'Pause');
    put(now,'disabled',true); put(now,'title',''); now.classList.remove('on');
    put(now,'textContent',clockText(t.scrub ? +bar.value : w.pos)+' / '+clockText(w.end));
    put(gone, 'hidden', true); put(bar, 'disabled', false);
    chapterClock(t,t.scrub ? +bar.value : w.pos);
    return span(t, 0, w.end, w.pos, now.textContent);
  }
  const usual = t.kind === 'tw' ? 0 : t.best || 0, back = Math.max(0, w.end - (t.scrub ? +bar.value : w.pos) - usual);
  const behind = t.kind === 'tw' ? !!t.past || !!t.halt : still || (t.rewound && back > 3 && !(t.lined && (lineup?.live || lineup?.ref)));
  if (t.kind !== 'tw' && t.rewound && !still && !t.scrub && back <= 3 && t.best != null) t.rewound = false;
  const known = t.kind !== 'tw' || t.cast, text = known && (behind || t.scrub) ? '-' + clockText(back) : '';
  icon(tog, still ? 'play' : 'pause', still ? 'Resume' : 'Pause');
  const go = text ? text + ' Go live' : 'Go live';
  put(now, 'textContent', behind || text ? go : 'Live'); put(now, 'disabled', false); now.classList.toggle('on', !behind); put(now, 'title', 'Jump to the newest moment');
  put(gone, 'hidden', !behind); put(gone, 'textContent', guest() ? (still ? 'Paused by the host' : text ? text + ' behind live' : 'Rewound') : go);
  put(bar, 'disabled', !known);
  if (known) span(t, Math.floor(w.start), w.end, w.pos, behind ? clockText(back) + ' behind live' : 'Live');
}
function span(t, from, to, at, text) {
  const bar = t.bar;
  if (!t.scrub) { put(bar, 'min', String(from)); put(bar, 'max', String(Math.ceil(to))); bar.value = at; }
  bar.style.setProperty('--p', (100 * (bar.value - bar.min) / (bar.max - bar.min || 1)).toFixed(2));
  if (bar.getAttribute('aria-valuetext') !== text) bar.setAttribute('aria-valuetext', text);
}
setInterval(() => { if (!document.hidden) { tiles.forEach(clock); pauseLook(); } }, 1000);
const pauseLook = (p = allPaused()) => icon($('bPause'), p ? 'play' : 'pause', (p ? 'Resume all' : 'Pause all') + ' (Shift+Space)');
const allPaused = () => { const c = tiles.filter(t => t.api?.recovering || t.playing && t.api?.paused); return c.length > 0 && c.every(t => { try { return t.api.recovering ? t.restorePaused : t.api.paused() || ended(t); } catch { return false; } }); };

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
function backFromTwitch() {
  const a = store.get('twAuth', null), h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
  if (!a || !(h.has('access_token') || q.has('error'))) { if (h.has('access_token')) history.replaceState(null, '', location.pathname); return null; }
  store.set('twAuth', null);
  history.replaceState(null, '', location.pathname);
  if (h.get('access_token') && h.get('state') === a.state) { store.set('twToken', h.get('access_token')); store.set('twFollows', /user:read:follows/.test(h.get('scope') || '')); toast('Twitch connected.'); }
  else toast('Twitch was not connected. Try again from Settings.');
  return a.hash;
}

/* Background */
const THEMES = [['Dusk', '#2a2b3d'], ['Graphite', '#26272a'], ['Lagoon', '#173b40'], ['Moss', '#2f3a2a'], ['Plum', '#40263a'], ['Fog', '#dcdfe4']];
const look = Object.assign({ bg: THEMES[0][1], dim: 45, blur: 0, url: '', file: false }, store.get('look', {}));
const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
const shelf = mode => new Promise((ok, no) => {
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
  try {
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

/* YouTube chapters */
const chapterCache = new Map();
function chapterRows(rows, end) {
  if (!Array.isArray(rows) || rows.length < 3 || rows.length > 500 || rows[0]?.at !== 0) return [];
  const result = [];
  for (const row of rows) {
    if (!Number.isFinite(row?.at) || typeof row.title !== 'string' || !row.title.trim() ||
        (result.length && row.at - result.at(-1).at < 10) || row.at > end - 9.5) return [];
    result.push({at:row.at, title:row.title.trim().slice(0,160)});
  }
  return result;
}
function parseChapters(description, end) {
  const rows = [];
  for (const line of description.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:[-*•]\s*)?[\[(]?(?:(\d{1,3}):)?(\d{1,2}):([0-5]\d)[\])]?(?:\s+|\s*[-–—|:]\s*)(.+)$/);
    if (!m || (m[1] && +m[2] >= 60)) continue;
    const at = +(m[1] || 0)*3600 + +m[2]*60 + +m[3];
    if (!rows.length && at !== 0) continue;
    if (!at && rows.length) break;
    rows.push({at,title:m[4].replace(/^[-–—|:]\s*/, '')});
  }
  return chapterRows(rows,end);
}
function chapterIndex(rows,pos) {
  let i = 0;
  while (i+1 < rows.length && rows[i+1].at <= pos) i++;
  return i;
}
function chapterData(id) {
  if (!ytKey()) return Promise.resolve([]);
  if (!chapterCache.has(id)) {
    if (chapterCache.size >= 100) chapterCache.delete(chapterCache.keys().next().value);
    const request = ytGet('videos',{id,part:'snippet',fields:'items(snippet/description)'})
      .then(items => parseChapters(items[0]?.snippet?.description || '',Infinity))
      .catch(() => { if (chapterCache.get(id) === request) chapterCache.delete(id); return []; });
    chapterCache.set(id,request);
  }
  return chapterCache.get(id);
}
let chapterMenu = null;
function chapterTrigger(t) { return t.ui.chapter || t.ui.now; }
function closeChapters() {
  if (!chapterMenu) return;
  chapterMenu.node.remove(); chapterTrigger(chapterMenu.tile).removeAttribute('aria-expanded'); chapterMenu = null;
}
function resetChapters(t) {
  if (chapterMenu?.tile === t) closeChapters();
  if (t.chapters && t.ui?.now) {
    t.bar.style.removeProperty('mask-image'); t.bar.removeAttribute('title');
    chapterTrigger(t).removeAttribute('aria-label'); chapterTrigger(t).removeAttribute('aria-haspopup');
    chapterTrigger(t).style.removeProperty('cursor'); chapterTrigger(t).title = '';
    t.el.querySelector('.strip b').textContent = tileLabel(t);
  }
  if (t.ui?.chapter) t.ui.chapter.hidden=true;
  t.chapters = null;
}
function askChapters(t) {
  const c = t.chapters;
  if (c?.fallback && !c.rows.length) whisper(t,{mvChapters:{id:c.id,request:c.request}});
}
function acceptChapters(t,c,rows) {
  if (t.chapters !== c || !tiles.includes(t) || t.isLive || !t.api || c.rows.length) return;
  const end = t.api.where().end;
  if (!(end > 0)) { c.apiRows = rows; return; }
  c.rows = chapterRows(rows,end);
  if (!c.rows.length) return;
  c.apiRows = null;
  const reopen = chapterMenu?.tile === t && !chapterMenu.buttons.length;
  if (reopen) closeChapters();
  const gaps = c.rows.slice(1).map(r => {
    const x = (r.at/end*100).toFixed(4)+'%';
    return '#000 calc('+x+' - 1px), transparent calc('+x+' - 1px) calc('+x+' + 1px), #000 calc('+x+' + 1px)';
  });
  t.bar.style.maskImage = 'linear-gradient(to right,#000,'+gaps.join(',')+',#000)';
  chapterTrigger(t).setAttribute('aria-haspopup','dialog'); chapterTrigger(t).style.cursor='pointer'; clock(t);
  if (reopen) showChapters(t);
}
function loadChapters(t,id) {
  if (t.isLive || !/^[\w-]{11}$/.test(id || '')) return resetChapters(t);
  if (t.chapters?.id === id) return;
  resetChapters(t);
  const c = t.chapters = {id,request:Math.random().toString(36).slice(2),rows:[]};
  if (t.ui?.now) {
    chapterTrigger(t).setAttribute('aria-haspopup','dialog'); chapterTrigger(t).style.cursor='pointer';
    chapterTrigger(t).setAttribute('aria-label','Chapters'); chapterTrigger(t).title='Chapters';
    clock(t);
  }
  chapterData(id).then(rows => {
    if (t.chapters !== c || !tiles.includes(t)) return;
    c.apiRows = rows;
    acceptChapters(t,c,rows);
    if (!c.rows.length) { c.fallback=true; askChapters(t); }
  });
}
addEventListener('message', e => {
  const m = e.data?.mvChapterList;
  if (!m || e.origin !== 'https://www.youtube.com') return;
  if (!e.source) return;
  const t = tiles.find(o => o.chapters?.fallback && inner(o) === e.source), c = t?.chapters;
  if (!c || m.request !== c.request || m.id !== c.id) return;
  const rows = Array.isArray(m.rows) && m.rows.length ? m.rows : parseChapters(typeof m.description === 'string' ? m.description.slice(0,6000) : '',Infinity);
  acceptChapters(t,c,rows);
  if (m.checked && !c.rows.length && chapterMenu?.tile === t && chapterMenu.status)
    chapterMenu.status.textContent='No usable chapter list returned. Paste the timestamps below.';
});
function chapterClock(t,pos) {
  const c = t.chapters;
  if (t.ui.chapter) put(t.ui.chapter,'hidden',!c || guest());
  if (!c) return;
  if (!c.rows.length && c.apiRows?.length && t.api.where().end > 0) {
    const rows = c.apiRows; c.apiRows = null; acceptChapters(t,c,rows);
  }
  if (!c.rows.length) return;
  const i = chapterIndex(c.rows,pos), title = c.rows[i].title;
  put(t.el.querySelector('.strip b'),'textContent',title+' · '+tileLabel(t));
  put(chapterTrigger(t),'title','Chapters · '+title+'  [ / ]');
  put(t.bar,'title',title);
  const label = 'Chapters, '+title+', '+t.ui.now.textContent;
  if (chapterTrigger(t).getAttribute('aria-label') !== label) chapterTrigger(t).setAttribute('aria-label',label);
  if (chapterMenu?.tile === t && chapterMenu.index !== i) {
    chapterMenu.index = i;
    chapterMenu.buttons.forEach((b,j)=>{ b.style.background=j===i?'#504c82':'transparent'; b.setAttribute('aria-current',String(i===j)); });
  }
}
function showChapters(t) {
  const open = chapterMenu?.tile === t; closeChapters();
  if (open || !t.chapters) return;
  const node = document.createElement('section'), r = chapterTrigger(t).getBoundingClientRect();
  node.id='scChapters'; node.setAttribute('role','dialog'); node.setAttribute('aria-label','Video chapters');
  node.style.cssText='position:fixed;z-index:9999;box-sizing:border-box;width:min(350px,94vw);max-height:min(390px,60vh);overflow:auto;padding:8px;background:#292a3c;color:white;border:1px solid #535569;border-radius:12px;box-shadow:0 8px 32px #0005';
  const buttons = t.chapters.rows.map(row=>{
    const b=document.createElement('button'); b.type='button';
    b.style.cssText='display:flex;gap:12px;align-items:baseline;width:100%;text-align:left;white-space:normal;overflow-wrap:anywhere;justify-content:flex-start;height:auto;padding:10px;color:inherit;border:none;border-radius:7px;cursor:pointer';
    const stamp=document.createElement('span'); stamp.style.cssText='color:#c3c8ff;font-variant-numeric:tabular-nums;flex:none';
    stamp.textContent=clockText(row.at); b.append(stamp,document.createTextNode(row.title));
    b.onclick=()=>{closeChapters(); chapterTrigger(t).focus();
      if (t.playing !== false) seek(t,row.at);
      else if (!locked() && t.api?.seek) { t.api.seek(row.at); poke(); }};
    node.append(b); return b;
  });
  let status, input;
  if (!buttons.length) {
    const c=t.chapters;
    status=document.createElement('p'); status.style.cssText='margin:5px 5px 10px;font-size:14px;line-height:1.45';
    status.textContent=t.boost ? 'Checking YouTube for chapters…' : 'Paste timestamps from the description or install the updated companion to look them up.';
    input=document.createElement('textarea'); input.placeholder='0:00 Introduction\n1:00 Main topic\n2:00 Summary'; input.setAttribute('aria-label','Chapter timestamps');
    input.style.cssText='display:block;box-sizing:border-box;width:100%;height:90px;padding:8px;border-radius:6px;color:white;background:#1e1e2c;font:14px monospace';
    const apply=document.createElement('button'); apply.type='button'; apply.textContent='Use timestamps'; apply.className='main'; apply.style.marginTop='8px';
    apply.onclick=()=>{
      const rows=parseChapters(input.value,t.api.where().end);
      if (!rows.length) { status.textContent='Start at 0:00 and include at least three titles, each at least 10 seconds apart.'; return; }
      acceptChapters(t,c,rows);
    };
    node.append(status,input,apply);
    if (t.boost) {
      c.fallback=true;
      whisper(t,{mvChapters:{id:c.id,request:c.request,lookup:true}});
      setTimeout(()=>{if (chapterMenu?.node===node && status.textContent.startsWith('Checking')) status.textContent='Chapter lookup timed out. Try again or paste timestamps below.';},10000);
    }
  }
  (document.fullscreenElement || document.body).append(node);
  node.style.left=Math.max(4,Math.min(r.right-node.offsetWidth,innerWidth-node.offsetWidth-5))+'px';
  node.style.top=Math.max(4,r.bottom+node.offsetHeight+6<innerHeight?r.bottom+5:r.top-node.offsetHeight-5)+'px';
  chapterMenu={tile:t,node,buttons,status}; chapterTrigger(t).setAttribute('aria-expanded','true');
  chapterClock(t,t.api.where().pos);
  const active=buttons[chapterMenu.index] || input; active.focus({preventScroll:true}); node.scrollTop=active.offsetTop-node.clientHeight/2;
  node.onkeydown=e=>{
    if (e.key==='Escape') { closeChapters(); chapterTrigger(t).focus(); }
    else if (buttons.length && ['ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault(); buttons[buttons.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)]?.focus();
    }
    e.stopPropagation();
  };
  node.onfocusout=e=>{if(e.relatedTarget && !node.contains(e.relatedTarget) && e.relatedTarget!==chapterTrigger(t)) closeChapters();};
}
addEventListener('pointerdown',e=>{
  if (chapterMenu && !chapterMenu.node.contains(e.target) && !chapterTrigger(chapterMenu.tile).contains(e.target)) closeChapters();
});
addEventListener('resize',closeChapters);

/* Volume booster */
const inner = t => t.fit.querySelector('iframe')?.contentWindow;
const whisper = (t, m) => { const f = t.fit.querySelector('iframe'); try { f?.contentWindow.postMessage(m, new URL(f.src).origin); } catch {} };
let booster = false;
function boost(t) { if (t.boost) whisper(t, { mvBoost: Math.max(1, t.vol / 100) }); }
const PLAYERS = /^https:\/\/(www\.youtube(-nocookie)?\.com|(player|clips)\.twitch\.tv)$/;
addEventListener('message', e => {
  if (!e.data || e.data.mvBoost !== 'ready' || !PLAYERS.test(e.origin)) return;
  const t = tiles.find(t => inner(t) === e.source); if (!t) return;
  const earsChanged = t.ears !== !!e.data.mvEars;
  t.ears = !!e.data.mvEars; if (earsChanged && t.lined) lineShow(); askChapters(t); t.boost = booster = true; t.range.max = 300; t.range.value = t.vol; boost(t); volume(t); boostLook();
});
function volume(t) { const o = t.el.querySelector('.strip output'); o.hidden = !t.api; put(o, 'textContent', t.vol + '%'); t.range.style.setProperty('--p', t.vol / t.range.max * 100); }
function boostLook() {
  const s = $('boState');
  if (booster) { s.textContent = 'Installed. Kick, Bilibili and streaming sites stay in time with the session, streams can be matched by sound, and volume sliders go up to 300%. Quiet and normal sounds only get louder; peaks that would distort are held back.'; return; }
  if (bridge) { s.textContent = 'Companion installed. Open a supported player to check sound matching and volume boost.'; return; }
  s.textContent = 'Optional for advanced synchronization, sound matching and volume up to 300%. Public embeds and allowed media files play without it. For advanced features: ';
  const a = document.createElement('a'); a.href = 'samecast-companion.zip'; a.download = ''; a.textContent = 'download it'; s.append(a, ', unzip it, then open the extensions page in Chrome, Edge or Brave, enable Developer mode and load the unpacked folder. In Firefox, open about:debugging#/runtime/this-firefox and load manifest.json as a temporary add-on for this browser session. Click its button on a video page to connect it to Samecast. A tab-wide booster extension works here too, but raises every stream together.');
}
boostLook();

/* Sound and quality */
function sound(t) { volume(t); boost(t); try { t.api?.volume(Math.min(100, t.vol)); t.api?.mute(t.muted || !awake()); t.told = Date.now(); } catch {} }
// Browsers block sound until the first click or key press on the page
const awake = () => navigator.userActivation?.hasBeenActive ?? touched;
let touched = false, silent = true, hinted = false;
function wake() {
  touched = true;
  if (silent && awake()) { silent = false; tiles.forEach(sound); }
}
for (const e of ['pointerup', 'keydown']) addEventListener(e, () => setTimeout(wake), true);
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
  if (t.api) sound(t); else if (t.kind === 'kick') mount(t);
  paint();
}
// Changing quality blurs the picture, so a stream is only lowered after it has been small for a while
const LOWER_AFTER = 10000;
let lowerTimer;
const lowered = t => opt.small !== 'keep' && t.smallAt != null && Date.now() - t.smallAt >= LOWER_AFTER;
function quality(t) { if (t.playing) try { const all = +opt.quality || 0, sm = lowered(t) ? +opt.small : 0; t.api?.small?.(all && sm ? Math.min(all, sm) : all || sm); } catch {} }
function sizes() {
  for (const t of tiles) if (!focus || t === focus) t.smallAt = null; else t.smallAt ??= Date.now();
  clearTimeout(lowerTimer);
  const next = opt.small === 'keep' ? [] : tiles.filter(t => t.smallAt != null && !lowered(t)).map(t => t.smallAt + LOWER_AFTER - Date.now());
  if (next.length) lowerTimer = setTimeout(() => { layout(); tiles.forEach(quality); sizes(); }, Math.min(...next) + 50);
}

/* Tiles */
const I = {
  plus: '<path d="M12 5v14M5 12h14"/>', focus: '<rect x="3" y="5" width="12" height="14" rx="2"/><path d="M19 5h2M19 12h2M19 19h2"/>', side: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
  pause: '<path d="M9 5v14M15 5v14"/>', play: '<path d="M7 4.5v15l12-7.5z"/>', back: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5"/><path d="M10 9.5v5M13.2 9.5h1.6v5h-1.6z"/>', live: '<path d="M5 5l9 7-9 7zM18 5v14"/>',
  line: '<path d="M12 3v18M4 7h5M4 12h5M4 17h5M15 7h5M15 12h5M15 17h5"/>', dot: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.7 4.7a10.3 10.3 0 0 0 0 14.6M19.3 4.7a10.3 10.3 0 0 1 0 14.6"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.4-3.4 2.8-5 6-5s5.600 1.600 6 5M16 5.200a3.200 3.200 0 0 1 0 5.600M18 14.400c1.800.7 2.800 2.200 3 4.600"/>', chat: '<path d="M4 5h16v11H11l-4.500 3.500V16H4z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>', split: '<rect x="4" y="4" width="16" height="7" rx="1.500"/><rect x="4" y="13" width="16" height="7" rx="1.500"/>', out: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', prev: '<path d="M14.500 6l-6 6 6 6"/>', next: '<path d="M9.500 6l6 6-6 6"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13M10 11v5.500M14 11v5.500"/>', send: '<path d="M5 12h13M12 5.500l6.500 6.500-6.500 6.500"/>', full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  off: '<path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/>', on: '<path d="M4 9v6h4l5 4V5L8 9zM17 9q3 3 0 6M20 6q5 6 0 12"/>',
  big: '<path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6"/>', grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
  re: '<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>'
};
const svg = i => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[i]}</svg>`;
function icon(b, i, label, of) {
  if (b.dataset.i !== i || !b.querySelector('svg')) { b.querySelector('svg')?.remove(); b.insertAdjacentHTML('afterbegin', svg(i)); b.dataset.i = i; }
  if (label) { const full = of ? `${label}: ${of}` : label; put(b, 'title', label); if (b.getAttribute('aria-label') !== full) b.setAttribute('aria-label', full); }
}
function make(info) {
  const t = { ...info, id: ++seq, sid: crypto.randomUUID?.() || String(Math.random()), muted: !!(opt.solo && focus), auto: !!(opt.solo && focus), vol: 80, playing: false };
  const el = t.el = document.createElement('article');
  el.className = 'tile';
  const key = (k, icon, cls = '') => `<button type="button" data-k="${k}" class="${cls}"><svg viewBox="0 0 24 24" aria-hidden="true">${I[icon]}</svg></button>`;
  el.innerHTML = `<div class="fit"></div><div class="strip" draggable="true"><b></b><button type="button" data-k="original" hidden aria-label="Open original website"><svg viewBox="0 0 24 24" aria-hidden="true">${I.out}</svg></button><pre class="stats" hidden></pre>
    <div class="time" hidden><button type="button" class="tog q"></button><button type="button" class="b30 q" title="Back 30 seconds">-30</button><button type="button" class="b10 q" title="Back 10 seconds">-10</button><input class="q" type="range" step="1" aria-label="Position in the stream"><button type="button" class="fwd q" title="Forward 10 seconds">+10</button><button type="button" class="now"></button></div>
    <span class="gone" hidden></span><input class="vol q" type="range" min="0" max="100" value="80"><output class="q"></output>${key('re', 're', 'x q')}${key('big', 'big', 'q')}${key('del', 'x', 'q')}<button type="button" class="chapter" hidden></button>${key('mute', 'on')}</div>`;
  { const n = document.createElement('div'); n.className = 'note'; n.hidden = true; if (t.kind.startsWith('tw')) el.querySelector('b').after(n); else el.append(n); }  // a note over the player would pause Twitch
  t.fit = el.querySelector('.fit'); t.noteEl = el.querySelector('.note'); t.range = el.querySelector('.vol');
  t.k = Object.fromEntries([...el.querySelectorAll('[data-k]')].map(b => [b.dataset.k, b]));
  t.range.oninput = () => { t.vol = +t.range.value; if (t.muted && t.vol) setMuted(t, false); else sound(t); };
  t.k.mute.onclick = () => setMuted(t, !t.muted);
  t.k.re.onclick = () => { if (t.kind === 'other') t.looked = false; mount(t); };
  t.k.original.onclick = () => useOriginal(t);
  t.k.big.onclick = () => setFocus(focus === t ? null : t);
  t.k.del.onclick = () => remove(t);
  const q = c => el.querySelector(c), bar = q('.time input');
  t.bar = bar;
  q('.tog').onclick = () => toggle(t);
  q('.b30').onclick = () => skip(t, -30); q('.b10').onclick = () => skip(t, -10); q('.fwd').onclick = () => skip(t, 10);
  q('.now').onclick = () => goLive(t);
  q('.chapter').onclick = () => showChapters(t);
  bar.oninput = () => { t.scrub = true; clock(t); };
  bar.onchange = () => { t.scrub = false; seek(t, +bar.value); };
  const strip = t.strip = el.querySelector('.strip');
  t.ui = { time: q('.time'), gone: q('.gone'), tog: q('.tog'), now: q('.now'), chapter:q('.chapter') };
  // The path is fixed when the click starts. A button's icon may be replaced before the click gets here
  strip.onclick = e => { if (t !== focus && !e.composedPath().some(x => x.matches?.('button,input,a'))) setFocus(t); };
  for (const x of [t.range, bar]) { x.onpointerdown = () => { strip.draggable = false; }; x.onpointerup = x.onpointercancel = () => { strip.draggable = true; }; }
  strip.ondragstart = e => { if (e.target !== strip || guest()) return e.preventDefault(); drag = t; e.dataTransfer.setData('text/x-tile', t.id); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => stage.classList.add('busy')); };
  strip.ondragend = () => { drag = null; stage.classList.remove('busy'); };
  el.ondragover = e => { if (drag && drag !== t) { e.preventDefault(); el.classList.add('drop'); } };
  el.ondragleave = () => el.classList.remove('drop');
  el.ondrop = e => {
    el.classList.remove('drop');
    if (!drag || drag === t) return;
    e.preventDefault(); e.stopPropagation();
    const a = tiles.indexOf(drag), b = tiles.indexOf(t);
    [tiles[a], tiles[b]] = [t, drag];  // the DOM stays the same: moving an iframe reloads it
    if (focus === t) focus = drag; else if (focus === drag) focus = t;
    changed();
  };
  name(t, t.label);
  return t;
}
let drag = null;
function tileLabel(t) {
  if (!['tw', 'twvod', 'yt'].includes(t.kind)) return t.label;
  const copies = tiles.filter(o => o.kind === t.kind && o.ref === t.ref);
  return copies.length > 1 && copies.includes(t) ? '#' + (copies.indexOf(t) + 1) + ' ' + t.label : t.label;
}
function name(t, s) {
  if (s) t.label = s;
  t.el.querySelector('.strip b').textContent = tileLabel(t);
  t.el.setAttribute('aria-label', tileLabel(t));
}
function popup(url, w = 420, h = 720, x, y) {
  x ??= screenX + Math.max(0, outerWidth - w - 24); y ??= screenY + 70;
  const p = window.open('', '_blank', `popup,width=${Math.round(w)},height=${Math.round(h)},left=${Math.round(x)},top=${Math.round(y)}`);
  if (p) { p.opener = null; p.location.replace(url); p.focus(); return; }
  toast('Your browser blocked the new window. Allow pop-ups for this site, or use a tab.', 'Open in a tab', () => { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click(); });
}
function say(t, text, link, own) {
  t.noteEl.hidden = !text; t.noteEl.textContent = text; t.noteEl.classList.remove('calm');
  if (text && link) { const a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Open the original'; t.noteEl.append(' ', a);
    if (own) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Play in its own window';
      b.onclick = () => { const q = t.el.getBoundingClientRect(); popup(link, Math.max(480, q.width), Math.max(320, q.height), screenX + q.left, screenY + q.top + outerHeight - innerHeight); };
      t.noteEl.append(b);
    }
  }
}
function add(text, restoring, localFile, place) {
  if (guest() && !restoring) {
    if (!speak(text)) return 0;
    if (localFile) {
      const queue = net.suggestedFiles ??= [];
      queue.push({ url: text, file: localFile });
      if (queue.length > MAX) queue.shift();
    }
    toast('Sent to the host.'); return 1;
  }
  const bad = []; let n = 0, pending = 0;
  for (const part of text.split(/[\s,]+(?=\S)/).filter(s => s.trim())) {
    const info = parse(part);
    if (!info) continue;
    if (info.at && ytKey()) { fromChannel(info.at); n++; pending++; continue; }
    if (info.error) { bad.push(info.error); continue; }
    if (tiles.length >= MAX) { bad.push(`${MAX} streams is the limit.`); break; }
    const t = make(info);
    if (place) {
      [t.back, t.restorePaused] = place;
      t.finishedBack = place[3] === true;
      if (place[2]) t.sid = place[2];  // guests keep this player mounted while the host reloads
    }
    if (info.kind === 'local') t.localFile = localFile ? remember(t.ref, localFile) : chosen.get(t.ref);
    if (/^(other|file|embed)$/.test(info.kind)) { const h = new URL(info.kind === 'embed' ? info.ref : info.url).host; if (restoring) t.ask = h; else trust(h); }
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

/* Replace a discovered player or open a page in its own window without replacing the tile. */
function replacePlayer(t, info, label) {
  Object.assign(t, { start: 0, back: null, restorePaused: null, file: null, from: null, ask: null, looked: true, room: null, card: null, cardKey: null, joined: '', moved: false, inside: '', seen: 0, want: false, hid: false, over: false, before: null, low: null }, info);
  if (info.kind === 'file') t.from = t.page;
  if (['file', 'embed', 'other'].includes(info.kind)) t.ask = new URL(info.ref).host;
  if (t.kind.startsWith('tw')) t.el.querySelector('.strip b').after(t.noteEl); else t.el.append(t.noteEl);
  t.fit.removeAttribute('style'); t.at = null; rooms.get(t)?.remove(); rooms.delete(t);
  name(t, label || info.label);
}
function paintOriginalControl(t) {
  t.k.original.hidden = t.kind === 'site' || (!t.page && !['other', 'embed'].includes(t.kind));
}

/* Layout */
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
function arrange(n, big, W, H, side, rail) {
  const PX = W < 700 ? 8 : 12, PB = W < 700 ? 8 : 12;
  W -= PX * 2; H -= PB;
  const out = (rects, grip) => ({ rects: rects.map(([x, y, w, h]) => [x + PX, y, w, h]), grip: grip == null ? null : grip + PX });
  if (n < 2) return out(n ? place(1, 0, 0, W, H) : []);
  if (big < 0) return out(place(n, 0, 0, W, H));
  let main, rest, grip = null;
  if (W < H * 1.1) {
    const mh = Math.min(W * 9 / 16 + BAR, H * .7), mw = (mh - BAR) * 16 / 9;
    main = [(W - mw) / 2, 0, mw, mh]; rest = place(n - 1, 0, mh + GAP, W, H - mh - GAP);
  } else {
    const m = n - 1; let mw, mh, rw;
    if (rail == null && m > 1) {
      for (let col = m > 5 ? 2 : 1; ; col++) {
        const rows = Math.ceil(m / col), share = h => ((h - GAP * (rows - 1)) / rows - BAR) * 16 / 9 * col + GAP * (col - 1);
        mh = Math.min(H, (W - GAP * col + 16 / 9 * (BAR + col * (GAP * (rows - 1) / rows + BAR))) / (16 / 9 * (1 + col / rows)));
        mw = (mh - BAR) * 16 / 9; rw = share(mh);
        if (rw / col > 100 || col > 3) break;  // with many players on a small screen, one more column keeps the small ones watchable
      }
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
// Height of the bar above each player, and how much controls grow on large screens
let BAR = 42, scale = 1;
function rescale() {
  scale = Math.round(Math.max(1, Math.min(2.4, innerWidth / 1920, innerHeight / 940)) * 20) / 20;
  BAR = Math.round((innerWidth < 700 || innerHeight < 500 ? 36 : 42) * scale);
  document.documentElement.style.setProperty('--u', scale); document.documentElement.style.setProperty('--h', BAR / scale + 'px');
}
const calm = matchMedia('(prefers-reduced-motion:reduce)');
let sized = store.get('sized', false);
let base = null, baseN = 0, settle;
function layout(animate, hold) {
  clearTimeout(settle);
  if (hold && base) settle = setTimeout(layout, 250);
  rescale();
  if (!tiles.length) {  // centred in the window, as long as it stays clear of the chat
    const s = stage.getBoundingClientRect(), c = $('chat').hidden ? null : $('chat').getBoundingClientRect(), beside = c && c.left >= s.right - 1 ? innerWidth - s.right : 0;
    $('empty').style.paddingLeft = 20 + Math.max(0, Math.min(beside, s.width - 660 * scale)) / scale + 'px';
  }
  const W = stage.clientWidth, H = stage.clientHeight;
  const { rects, grip } = arrange(tiles.length, focus ? tiles.indexOf(focus) : -1, W, H, opt.side, opt.rail);
  if (tiles.length && (!hold || !base || baseN !== tiles.length)) {
    const [, , w, h] = arrange(tiles.length, 0, W, H, opt.side, opt.rail).rects[0], bw = Math.min(w, (h - BAR) * 16 / 9);
    base = [bw, bw * 9 / 16]; baseN = tiles.length;
  }
  tiles.forEach((t, i) => {
    const r = rects[i].map(Math.round), [x, y, w, h] = r, o = t.r, s = t.el.style;
    // Players choose quality from their size in device pixels. Small ones keep their real size, for readable buttons, but get a higher pixel ratio
    const tw = t.kind.startsWith('tw'), site = t.kind === 'site', ph = h - BAR, [mw, mh] = tw ? [400, 300] : [200, 200];  // minimum sizes set by Twitch and YouTube
    // Keep YouTube's viewport and CSS zoom stable across both drag and settle.
    // Changing either can repaint the entire embedded player, even with lowering off.
    const key = focus && opt.small === 'keep' && t.kind.startsWith('yt')
      ? [t.kind, t === focus, tiles.length, opt.quality, window.devicePixelRatio].join() : null;
    // Once the resize is over, a picture that would be stretched a lot, or rendered far too large, gets its real size back
    const have = t.size ? t.size[0] * t.zoom : 0, off = !hold && !+opt.quality && (w > have * 1.25 || have > base[0] * 2.2);
    const fixed = !!(key && !off && t.viewport === key && t.at && t.size);
    const up = Math.max(1, mw / w, mh / ph), [fw, fh] = site ? [w, ph] : fixed || (hold && !key && t.size) ? t.size : [Math.round(w * up), Math.round(ph * up)];
    const aim = +opt.quality ? +opt.quality / fh / (window.devicePixelRatio || 1) : Math.max(1, base[0] / fw);
    const z = fixed ? t.zoom : tw || site ? 1 : +Math.max(.3, Math.min(10, lowered(t) ? Math.min(1, aim) : aim)).toFixed(3), id = [t.kind, ...r, fw, fh, z, BAR].join();
    t.viewport = key; t.zoom = z;
    if (t.at === id) return;
    t.at = id; t.size = [fw, fh];
    t.covered = Date.now();
    s.left = x + 'px'; s.top = y + 'px'; s.width = w + 'px'; s.height = h + 'px';
    const k = Math.min(w / fw, ph / fh), dx = (w - fw * k) / 2, dy = BAR + (ph - fh * k) / 2, f = t.fit.style;
    if (!fixed) { f.width = fw + 'px'; f.height = fh + 'px'; }
    if (site) { f.zoom = 1; f.transform = 'none'; f.left = '0px'; f.top = BAR + 'px'; }  // cards fill the tile below the bar, without video-quality zoom
    else if (tw) { f.transform = 'none'; f.zoom = k; f.left = dx / k + 'px'; f.top = dy / k + 'px'; }  // Twitch pauses players scaled with a transform
    else { f.left = '0px'; f.top = '0px'; if (!fixed) f.zoom = z; f.transform = `translate(${dx / z}px,${dy / z}px) scale(${k / z})`; }
    t.el.classList.toggle('wide', w / scale >= 1180); t.el.classList.toggle('mid', w / scale < 620); t.el.classList.toggle('slim', w / scale < 480); t.el.classList.toggle('tiny', w / scale < 330);
    if (animate && !tiles.some(t => t.kind.startsWith('tw')) && o && o.join() !== r.join() && !calm.matches) t.el.animate([{ transform: `translate(${o[0] - x}px,${o[1] - y}px) scale(${o[2] / w},${o[3] / h})` }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    t.r = r;
  });
  const g = $('grip'); g.hidden = grip == null;
  if (grip != null) { g.style.left = Math.round(grip) - 4 + 'px'; g.style.top = '0'; g.style.bottom = '0'; g.classList.toggle('new', !sized); }
}
function paint() {
  for (const t of tiles) {
    const lab = (b, s) => { const full = `${s}: ${t.label}`; put(b, 'title', s); if (b.getAttribute('aria-label') !== full) b.setAttribute('aria-label', full); };
    icon(t.k.mute, t.muted ? 'off' : 'on', (t.muted ? 'Unmute' : 'Mute') + (t.kind === 'kick' && !t.api ? ' (reloads)' : ''), t.label);
    icon(t.k.big, t === focus ? 'grid' : 'big', t === focus ? 'Back to grid' : 'Make large', t.label);
    lab(t.k.re, 'Reload'); lab(t.k.del, 'Remove'); lab(t.range, 'Volume');
    t.k.mute.hidden = t.range.hidden = !t.api; volume(t); if (t.kind === 'kick') t.k.mute.hidden = false; t.k.re.hidden = t.kind === 'site';
    paintOriginalControl(t);
    t.k.big.hidden = tiles.length < 2;
    put(t.strip, 'title', tiles.length > 1 && t !== focus ? 'Click to make large, drag to swap' : '');
  }
  $('empty').hidden = tiles.length > 0;
  { const m = tiles.some(t => !t.muted), b = $('bMute'); icon(b, m ? 'on' : 'off', (m ? 'Mute all' : 'Unmute all') + ' (M)'); }
  const few = tiles.length < 2;
  icon($('bView'), focus ? 'grid' : 'focus', focus ? 'All the same size (G)' : 'One large, the rest beside it (1 to 9)');
  $('bView').hidden = $('bLine').hidden = few; $('bSide').hidden = few || !focus;
  $('bChat').querySelector('.badge')?.remove();
  if (unread && !opt.chat) { const n = document.createElement('span'); n.className = 'badge'; n.textContent = unread; $('bChat').append(n); }
  $('bHost').querySelector('.t').textContent = net ? 'Session' : 'Watch together'; $('bHost').setAttribute('aria-pressed', !!net);
  document.body.classList.toggle('guest', guest()); document.body.classList.toggle('tw', tiles.some(t => t.kind.startsWith('tw'))); document.body.classList.toggle('home', !tiles.length);
  $('url').placeholder = guest() ? 'Suggest a link to the host' : 'Add a link'; $('hUrl').placeholder = guest() ? 'Suggest a link to the host' : 'Paste a video or live link';
  $('oSolo').checked = opt.solo; $('oEdge').checked = opt.edge; $('oSmall').value = opt.small; $('oQual').value = opt.quality; $('oStats').checked = opt.stats; $('deco').hidden = !opt.stats;
}
const rooms = new Map(); let tab = null, tabFor = null;
function room(t) {
  if (t.kind === 'tw') return { src: `https://www.twitch.tv/embed/${t.ref}/chat?darkpopout&parent=${HOST}`, pop: `https://www.twitch.tv/popout/${t.ref}/chat?popout=`, site: 'https://www.twitch.tv/login' };
  if (t.kind === 'kick') return { pop: `https://kick.com/popout/${t.ref}/chat`, site: 'https://kick.com' };
  if (t.room) return { src: `https://www.youtube.com/live_chat?v=${t.room}&embed_domain=${HOST}&dark_theme=1`, pop: `https://www.youtube.com/live_chat?is_popout=1&v=${t.room}`, site: 'https://www.youtube.com' };
  return null;
}
let shownTab = null;
function arrows() {
  const r = $('tabs'), more = r.scrollWidth - r.clientWidth, end = r.scrollLeft >= more - 2;
  $('tPrev').hidden = $('tNext').hidden = r.scrollWidth <= r.clientWidth + ($('tPrev').hidden ? 0 : 60);
  $('tPrev').disabled = r.scrollLeft <= 2; $('tNext').disabled = end;
}
$('tabs').onscroll = arrows;
$('tabs').onwheel = e => { if (!e.deltaX && e.deltaY) { e.preventDefault(); $('tabs').scrollLeft += e.deltaY; } };
for (const [id, d] of [['tPrev', -1], ['tNext', 1]]) $(id).onclick = () => $('tabs').scrollBy({ left: d * $('tabs').clientWidth * .75, behavior: calm.matches ? 'auto' : 'smooth' });
new ResizeObserver(arrows).observe($('chat'));
$('cWhy').onclick = () => { const h = $('cHelp'); h.hidden = !h.hidden; $('cWhy').setAttribute('aria-expanded', !h.hidden); };
const beside = new Set();
const SPLIT = 4, onScreen = t => opt.chat && (opt.split ? beside.has(t) : tab === t);
function bring(t) {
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
  const show = on => { $('chat').hidden = !on; $('bChat').setAttribute('aria-pressed', on); };
  if (!opt.chat) {
    show(false);
    for (const el of rooms.values()) el.remove();
    return rooms.clear();
  }
  const all = [...(net ? [SES] : []), ...tiles.filter(room)], big = focus || tiles[0];
  for (const t of beside) if (!all.includes(t)) beside.delete(t);
  if (big !== tabFor && tab !== SES && all.includes(big)) { tabFor = big; if (!opt.split) tab = big; }
  if (!all.includes(tab)) tab = [...beside].pop() || all[0] || null;
  if (opt.split && tab && !beside.size) for (const t of [tab, ...all.filter(t => t !== tab)].slice(0, 3)) beside.add(t);
  if (opt.split && tab && !beside.has(tab)) tab = [...beside].pop();
  const shown = all.filter(onScreen), split = opt.split && all.length > 1;
  for (const [t, el] of rooms) if (!all.includes(t)) { el.remove(); rooms.delete(t); }
  show(!!tab);
  $('chat').classList.toggle('split', split); $('chat').classList.toggle('two', split && shown.length > 2);
  $('cSplit').hidden = all.length < 2; $('cSplit').setAttribute('aria-pressed', split);
  const row = $('tabs'), at = row.scrollLeft;
  row.replaceChildren(...all.map(t => {
    const b = document.createElement('button'), on = shown.includes(t); b.type = 'button'; b.setAttribute('role', 'tab');
    b.title = t === SES ? 'Session' + (unread && !on ? ` (${unread})` : '') : t.label;
    b.textContent = b.title.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+(?=\S)/u, '');
    b.setAttribute('aria-selected', on);
    b.onclick = () => {
      if (split && on && beside.size > 1) { beside.delete(t); if (tab === t) tab = [...beside].pop(); }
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
  if (chapterMenu && !tiles.includes(chapterMenu.tile)) closeChapters();
  for (const t of tiles) if (['tw', 'twvod', 'yt'].includes(t.kind)) name(t);
  if (bridge) wants();
  mix();
  sizes(); chat(); layout(true); paint(); tiles.forEach(quality);
  lineShow();
  const h = guest() ? '#join=' + net.code : hash(); mine = h; history.replaceState(null, '', h || location.pathname + location.search);
  if (tiles.length && !guest()) store.set('last', h);
  if (!tiles.length) againLook();
  if (net?.role === 'host') publish(true);
  store.set('opt', opt);
}

/* Line up streams of the same event */
let lineup = null;  // { e: clock time at `at`, at, still, ref }
const picked = new Set(), clockNow = () => Date.now() / 1000;
const eventNow = () => lineup.still ? lineup.e : lineup.e + (Date.now() - lineup.at) / 1000 * (lineup.anchor?.api?.speed?.() || 1);
const canLine = t => t.playing && t.api?.where && t.api.paused;
const liveClock = t => clockNow() - (t.lag || 5);
function epoch(t) {
  const w = t.api.where();
  if (t.kind === 'tw') return t.cast.t0 / 1000;
  if (t.isLive) return Math.min(...tiles.filter(o => o.isLive && o.zero != null && work(o) === work(t)).map(o => o.zero));
  return null;
}
const work = t => t.kind.startsWith('yt') ? 'yt:' + (t.kind === 'yt' ? t.ref : t.room || t.sid) : t.kind + ':' + t.ref;
const lead = t => Math.min(t.best || 4, 20);
const edge = t => t.isLive && t.kind !== 'tw' ? epoch(t) + t.api.where().end - lead(t) : t.kind === 'tw' ? clockNow() - 45 : Infinity;
async function lineStart(taped0) {
  if (lineStart.busy) return;
  lineStart.busy = true;
  try { await sharpen(tiles.filter(t => picked.has(t) && canLine(t))); await lineBegin(taped0); } finally { lineStart.busy = false; }
}
async function lineBegin(taped0) {
  const list = tiles.filter(t => picked.has(t) && canLine(t));
  if (list.length < 2) return toast('Pick at least two streams that are playing.');
  const near = list.filter(t => t.kind === 'tw' && !t.past);
  const shown = t => t.kind === 'tw' && !t.past ? liveClock(t) : t.isLive ? epoch(t) + t.api.where().pos : Infinity;
  // A Twitch live cannot be delayed, so it stays live only if it is the furthest behind
  let ref = taped0 !== true && near.length === 1 && list.every(t => t === near[0] || Math.max(shown(t), edge(t)) >= shown(near[0]) - 1) ? near[0] : null;
  if (!ref && near.length && !token()) { $('line').hidden = true; await ready(near[0]); return; }  // keep the choice, and uncover the settings
  if (!ref) for (const t of near) if (!await ready(t)) { picked.delete(t); lineShow(); if (picked.size < 2) return; }
  const set = tiles.filter(t => picked.has(t) && canLine(t)); if (set.length < 2) return;
  const taped = !ref && set.some(t => t.kind === 'tw' && !t.past);
  const trimOf = t => t.isLive || t.kind === 'tw' ? t.trim || 0 : 0, clocks = set.map(t => shown(t) - trimOf(t)).filter(isFinite);
  if (ref?.trim) { for (const t of set) if (t !== ref) t.trim = +((t.trim || 0) - ref.trim).toFixed(2); ref.trim = 0; }
  const e = ref ? liveClock(ref) : clocks.length ? Math.min(taped ? clockNow() - 100 : clockNow(), Math.max(...clocks), ...set.map(t => edge(t) - trimOf(t))) : clockNow();
  const starts = new Map();
  for (const t of set) if (!t.isLive && t.kind !== 'tw') starts.set(work(t), Math.min(starts.get(work(t)) ?? Infinity, e - t.api.where().pos));
  let jumped = false;
  for (const t of set) {
    t.epoch = t === ref ? null : epoch(t) ?? starts.get(work(t));
    t.trim ||= 0; if (!t.isLive && t.kind !== 'tw') t.trim = 0; t.rewound = true; t.fast = false; t.hold = 0; t.manualAt = 0; t.fixes = t.pushes = t.exact = 0; t.aimed = t.parked = false; t.goal = t.asked = t.pausedTarget = null; t.lined = true;
    if (t.kind === 'tw' && t !== ref && !t.past) { t.api.seek(e + t.trim - t.epoch); t.hold = Date.now() + 6000; }
    if (t.api.paused()) t.api.play();
    if (t.isLive && t.kind !== 'tw' && shown(t) - t.trim < e - 1.5 && edge(t) - t.trim - e < 8) { t.api.live(); jumped = true; }
  }
  clearInterval(lineup?.timer); clearInterval(lineup?.fine);
  lineup = { timer: setInterval(lineTick, 200), fine: setInterval(() => { for (const t of tiles) if (t.lined && t.playing) try { fine(t); } catch {} }, 60), e: isFinite(e) ? e : clockNow(), at: Date.now(), still: false, ref, grace: Date.now() + 3000 };
  // Identical YouTube VODs already have a shared timeline. Follow the audible copy.
  lineup.copies = set.every(t => t.kind === 'yt' && !t.isLive && t.ref && t.ref === set[0].ref);
  // Twitch seeks reload video. Follow one real player instead of chasing a wall clock on both.
  if (lineup.copies || (set.every(t => t.kind === set[0].kind) && ['tw', 'twvod'].includes(set[0].kind) && !ref)) {
    lineup.anchor = set.find(t => !t.muted) || set[0];
    if (lineup.copies) {
      const a = lineup.anchor;
      lineup.e = a.epoch + a.api.where().pos;
      commonSpeed(set, a, Date.now());
      if (!lineup) return;
    }
    for (const t of set) { t.bias = 0; t.driftSince = null; t.manualAt = 0; }
  }
  if (jumped && !ref) lineSettle();
  if (taped) toast('Twitch can only wait for the others in its recording, so this group plays about a minute and a half behind live.');
  lineShow(); poke();
}
// Players land at different distances from live. Hold everyone to the one furthest back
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
async function lineLive() {
  const set = tiles.filter(t => t.lined), tw = set.filter(t => t.kind === 'tw'), on = set.filter(t => t.isLive);
  if (!on.length) return;
  if (lineup.anchor && tw.length === set.length) {
    lineStop();
    for (const t of set) { relearn(t); t.api.live(); }
    poke(); return;
  }
  if (lineup.ref) return toast('These streams are already as live as they can be together.');
  if (tw.length === 1) {
    lineStop(); tw[0].api.live(); for (const t of on) if (t !== tw[0]) { relearn(t); t.api.live(); }
    const mine = lining = {};
    for (let i = 0; i < 40 && lining === mine && (tw[0].past || tw[0].lag == null || on.some(t => !t.api?.moving())); i++) { await new Promise(r => setTimeout(r, 250)); chase(tw[0]); }
    for (const t of on) if (t !== tw[0]) t.best = Math.max(0, t.api.gap?.() ?? 4);
    if (lining === mine && !lineup) { picked.clear(); set.forEach(t => picked.add(t)); await lineStart(); }
    return;
  }
  if (tw.length) { lineup.still = false; for (const t of set) if (t.api.paused()) t.api.play(); lineup.grace = Date.now() + 3000; return lineShift(1e6); }
  for (const t of on) { t.nudge = null; t.api.live(); }
  lineSettle(); lineShow(); poke();
}
let lining = null;
function lineStop() { if (!lineup) return; clearInterval(lineup.timer); clearInterval(lineup.fine); if (lineup.wait) lineResume(); lineup = null; heardNote = ''; for (const t of tiles) if (t.lined) { t.parked = t.lined = t.seekOnly = false; t.off = null; if (t.nudge) pushed(t, t.nudge); } lineShow(); }
// The live stream the others follow may be removed or reloaded. The rest then stay together by themselves
function checkRef() { const r = lineup.ref; if (r && !(r.lined && tiles.includes(r))) { lineup.ref = null; lineShow(); } }
function lineShift(by) {
  checkRef();
  if (lineup.listen && by) lineup.listen.cancelled = true;
  let to = eventNow() + by;
  if (lineup.ref) return toast(`${lineup.ref.label} is live on Twitch, so this group cannot move. Rewind it first, then line up again.`);
  // Stay between the first moment they all have and the end of the longest one. A video that ended waits there and joins again after a rewind
  let first = -Infinity, longest = -Infinity, shortest = Infinity, edgeOf = Infinity, latest;
  for (const t of tiles) if (t.lined && t.epoch != null) {
    const w = t.api?.where?.();
    if (!w) continue;
    const zero = t.epoch - t.trim, start = zero + (w.start || 0);
    if (start > first) { first = start; latest = t; }
    if (t.isLive) { longest = Infinity; edgeOf = Math.min(edgeOf, t.kind === 'tw' ? clockNow() - 45 - t.trim : zero + w.end - (t.best || 4)); }
    else if (w.end > 0 && Number.isFinite(w.end)) { const end = Math.max(start, zero + w.end - 1); longest = Math.max(longest, end); shortest = Math.min(shortest, end); }
    else longest = Infinity;
  }
  if (first > Math.min(shortest, edgeOf)) {
    lineStop();
    return toast('Line Up stopped because these streams have no shared seek window.');
  }
  if (by < 0 && first - to > 2) toast(`${latest.label} starts later than that, so the group is at its first moment.`);
  to = Math.max(first, Math.min(edgeOf, longest > -Infinity ? longest : Infinity, to));
  if (lineup.anchor && by) {
    const past = t => pastEnd(t, to + t.trim - t.epoch);
    if (past(lineup.anchor)) lineup.anchor = tiles.find(t => t.lined && !past(t)) || lineup.anchor;
    for (const t of tiles) if (t.lined) {
      t.manualAt = 0; t.fixes = t.pushes = 0; t.driftSince = null; if (t.nudge) pushed(t, t.nudge);
      t.parked = past(t);
      if (t.parked) {
        const end = t.api.where().end;
        t.hold = Date.now() + 3000;
        t.api.pause();
        t.api.seek(Math.max(0, end - .1), true);
        continue;
      }
      aim(t, to + t.trim - t.epoch, lineup.copies ? 1500 : 3000, lineup.still || (lineup.wait && t !== lineup.anchor));
    }
    lineup.e = to; lineup.at = Date.now(); lineup.grace = Date.now() + 3000; poke(); return;
  }
  lineup.e = to; lineup.at = Date.now(); lineup.settle = 0; lineup.live = false;
  for (const t of tiles) if (t.lined) {
    t.pausedTarget = null; t.hold = 0; t.fixes = t.pushes = 0;
    if (t.nudge) pushed(t, t.nudge);
    // A deliberate rewind can land inside the last second. Background ticks
    // still ignore small timing differences at the end of a recording.
    const target = to + t.trim - t.epoch;
    if (by < 0 && t.api?.seek && ended(t) && beyond(t, target) && !pastEnd(t, target)) {
      lineup.grace = Date.now() + 2000;
      revive(t, Math.max(0, target), lineup.still);
    }
  }
  lineTick(); poke();
}
function linePause(still) {
  if (!lineup || lineup.still === still) return;
  if (lineup.listen) lineup.listen.cancelled = true;
  checkRef(); lineup.e = eventNow(); lineup.at = Date.now(); lineup.settle = 0; lineup.live = lineup.wait = false; lineup.still = still; lineup.grace = Date.now() + 1500;
  if (!still && lineup.ref) return lineStop();
  for (const t of tiles) if (t.lined) {
    t.pausedTarget = null;
    if (t.api?.recovering) t.restorePaused = still;  // it joins the others once it is back, and must not start or stop them then
    if (t.nudge) pushed(t, t.nudge);
    try {
      const target = lineup.e + t.trim - t.epoch;
      if (still) t.api.pause();
      else if (!pastEnd(t, target) && !(ended(t) && beyond(t, target))) {
        t.parked = false;
        t.api.play();
      }
      if (t.ui) clock(t);
    } catch {}
    t.hold = 0;
  }
  poke();
}
function lineTick() {
  if (!lineup) return;
  const set = tiles.filter(t => t.lined);
  if (guest() || set.length < 2) return lineStop();
  checkRef();
  if (lineup.listen) {
    if (stableSound(lineup.listen)) return;
    lineup.listen.cancelled = true;
  }
  if (lineup.anchor) return anchorTick(set);
  if (lineup.settle) { if (Date.now() > lineup.settle) lineSettled(set); return; }
  if (lineup.ref && !lineup.still) { const c = liveClock(lineup.ref); if (Math.abs(c - eventNow()) > .7) { lineup.e = c; lineup.at = Date.now(); } }
  // When every video ended, the clock stops with the last one
  if (!lineup.still && !lineup.ref && set.every(t => canLine(t) && beyond(t, eventNow() + t.trim - t.epoch))) { lineup.e = Math.min(eventNow(), Math.max(...set.map(t => t.epoch - t.trim + t.api.where().end))); lineup.at = Date.now(); }
  for (const t of set) {
    if (t === lineup.ref || !canLine(t)) continue;
    try {
      if (t.isLive && t.kind !== 'tw') t.epoch = epoch(t);
      const to = eventNow() + t.trim - t.epoch, free = Date.now() > (t.hold || 0);
      const finished = ended(t);
      if (finished && beyond(t, to)) continue;
      if (!lineup.still && pastEnd(t, to)) { const w = t.api.where(); if (free && w.pos < w.end - 1.5 && to > w.end) { t.hold = Date.now() + 2500; t.api.seek(w.end - .3); } continue; }
      if (finished) { if (free) { lineup.grace = Date.now() + 2000; revive(t, Math.max(0, to), lineup.still); } continue; }
      const still = t.api.paused() || lineup.still && !runs(t);
      if (Date.now() > lineup.grace && still !== lineup.still) return linePause(still);
      if (still) {
        if (!lineup.still) continue;
        const w = t.api.where();
        t.parked = pastEnd(t, to);
        const target = Math.max(w.start || 0, Math.min(to, w.end > 0 ? w.end : Infinity));
        if (Math.abs(w.pos - target) <= .2) { t.pausedTarget = null; continue; }
        // Count retries against the requested time, even if a live seek window moves.
        if (!t.pausedTarget || Math.abs(t.pausedTarget.to - to) > .2) t.pausedTarget = { to, tries: 0 };
        if (Date.now() > t.hold && t.pausedTarget.tries < 3) {
          t.pausedTarget.tries++; t.hold = Date.now() + 1500; t.api.seek(target, true);
        }
        continue;
      }
      if (!lineup.still) steer(t, to, 1, .05);
    } catch {}
  }
}
function anchorTick(set) {
  const now = Date.now();
  if (!set.includes(lineup.anchor)) return lineStop();
  if (set.some(t => !canLine(t) || t.past?.want != null)) return;
  // The followed recording ended before the others: follow one that still plays
  if (!lineup.copies && !lineup.still && ended(lineup.anchor)) lineup.anchor = set.find(t => !ended(t)) || lineup.anchor;
  const a = lineup.anchor;
  if (lineup.wait && a.api.paused()) { lineup.wait = false; return linePause(true); }
  if (now > lineup.grace && !lineup.wait) {
    for (const t of set) if (now > t.hold && (lineup.still ? runs(t) : t.api.paused() && !t.parked && (lineup.copies || !ended(t)))) return linePause(!lineup.still);  // loading while paused is not playing
  }
  if (lineup.wait && !a.api.moving()) {
    for (const t of set) if (t !== a && t.api.moving() && now >= (t.waitPauseAt || 0)) {
      t.api.pause(); t.waitPauseAt = now + 500;
    }
  }
  if (now < a.hold) return;
  const at = a.api.where().pos + a.epoch - a.trim;
  if (!Number.isFinite(at)) return;
  lineup.e = at; lineup.at = now; a.off = 0;
  // While the followed player loads, the others wait for it. Short hiccups are left alone
  if (!lineup.still && !a.api.moving()) {
    lineup.stall ??= now;
    if (!lineup.wait && now - lineup.stall > 1000 && a.api.where().end - a.api.where().pos > 1) { lineup.wait = true; for (const t of set) if (t !== a) { if (t.nudge) pushed(t, t.nudge); t.api.pause(); } }
    return;
  }
  lineup.stall = null;
  if (lineup.wait) return lineResume();
  if (lineup.copies && !commonSpeed(set, a, now)) return;
  for (const t of set) {
    if (t === a || now < t.hold) continue;
    const to = Math.max(0, at + t.trim - t.epoch), off = t.off = t.api.where().pos - to, far = Math.abs(off);
    if (t.parked) {
      if (pastEnd(t, to)) continue;
      revive(t, to, lineup.still); continue;
    }
    if (lineup.copies) {
      const speed = a.api.speed();
      if (t.manualAt && now < t.manualAt) continue;
      const asked = t.manualAt; t.manualAt = 0;
      if (lineup.still) { if (far <= .05 || moved(t, to)) t.fixes = 0; if (far > .05 && t.fixes < 3) { t.fixes++; aim(t, to, 1500, true); } continue; }
      if (asked && far > .6) { t.nudge = null; t.api.rate(speed); aim(t, to, 1500); continue; }
      steer(t, to, speed, .05, 1);
      continue;
    }
    if (ended(t) && beyond(t, to)) continue;
    if (!lineup.still && beyond(t, to)) { const w = t.api.where(); if (w.pos < w.end - 1.5 && to > w.end) { t.hold = now + 3000; t.api.seek(w.end - .3); } continue; }
    if (ended(t) && !beyond(t, to)) { lineup.grace = now + 2000; revive(t, to, lineup.still); continue; }
    if (t.manualAt) {
      if (now < t.manualAt) continue;
      t.manualAt = 0;
    } else {
      if (lineup.still) {
        if (far < .4) t.fixes = 0;
        else {
          if (!t.goal || t.goal.run || Math.abs(to - t.goal.to) >= .4) t.fixes = 0;
          if (t.fixes < 3) { t.fixes++; aim(t, to, 3500, true); }
        }
        continue;
      }
      if (moved(t, to)) t.fixes = 0;
      if (sureOf(t)) landed(t, off, to);
      if (far < (t.exact > 0 ? .15 : .4)) { t.driftSince = null; t.fixes = 0; if (sureOf(t)) t.exact = 0; continue; }
      if (!t.api.moving() || t.fixes >= 3) continue;
      t.driftSince ??= now;
      if (now - t.driftSince < 1000) continue;
    }
    t.driftSince = null; t.fixes++; if (t.exact > 0) t.exact--;
    aim(t, to, 3500, lineup.still);
  }
}
// Select one shared speed. A request can be ignored or rounded, so only
// announce a change once every player has actually reported the new rate.
function commonSpeed(set, anchor, now) {
  const current = anchor.api.speed();
  let change = lineup.speedChange;
  // Another speed was chosen meanwhile: the latest choice counts
  if (change && current !== change.from && current !== change.target) change = lineup.speedChange = null;
  // A temporary rate belongs to the speed it was calculated for.
  for (const t of set) if (t.nudge && t.nudge.base !== current) pushed(t, t.nudge);
  if (!change && set.every(t => t.nudge || t.api.speed() === current)) return true;
  const fail = () => {
    lineStop();
    toast('Line Up stopped because the players could not use the same speed.');
    return false;
  };
  if (!change) {
    const lists = set.map(t => t.api.rates?.()).filter(list => list?.length);
    const shared = lists.length ? lists[0].filter(r => lists.every(list => list.includes(r))) : [current];
    if (!shared.length) return fail();
    const target = shared.reduce((best, r) => Math.abs(r - current) < Math.abs(best - current) ? r : best);
    change = lineup.speedChange = { from: current, target, attempts: 0, next: now };
    for (const t of set) if (t.nudge) pushed(t, t.nudge);
  }
  if (set.every(t => t.api.speed() === change.target)) {
    lineup.speedChange = null;
    if (change.target !== 1) for (const t of set) t.seekOnly = false;  // speeds work after all
    if (change.from !== change.target) toast(`Line Up switched to ${change.target}× so all copies can play together.`);
    return true;
  }
  // A stall or a hidden tab can suspend ticks. Count only requests actually sent.
  if (now < change.next) return false;
  if (change.attempts >= 3) {
    if (change.target === 1) return fail();
    // A copy that ignored three rate requests should correct by seeking.
    for (const t of set) if (t.api.speed() !== change.target) t.seekOnly = true;
    change.target = 1; change.attempts = 0;
  }
  change.attempts++;
  change.next = now + 2000;
  for (const t of set) if (t.api.speed() !== change.target) t.api.rate(change.target);
  return false;
}
function lineResume() {
  lineup.wait = false; lineup.grace = Date.now() + 1500;
  for (const t of tiles) if (t.lined && t !== lineup.anchor && t.api) { t.hold = 0; if (!beyond(t, lineup.e + t.trim - t.epoch)) t.api.play(); }
}
function nudge(t, d) {
  heardNote = '';
  if (lineup?.listen) lineup.listen.cancelled = true;
  if (lineup?.ref === t) { for (const o of tiles) if (o.lined && o !== t) o.trim = +(o.trim - d).toFixed(2); }
  else t.trim = +((t.trim || 0) + d).toFixed(2);
  if (lineup?.anchor) {
    for (const o of tiles) if (o.lined && o !== lineup.anchor && (t === lineup.anchor || o === t)) {
      o.manualAt = Date.now() + 220; o.fixes = 0; o.hold = 0;
    }
    lineShow(); return;
  }
  for (const o of tiles) { o.fixes = o.pushes = 0; if (o.kind.startsWith('tw')) o.hold = 0; }
  if (lineup) lineShift0(); lineShow();
}
const lineShift0 = () => { if (!lineup.ref) { const live = lineup.live; lineShift(0); if (lineup) lineup.live = live; } };
function lineHint() {
  const live = tiles.filter(t => picked.has(t) && canLine(t) && t.kind === 'tw' && !t.past);
  if (lineup) return;
  $('lGo').textContent = 'Line up';
  $('lHint').textContent = 'Pick streams of the same event. Lives are matched by time, and copies of one video by position. Different videos have no clock, so first put each one at the same moment.';
  if (live.length < 2) return;
  const lag = live.map(t => t.lag);
  const gap = lag.every(x => Number.isFinite(x) && x > 0) ? Math.max(...lag) - Math.min(...lag) : null;
  $('lHint').textContent = (gap != null && live.every(t => t.ref === live[0].ref)
    ? 'Estimated live gap: ' + gap.toFixed(1) + ' s. ' : '') +
    'Sync uses Twitch recordings about 100 seconds behind live. Close this panel to stay live.';
  $('lGo').textContent = 'Sync recordings';
}
function lineShow() {
  if (tiles.length < 2) $('line').hidden = true;
  for (const t of picked) if (!tiles.includes(t)) picked.delete(t);
  if ($('line').hidden) { $('lList').replaceChildren(); return; }
  if (lineup) $('lHint').textContent = lineup.anchor ? 'Following ' + tileLabel(lineup.anchor) + '. Press + on the picture that shows the action late.' : 'Watch for something both show, like a kill or a goal. If one stream shows it late, press + on it.';
  if (lineup?.copies) $('lHint').textContent = 'Same YouTube video. Following ' + tileLabel(lineup.anchor) + ' by playback time. The numbers below are applied offsets.';
  const timed = lineup?.copies && !tiles.filter(t => t.lined).every(t => t.ears);
  $('lEar').textContent = timed ? 'Resync by time' : 'Match by sound';
  $('lEar').hidden = !lineup; $('lEar').disabled = !!hearing || !!lineup?.waiting || !lineup?.copies && !tiles.filter(t => t.lined).every(t => t.ears); $('lEar').title = $('lEar').disabled && !hearing && !lineup?.waiting ? 'Needs the companion extension (Settings, Sound)' : '';
  if (hearing || (lineup && heardNote)) lineHead();
  $('lGo').textContent = lineup ? 'Stop lining up' : 'Line up';
  lineHint();
  $('lList').replaceChildren(...tiles.map(t => {
    const li = document.createElement('li'), l = document.createElement('label'), c = document.createElement('input'), n = document.createElement('span');
    c.type = 'checkbox'; c.checked = picked.has(t); c.disabled = !!lineup || !canLine(t); c.onchange = () => { c.checked ? picked.add(t) : picked.delete(t); lineHint(); };
    n.textContent = tileLabel(t); l.append(c, n); li.append(l);
    if (t.lined) {
      const b = (x, d) => { const e = document.createElement('button'); e.type = 'button'; e.textContent = x; e.setAttribute('aria-label', `${x} seconds: ${tileLabel(t)}`); e.onclick = () => nudge(t, d); li.append(e); }, o = document.createElement('output');
      b('-1', -1); b('-0.2', -.2); o.textContent = (t.trim > 0 ? '+' : '') + (t.trim || 0).toFixed(Math.round((t.trim || 0) * 100) % 10 ? 2 : 1) + ' s'; li.append(o); b('+0.2', .2); b('+1', 1);
    }
    return li;
  }));
}
/* Matching by sound: the companion extension sends each stream's loudness in 32 pitch bands. Sliding one over the other
   finds the offset where the shared sound, like the game or the casters, lines up */
const HEAR = 90, REACH = 45;
let hearing = null, heardNote = '';
addEventListener('message', e => {
  const m = e.data?.mvHeard; if (!m || !hearing || m.id !== hearing.id || !PLAYERS.test(e.origin)) return;
  const t = tiles.find(t => inner(t) === e.source), h = t && hearing.got.get(t); if (!h) return;
  if (m.error || !(m.data instanceof Float32Array) || m.bands !== 32 || h.parts.length > 200) h.error = String(m.error || 'no sound');
  else { h.parts.push(m.data); h.zero = m.zero; h.step = m.step; }
});
function whiten(h) {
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
  for (let i = 0; i < F; i++) {
    let m = 0; for (let b = 0; b < B; b++) m += y[i * B + b]; m /= B; for (let b = 0; b < B; b++) y[i * B + b] -= m;
  }
  const Q = 4, G = Math.floor(F / Q), rough = new Float32Array(G * B);
  for (let i = 0; i < G * Q; i++) for (let b = 0, r = (i / Q | 0) * B; b < B; b++) rough[r + b] += y[i * B + b];
  return { y, F, rough: { y: rough, F: G }, Q, zero: h.zero, step: h.step };
}
function slide(a, b, lo, hi, least) {
  const out = [];
  for (let k = lo; k <= hi; k++) {
    const from = Math.max(0, -k), to = Math.min(a.F, b.F - k); let s = 0;
    if (to - from < least) { out.push(null); continue; }
    for (let i = from * 32, j = (from + k) * 32, z = to * 32; i < z; i++, j++) s += a.y[i] * b.y[j];
    out.push(s / Math.sqrt((to - from) * 32));
  }
  return out;
}
const peak = list => list.reduce((at, v, i) => v != null && (at < 0 || v > list[at]) ? i : at, -1);
function compare(a, b) {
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
async function placeBySound(got, root) {
  const ear = new Map(); for (const [t, h] of got) if (!h.error && h.parts.length > 5) { ear.set(t, whiten(h)); await breathe(); }
  const placed = new Map(); if (!ear.has(root)) return placed;
  placed.set(root, 0);
  const known = new Map();
  for (;;) {
    let best = null;
    for (const a of placed.keys()) for (const b of ear.keys()) if (!placed.has(b)) {
      const k = a.id + ':' + b.id; if (!known.has(k)) { known.set(k, compare(ear.get(a), ear.get(b))); await breathe(); }
      const m = known.get(k); if (m.sure > 8.5 && m.lead > 2.2 && (!best || m.sure > best.m.sure)) best = { a, b, m };  // unrelated streams stay under 5 and 1.6
    }
    if (!best) return placed;
    placed.set(best.b, placed.get(best.a) + best.m.late);
  }
}
function readyForSound(set) {
  const speed = set[0].api?.speed?.() || 1;
  return !lineup.settle && set.every(t => t.lined && tiles.includes(t) && canLine(t) && t.api.moving() &&
    !t.api.paused() && (!t.cur || sureOf(t)) && !t.nudge && !t.manualAt && t.past?.want == null &&
    !(t.hold > Date.now()) && (t.api.speed?.() || 1) === speed);
}
// During capture, keep the measured relationship fixed. Reject a pause, seek,
// dropped player, rate change or stall instead of applying a stale measurement.
function stableSound(session) {
  if (session.cancelled || !readyForSound([...session.samples.keys()])) return false;
  const now = Date.now();
  for (const [t, samples] of session.samples) {
    if ((t.api.speed?.() || 1) !== session.rate) return false;
    const pos = t === lineup.ref ? liveClock(t) : t.api.where().pos + t.epoch - t.trim;
    const error = pos - (now - session.from) / 1000 * session.rate;
    if (!Number.isFinite(error) || (samples.length && Math.abs(error - samples[0]) > .45 * Math.max(1, session.rate))) return false;
    samples.push(error);
  }
  return true;
}
function applySound(placed, session) {
  const root = placed.keys().next().value;
  const median = t => {
    const a = session.samples.get(t).slice().sort((a,b) => a-b);
    return a[Math.floor(a.length / 2)];
  };
  const origin = median(root);
  let changed = 0;
  for (const [t, late] of placed) {
    if (t === root) continue;
    // Audio lag includes both a content offset and temporary player drift.
    // Only the former belongs in trim. Convert listening seconds to media time.
    const lag = late * session.rate, drift = median(t) - origin, delta = lag + drift;
    // Players that change speed can close a small gap precisely. Others have to jump, and land less exactly than this
    const heard = Math.abs(lag) >= (t.api.rate && t !== lineup.ref ? .05 : .12);
    // If matching audio is already aligned, preserve a real position difference
    // between recordings, but never accumulate small timing errors as trim.
    if (!heard && !(t.api.rate && Math.abs(drift) >= .05 && Math.abs(delta) >= .05)) continue;
    if (Math.abs(delta) >= .005) t.trim = Math.round((t.trim + delta) * 100) / 100 || 0;
    t.fixes = t.pushes = 0; t.hold = 0; t.driftSince = null; changed++;
    if (lineup.anchor) { t.manualAt = Date.now(); t.exact = 2; }
    else if (!t.api.rate && t !== lineup.ref) { t.exact = 2; aim(t, eventNow() + t.trim - t.epoch, 3500); }
  }
  return changed;
}
async function matchSound() {
  const set = tiles.filter(t => t.lined); if (!lineup || hearing || lineup.waiting || set.length < 2) return;
  if (lineup.copies && !set.every(t => t.ears)) {
    const a = lineup.anchor;
    if (!set.includes(a)) return lineStop();
    const pos = a.api.where().pos;
    for (const t of set) {
      if (t.nudge) pushed(t, t.nudge);
      t.trim = t.fixes = t.pushes = t.hold = 0; t.driftSince = null;
      if (t === a) continue;
      t.manualAt = Date.now();
    }
    lineup.e = a.epoch + pos; lineup.at = Date.now();
    lineShow(); poke(); return;
  }
  if (lineup.still) return toast('Resume the streams first.');
  if (!set.every(t => t.ears)) return toast('Every lined-up stream needs the companion extension. Reload the page if you just installed it.');
  const mine = lineup; mine.waiting = true; heardNote = 'Waiting for the streams to settle…'; lineHead(); $('lEar').disabled = true;
  for (let i = 0; i < 60 && lineup === mine && !readyForSound(set); i++) await new Promise(r => setTimeout(r, 250));
  mine.waiting = false;
  if (lineup !== mine) return;
  if (mine.still || !readyForSound(set)) { heardNote = 'Playback is still changing. Try again when all players are running at the same speed.'; return lineShow(); }
  heardNote = '';
  const got = new Map(set.map(t => [t, { parts: [] }])), root = mine.ref || mine.anchor || (focus && got.has(focus) ? focus : set[0]);
  hearing = { id: String(Math.random()), got, from: Date.now(), found: 1 };
  mine.listen = hearing;
  hearing.rate = root.api.speed?.() || 1;
  hearing.samples = new Map(set.map(t => [t, []]));
  stableSound(hearing);
  for (const t of set) whisper(t, { mvListen: { seconds: HEAR, id: hearing.id } });
  lineShow();
  let placed = new Map();
  for (const stopAt of [20, 32, 45, 60, 75, HEAR + 1]) {
    while (lineup === mine && !lineup.still && !hearing.cancelled && Date.now() - hearing.from < stopAt * 1000) { await new Promise(r => setTimeout(r, 250)); lineHead(); }
    if (lineup !== mine || lineup.still || hearing.cancelled) break;
    placed = await placeBySound(got, root); hearing.found = placed.size;
    if (placed.size === set.length || [...got.values()].every(h => h.error)) break;
  }
  for (const t of set) whisper(t, { mvListen: { seconds: 0 } });
  const errors = [...got.values()].filter(h => h.error).length, session = hearing;
  hearing = null; mine.listen = null;
  if (lineup !== mine) return lineShow();
  if (mine.still || !stableSound(session)) {
    heardNote = 'Playback changed while listening. No sound adjustments applied. Try again when playback is steady.';
    return lineShow();
  }
  let changed = 0;
  if (placed.size > 1) {
    changed = applySound(placed, session);
    if (changed && lineup.ref && set.some(t => t !== lineup.ref && t.isLive && eventNow() + t.trim > t.epoch + t.api.where().end - (t.best || 4))) { lineStop(); await lineStart(true); if (!lineup) return; }
    else if (changed) lineTick();
  }
  const lost = set.filter(t => !placed.has(t));
  heardNote = placed.size < 2 ? (errors ? 'The players gave no sound to compare. Click inside each stream once, then try again.' : 'No shared sound found, so nothing was moved. Fine-tune by eye, or try again when the game or the casters are easier to hear.')
    : lost.length ? `Matched by sound, except ${lost.map(t => tileLabel(t)).join(', ')}: no sound in common.`
    : (changed ? 'Applied sound correction.' : 'No adjustment needed.') + (set.length === 2 ? ' Measured audio gap: ' + Math.abs([...placed.values()][1]).toFixed(2) + ' s.' : '');
  poke(); lineShow();
}
const lineHead = () => { $('lHint').textContent = hearing ? `Listening for sound the streams share, like the game or the casters… ${Math.floor((Date.now() - hearing.from) / 1000)} s${hearing.found > 1 ? `, ${hearing.found} of ${hearing.got.size} matched` : ''}` : heardNote; };
$('lEar').onclick = matchSound;
$('bLine').onclick = () => { $('line').hidden = false; for (const t of picked) if (!tiles.includes(t)) picked.delete(t); if (!lineup && picked.size < 2) tiles.filter(canLine).forEach(t => picked.add(t)); lineShow(); };
$('lNo').onclick = () => { $('line').hidden = true; };
{
  const p = $('line'), h = p.querySelector('header'); let from = null;
  h.onpointerdown = e => { if (e.target.closest('button') || innerWidth < 900) return; const r = p.getBoundingClientRect(); from = [e.clientX - r.left, e.clientY - r.top]; h.setPointerCapture(e.pointerId); stage.classList.add('busy'); };
  h.onpointermove = e => { if (from) Object.assign(p.style, { right: 'auto', bottom: 'auto', left: Math.max(4, Math.min(innerWidth - p.offsetWidth - 4, e.clientX - from[0])) + 'px', top: Math.max(4, Math.min(innerHeight - 60, e.clientY - from[1])) + 'px' }); };
  h.onlostpointercapture = () => { from = null; stage.classList.remove('busy'); };
  addEventListener('resize', () => p.removeAttribute('style'));
}
$('lGo').onclick = () => lineup ? lineStop() : lineStart();

/* Sessions */
const PEER = {};
const SES = { label: 'Session' }, ROOM = 30, KINDS = /^(yt|ytlist|ytlive|tw|twvod|twclip|kick|frame|embed|local|site)$/;
let net = null, unread = 0;  // { role, code, name, peer, people, log, ... }
const guest = () => net?.role === 'guest';
const locked = () => guest() && (toast('Only the host can do that.'), true);
const tidy = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const note = m => m && typeof m === 'object' ? m.sys ? { sys: 1, x: tidy(m.x, 500) } : { n: tidy(m.n, 24), x: tidy(m.x, 500), at: +m.at || 0, c: tidy(m.c, 20) } : null;
const notes = l => Array.isArray(l) ? l.slice(-100).map(note).filter(Boolean) : [];
const keep = v => { try { v ? sessionStorage.setItem('mv.host', JSON.stringify(v)) : sessionStorage.removeItem('mv.host'); } catch {} };
const peerLib = () => SET.rooms ? Promise.resolve() : lib('https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js', 'sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu');
class Link {
  constructor(code, as) { this.code = code; this.as = as; this.f = {}; this.ends = new Map(); this.destroyed = false; setTimeout(() => this.dial()); }
  on(k, f) { this.f[k] = f; }
  say(k, x) { this.f[k]?.(x); }
  put(m) { if (this.w?.readyState === 1) this.w.send(JSON.stringify(m)); }
  dial() {
    if (this.destroyed) return;
    this.quiet = 0;
    let w, ok = false, over = false;
    try { w = this.w = new WebSocket(SET.rooms.replace(/^http/, 'ws').replace(/\/+$/, '') + '/r/' + this.code); } catch { return this.say('error', { type: 'network' }); }
    w.onopen = () => this.put({ t: 'in', as: this.as, key: KEY });
    w.onmessage = e => {
      if (this.w !== w || this.destroyed) return;
      if (e.data === 'pong') { this.quiet = 0; return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'ok') { ok = this.met = true; this.say('open'); }
      else if (m.t === 'taken') { over = true; this.say('error', { type: 'unavailable-id' }); }
      else if (m.t === 'empty' && this.as === 'guest') { over = true; this.say('error', { type: 'room-empty' }); }
      else if (m.t === '+') { const c = new End(this, m.id); c.near = !!m.near; this.ends.set(m.id, c); this.say('connection', c); }
      else if (m.t === '-') this.drop(m.id);
      else if (m.t === 'm') this.ends.get(m.f || 'host')?.say('data', m.d);
    };
    w.onclose = e => {
      if (this.w !== w || this.destroyed || over) return;
      // Also accept the Worker's close reason if the last message was lost.
      if (!ok && this.as === 'guest' && e?.reason === 'empty') { over = true; this.say('error', { type: 'room-empty' }); return; }
      for (const id of [...this.ends.keys()]) this.drop(id);
      if (this.as === 'host' && this.met) this.say('disconnected'); else if (!ok) this.say('error', { type: 'network' });
    };
  }
  drop(id) { const c = this.ends.get(id); if (c) { this.ends.delete(id); c.open = false; c.say('close'); } }
  connect() { const c = new End(this, 'host'); this.ends.set('host', c); setTimeout(() => c.say('open')); return c; }
  cast(d) { this.put({ t: 'm', to: '*', d }); }
  // Shows that the connection still works while a host is alone and sends nothing else
  ping() { if (this.w?.readyState !== 1) return; if (this.quiet > 2) { this.quiet = 0; this.w.close(); return; } this.quiet = (this.quiet || 0) + 1; this.w.send('ping'); }
  reconnect() { this.dial(); }
  destroy() { this.destroyed = true; try { this.w?.close(); } catch {} }
}
class End {
  constructor(link, peer) { this.link = link; this.peer = peer; this.open = true; this.f = {}; }
  on(k, f) { this.f[k] = f; }
  say(k, x) { this.f[k]?.(x); }
  send(d) { this.link.put(this.peer === 'host' ? { t: 'm', d } : { t: 'm', to: this.peer, d }); }
  admit(joined) { this.link.put({ t: 'in', to: this.peer, joined }); }
  heir() { this.link.put({ t: 'next', to: this.peer }); }
  hold() { this.link.put({ t: 'out', to: this.peer }); }
  close() { if (this.peer === 'host') this.link.destroy(); else this.link.put({ t: 'shut', to: this.peer }); }
}
const AGAIN = SET.rooms ? 500 : 1500;
const newCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

const ME = (() => { try { return sessionStorage['mv.me'] ||= newCode(); } catch { return newCode(); } })();
const print = async s => { try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('samecast ' + s)))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join(''); } catch { return s; } };
// KEY proves to the session server who this is. No other person ever gets it
const KEY = (() => { try { return sessionStorage['mv.key'] ||= newCode() + newCode(); } catch { return newCode() + newCode(); } })();
// ME is a secret only the host sees. MY is its hash, shown to everyone, so nobody can impersonate someone else
let MY = ''; const known = print(ME).then(v => { MY = v; });
// Recognizes a browser across tabs, so a removed person cannot return in a new one. Different for each session, and only the host gets it
const WHO = store.get('who', null) || newCode(); store.set('who', WHO);
const rulesOf = r => ({ lock: !!r?.lock, out: (Array.isArray(r?.out) ? r.out : []).slice(-50).map(o => ({ b: tidy(o?.b, 40), id: tidy(o?.id, 40), n: tidy(o?.n, 24), p: tidy(o?.p, 40) })) });
const byStay = list => list.filter(p => !p.h && p.id).sort((a, b) => a.j - b.j);
const keepHost = n => keep({ code: n.code, name: n.name, log: n.log, since: n.since, rules: n.rules });
function begin(role, code, name, log = []) {
  if (net) close();
  net = { role, code, name, log, people: [], since: {}, conns: new Map(), wait: new Map(), rules: { lock: false, out: [] }, sent: '', beat: 0, tries: 0, up: false };
  net.beatTimer = setInterval(beat, 200);
  net.fineTimer = setInterval(sampleSession, 60);
  opt.chat = true; bring(SES);
  $('sLog').replaceChildren(); log.forEach(line);
  people(); changed(); status(role === 'host' ? 'Opening the session…' : 'Joining…');
  return net;
}
function close() {
  const n = net; net = null; unread = 0;
  clearInterval(n.beatTimer); clearInterval(n.fineTimer);
  clearTimeout(n.retry); clearTimeout(n.joinDeadline); try { n.peer?.destroy(); } catch {}
  for (const t of tiles) { t.sync = null; if (t.nudge) pushed(t, t.nudge); }
  beside.delete(SES); if (tab === SES) tab = null;
}
function status(text) { $('ses').classList.remove('up'); $('sState').textContent = text; }
function showRoomNotice(title, text) {
  const dialog = $('roomNotice');
  if (!dialog) { toast(title + '. ' + text); return; }
  $('roomNoticeTitle').textContent = title; $('roomNoticeText').textContent = text;
  if (!dialog.open) dialog.showModal();
}
function finishGuest(n, title, text) {
  if (net !== n) return;
  close(); changed(); showRoomNotice(title, text);
}
function roomUnavailable(n) {
  finishGuest(n, 'This room is closed', 'This session has ended or is no longer active. Ask the host for a new invite link.');
}
function roomConnectionFailed(n) {
  finishGuest(n, 'Could not connect to the room', 'The connection service did not respond. Check your network and try the invite link again.');
}

/* Host side */
// how: new session, crown = handed over, resume = host reloaded, take = previous host vanished
async function host(code, name, log, how = 'new', since = {}, said, crew, rules) {
  if (!MY) await known;
  // An unconfirmed takeover still belongs to the guest's current outage.
  const recovery = how === 'take' && SET.rooms ? { retrySince: net?.retrySince ?? Date.now(), slow: net?.slow || 0 } : null;
  const n = begin('host', code, name, log), limit = { new: 20, crown: 20, resume: 6, take: 5 }[how];
  n.since = { ...since, [MY]: since[MY] || Date.now() };
  n.rules = rulesOf(rules);
  if (how !== 'take') keepHost(n);
  try { await peerLib(); } catch { if (net === n) { status('The connection service could not load. An ad blocker or your network may be stopping it.'); } return; }
  const start = () => {
    if (net !== n) return;
    const p = n.peer = SET.rooms ? new Link(code, 'host') : new Peer('samecast-' + code, PEER);
    const resumeGuest = () => {
      if (net !== n || n.peer !== p || n.up || p.destroyed) return;
      join(code, name, n.log, true, n.since, crew, { ...recovery, rules: n.rules });
    };
    if (recovery && !n.up) n.joinDeadline = setTimeout(resumeGuest, 12000);
    p.on('open', () => { if (net !== n) return; clearTimeout(n.joinDeadline); const first = !n.up; n.up = true; n.tries = 0; keepHost(n); if (first && said) { tell({ sys: 1, x: said }); toast('You are the host now.'); } people(); });
    p.on('connection', c => greet(n, c));
    p.on('disconnected', () => { if (net === n && !p.destroyed) n.retry = setTimeout(() => { if (net === n && !p.destroyed) p.reconnect(); }, AGAIN * 2); });
    p.on('error', e => {
      if (net !== n || e.type === 'peer-unavailable') return;
      clearTimeout(n.joinDeadline);
      if (e.type === 'unavailable-id') {
        p.destroy(); clearTimeout(n.retry);
        if (++n.tries < (n.up ? 4 : limit)) n.retry = setTimeout(start, AGAIN);
        else { keep(null); join(code, name, n.log, true, n.since, crew); }
        return;
      }
      if (n.up) return;
      if (recovery) return resumeGuest();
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
      const id = /^[a-z0-9]{12}$/.test(m.id) && m.id !== ME ? await print(m.id) : c.peer, b = /^[a-z0-9]{12,40}$/.test(m.b) ? await print(m.b) : id;
      if (net !== n || c.open === false) return;
      const w = { c, id, b, name: tidy(m.name, 24) || 'Guest', again: !!m.again };
      const out = !n.since[id] && n.rules.out.some(o => o.b === b || o.id === id);
      if (n.since[id] || !out && !n.rules.lock && !c.near) return admit(n, w);
      for (const [k, x] of n.wait) if (x.id === id) { n.wait.delete(k); x.c.close(); }
      n.wait.set(c.peer, { ...w, out }); c.send({ k: 'hold', out });
      if (!out && Date.now() - (n.knock || 0) > 3000) { n.knock = Date.now(); toast(`${w.name} wants to join.`, 'Let in', () => letIn(n, c.peer), 15000); }
      people();
    } else if (g && m.k === 'chat') {
      const now = Date.now(), x = tidy(m.x, 500);
      sent = sent.filter(t => now - t < 5000);
      if (x && sent.length < 8) { sent.push(now); tell({ n: g.name, x, at: Math.max(now - 2000, Math.min(now, +m.at || now)), c: tidy(m.c, 20) }); }
    }
  });
  const gone = () => { if (n.wait.get(c.peer)?.c === c) { n.wait.delete(c.peer); if (net === n) people(); return; } const g = n.conns.get(c.peer); if (net === n && g?.c === c) { n.conns.delete(c.peer); people(); if (!n.passing) setTimeout(() => { if (net === n && ![...n.conns.values()].some(x => x.id === g.id)) tell({ sys: 1, x: `${g.name} left.` }); }, 5000); } };
  c.on('close', gone); c.on('error', gone);
}
function admit(n, w) {
  const { c, id, b, name, again } = w;
  for (const [k, g] of n.conns) if (g.id === id) { n.conns.delete(k); g.c.close(); }
  if (!again || !n.since[id]) n.since[id] = Date.now();
  n.conns.set(c.peer, { c, id, b, name }); c.admit?.(n.since[id]); keepHost(n);
  c.send({ k: 'log', log: n.log.slice(-100) }); c.send(state());
  if (!again) tell({ sys: 1, x: `${name} joined.` });
  people();
}
function letIn(n, peer) {
  const w = n.wait.get(peer);
  if (net !== n || !w) return;
  n.wait.delete(peer); admit(n, { ...w, again: false });
}
// Removed people stay connected without receiving anything, so the host can let them back in with one click
function putOut(n, peer) {
  const g = n.conns.get(peer) || n.wait.get(peer), was = n.conns.has(peer);
  if (net !== n || !g) return;
  n.conns.delete(peer); delete n.since[g.id];
  n.rules.out = [...n.rules.out.filter(o => o.b !== g.b), { b: g.b, id: g.id, n: g.name, p: peer }].slice(-50);
  g.c.hold?.(); g.c.send({ k: 'hold', out: true }); n.wait.set(peer, { ...g, out: true });
  for (const x of n.wait.values()) if (x.b === g.b && !x.out) { x.out = true; x.c.send({ k: 'hold', out: true }); }
  if (was) tell({ sys: 1, x: `${g.name} was removed.` });
  keepHost(n); people();
}
function letBack(n, o) {
  if (net !== n) return;
  n.rules.out = n.rules.out.filter(x => x !== o); n.peer?.put?.({ t: 'free', to: o.p });
  const back = [...n.wait].filter(([, x]) => x.b === o.b || x.id === o.id);
  back.forEach(([k]) => letIn(n, k));
  if (!back.length) { n.since[o.id] = Date.now(); toast(`${o.n} can join again with the invite link.`, 'Copy link', invite); }
  keepHost(n); people();
}
const all = m => { if (!net.conns.size) return; if (net.peer?.cast) return net.peer.cast(m); for (const g of net.conns.values()) try { g.c.send(m); } catch {} };
function tell(m) { net.log.push(m); net.log = net.log.slice(-200); line(m); all({ k: 'chat', m }); keepHost(net); }
function people() {
  const n = net;
  if (n.role === 'host') {
    n.people = [{ n: n.name, h: 1, id: MY, j: n.since[MY] }, ...[...n.conns].map(([peer, g]) => ({ peer, id: g.id, n: g.name, j: n.since[g.id] })).sort((a, b) => a.j - b.j)];
    all({ k: 'people', people: n.people.map(({ n, h, id, j }) => ({ n, h, id, j })), rules: n.rules });
    if (n.up) status(/^(localhost|127\.|\[::1)/.test(location.hostname) || location.protocol === 'file:'
      ? 'You are the host. The site is only on this computer for now, so invite links will not work for others until you put it online.'
      : 'You are the host. Share the invite link to let people in.');
  }
  const mine = n.role === 'host', row = (name, ...acts) => {
    const li = document.createElement('li'), a = document.createElement('span'); a.textContent = name; li.append(face(li, name), a);
    for (const [text, f] of acts) { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.setAttribute('aria-label', `${text}: ${name}`); x.onclick = f; li.append(x); }
    return li;
  };
  const asks = mine ? [...n.wait].filter(([, w]) => !w.out) : [], outs = mine ? n.rules.out : [];
  $('sAsk').hidden = !asks.length; $('sOut').hidden = !outs.length; $('sGate').hidden = !mine; $('sLock').checked = n.rules.lock;
  $('sAskL').replaceChildren(...asks.map(([k, w]) => row(w.name, ['Let in', () => letIn(n, k)], ['Refuse', () => putOut(n, k)])));
  $('sOutN').textContent = `Removed (${outs.length})`;
  $('sOutL').replaceChildren(...outs.map(o => row(o.n, ['Let back in', () => letBack(n, o)])));
  $('sPeople').replaceChildren(...n.people.map(p => {
    const li = document.createElement('li'), a = document.createElement('span');
    a.textContent = p.n; li.append(face(li, p.n), a);
    if (p.h) { const h = document.createElement('small'); h.textContent = 'Host'; li.append(h); }
    if (n.role === 'host' && p.peer) {
      const b = (text, f) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.setAttribute('aria-label', `${text}: ${p.n}`); x.onclick = f; li.append(x); };
      b('Make host', () => pass(p.peer));
      b('Remove', () => putOut(n, p.peer));
    }
    return li;
  }));
  $('ses').classList.toggle('up', n.up && !/only on this computer/.test($('sState').textContent));
  $('sEnd').textContent = n.role === 'host' ? 'End for everyone' : 'Leave session';
  $('sGo').hidden = !(n.role === 'host' && n.conns.size);
}
function whereIs(t) {
  if (t.kind === 'site' && !t.far?.p && Date.now() - t.seen > 8000) return null;
  const a = t.api;
  try {
    if (!t.playing || !a?.paused) return null;
    const p = a.paused() || ended(t);
    if (t.far?.ad) return t.main ? { m: 'at', p: true, pos: t.main.pos, d: t.main.d, r: 1 } : { m: 'free', p: false };  // the others wait while the host has an ad
    if (!a.where) return { m: 'free', p };
    const w = a.where(), tw = t.kind === 'tw';
    if (!w) return { m: 'free', p };
    if (t.finishedBack && ended(t)) return { m: 'at', p: true, pos: w.end, d: w.end, r: 1 };
    if (t.isLive && !p && !(tw ? t.past || t.halt : t.rewound)) return { m: 'live', p, cast: t.cast, pos: tw ? null : w.pos, end: tw ? null : w.end, back: tw ? null : w.end - w.pos, lag: tw ? t.lag : null };
    return { m: 'at', p, pos: tw && !t.cast ? null : w.pos, back: t.isLive && !tw ? w.end - w.pos : null, end: t.isLive && !tw ? w.end : null, past: !!t.past, cast: t.cast, r: t.isLive ? null : a.speed?.(), d: t.isLive ? null : w.end };
  } catch { return null; }
}
const state = () => ({ k: 'state', at: Date.now(), tiles: tiles.map(t => ({ i: t.sid, u: t.url, ...(t.page ? { page: t.page } : {}), s: whereIs(t) })) });
const poke = () => { if (net?.role === 'host') [0, 60, 250].forEach(ms => setTimeout(() => net?.role === 'host' && publish(true), ms)); };
function publish(now) {
  const n = net, at = Date.now();
  if (!n.conns.size && n.peer?.ping) {  // nobody to send to: let the server sleep
    n.last = null; if (at - (n.pinged || 0) > 25000) { n.pinged = at; n.peer.ping(); }
    return;
  }
  const m = state();
  const same = !now && n.last && n.last.m.tiles.length === m.tiles.length && m.tiles.every((x, i) => {
    const y = n.last.m.tiles[i], a = x.s, b = y.s;
    if (x.i !== y.i || x.u !== y.u || !a !== !b) return false;
    return !a || a.m === b.m && a.p === b.p && a.r === b.r && !!a.cast === !!b.cast && (a.m !== 'at' || a.pos == null || b.pos == null || Math.abs(a.pos - b.pos - (b.p ? 0 : (at - n.last.at) / 1000 * (b.r || 1))) < .3);
  });
  if (same && at - n.last.at < 2000) return;
  n.last = { m, at }; all(m);
}
function pass(id, leave) {
  const n = net, g = n.conns.get(id);
  if (!g || n.passing) return;
  n.passing = true;
  tell({ sys: 1, x: `${leave ? n.name + ' left. ' : ''}${g.name} is now the host.` });
  if (leave) delete n.since[MY];
  publish(true); g.c.heir?.(); g.c.send({ k: 'crown', log: n.log.slice(-100), since: n.since });
  status(`Handing over to ${g.name}…`);
  setTimeout(() => { if (net !== n) return; keep(null); if (leave) { close(); changed(); return; } const { code, name, log } = n; join(code, name, log, true, n.since); }, 700);
}

/* Guest side */
async function join(code, name, log, again, since, crew, recovery) {
  if (!MY) await known;
  const n = begin('guest', code, name, log), who = await print(WHO + ' ' + code);
  if (net !== n) return;
  if (since) { n.met = true; n.since = since; }
  if (crew) n.people = crew;
  n.reachedHost = !!(again || n.met);
  // A new invite must not wait forever for a connection that never opens.
  // Once a host is reached (including approval waiting), existing recovery takes over.
  if (!n.reachedHost) n.joinDeadline = setTimeout(() => { if (net === n && !n.reachedHost) roomConnectionFailed(n); }, 30000);
  try { await peerLib(); } catch { if (net === n) { if (!n.reachedHost) roomConnectionFailed(n); else status('The connection service could not load. An ad blocker or your network may be stopping it.'); } return; }
  if (net !== n) return;
  const gone = () => Date.now() - n.lost;
  n.lost = Date.now();
  const retry = (stalled = false) => {
    if (net !== n || n.retry || n.gaveUp) return;
    n.up = false;
    const line = byStay(n.people), rank = n.people.length ? line.findIndex(p => p.id === MY) : 5;
    // A silent host may be noticed so late that everyone's turn has come. Whoever joined later first looks for a new host
    const turn = !stalled && n.met && rank >= 0 && gone() > 9000 + rank * 9000, look = turn && rank && !n.looked;
    if (look) n.looked = true;
    else if (turn) {
      const old = n.people.find(p => p.h)?.n;
      host(code, name, n.log, 'take', n.people.length ? Object.fromEntries(line.map(p => [p.id, p.j])) : n.since, `${old || 'The host'} dropped out. ${name} is now the host.`, n.people, n.rules);
      return;
    }
    // Takeover order uses the last host message. Only count time spent reconnecting toward the timeout.
    n.retrySince ??= Date.now();
    // An outage or a sleep can last longer, so after that it looks every 30 seconds, 120 times at most.
    const slow = !look && Date.now() - n.retrySince > 180000;
    if (slow && (n.slow = (n.slow | 0) + 1) > 120) { n.gaveUp = true; status('The host is gone. Leave the session, or keep watching on your own.'); return; }
    status(slow ? 'The host cannot be reached. Leave the session, or keep watching on your own. If the connection comes back, you join again.' : n.reachedHost ? 'Connection to the host lost. Trying again…' : 'Connecting to the room… Trying again…');
    n.retry = setTimeout(dial, slow ? 30000 : 2000);
  };
  const dial = () => {
    if (net !== n) return;
    n.retry = null; n.awaitingApproval = false;
    const last = n.peer; n.peer = n.conn = null; try { last?.destroy(); } catch {}  // detach first, or closing it counts as a new drop
    const p = n.peer = SET.rooms ? new Link(code, 'guest') : new Peer(PEER), old = () => net !== n || n.peer !== p;
    n.heard = Date.now(); n.asked = 0;
    p.on('open', () => {
      if (old()) return;
      const c = n.conn = p.connect('samecast-' + code, { reliable: true, serialization: 'json' });
      c.on('open', () => { if (old() || !c.open) return; n.reachedHost = true; clearTimeout(n.joinDeadline); c.send({ k: 'hello', id: ME, b: who, name, again: !!(n.met || again) }); n.rtt = Infinity; for (let i = 0; i < 6; i++) setTimeout(() => ping(n), i * 150); });
      c.on('data', m => { if (!old() && m && typeof m === 'object') { n.heard = n.lost = Date.now(); n.retrySince = null; n.asked = n.slow = 0; n.gaveUp = n.looked = false; hear(n, m); } });
      c.on('close', () => { if (!old()) retry(); });
    });
    p.on('error', e => {
      if (old()) return;
      if ((e?.type === 'room-empty' || e?.type === 'peer-unavailable') && !n.reachedHost) return roomUnavailable(n);
      // A failed connection to the room service tells us nothing about the host.
      retry(SET.rooms && e?.type === 'network');
    });
  };
  n.redial = retry;
  if (recovery) {
    n.rules = recovery.rules;
    n.retrySince = recovery.retrySince;
    n.slow = recovery.slow;
    retry(true);
  } else dial();
}
const ping = n => { try { if (net === n && n.conn?.open) n.conn.send({ k: 'ping', t: performance.now() }); } catch {} };
function hear(n, m) {
  if (m.k === 'bye') {
    const why = tidy(m.why, 100);
    return finishGuest(n, /ended the session/i.test(why) ? 'Session ended' : 'Unable to join the room', why || 'The host closed the session.');
  }
  if (m.k === 'pong') {
    if (!Number.isFinite(m.t) || !Number.isFinite(m.h)) return;
    const rtt = performance.now() - m.t;
    if (rtt <= n.rtt * 1.05 + 1) { n.rtt = Math.min(n.rtt, rtt); n.skew = m.h + rtt / 2 - Date.now(); }
    return;
  }
  if (m.k === 'hold') {
    if (m.out) n.held ||= n.met ? 'The host removed you from the session.' : 'The host has not let you in.'; else n.held = '';
    if (n.met && n.held) toast(n.held);
    clearTimeout(n.retry); n.retry = null; n.awaitingApproval = true; n.up = n.met = false; n.people = []; n.log = []; $('sLog').replaceChildren(); mirror([], Date.now()); people();
    status(n.held ? n.held + ' Keep this page open: if they change their mind, you join automatically.' : 'Waiting for the host to let you in…');
    return;
  }
  if (!n.up) { clearTimeout(n.retry); n.retry = null; n.awaitingApproval = false; n.held = ''; n.up = n.met = true; status('You are a guest. The host picks the streams and controls pause and live. Your view, sound and quality are yours.'); }
  if (m.k === 'state' && Array.isArray(m.tiles)) mirror(m.tiles, typeof m.at === 'number' && n.skew != null ? Math.min(Date.now(), m.at - n.skew) : Date.now());
  else if (m.k === 'people' && Array.isArray(m.people)) { n.people = m.people.slice(0, ROOM + 1).map(p => ({ n: tidy(p?.n, 24), h: !!p?.h, id: tidy(p?.id, 40), j: +p?.j || 0 })); n.rules = rulesOf(m.rules); people(); }
  else if (m.k === 'log' && Array.isArray(m.log)) { n.log = notes(m.log); $('sLog').replaceChildren(); n.log.forEach(line); }
  else if (m.k === 'chat' && note(m.m)) { const x = note(m.m); n.log = [...n.log, x].slice(-200); line(x, true); }
  else if (m.k === 'crown') { const { code, name } = n; host(code, name, m.log ? notes(m.log) : n.log, 'crown', Object.fromEntries(Object.entries(m.since && typeof m.since === 'object' ? m.since : {}).filter(([k, v]) => k.length < 41 && typeof v === 'number').slice(0, 200)), null, null, n.rules); toast('You are the host now.'); }
}
function mirror(list, got) {
  const next = [], fresh = [];
  for (const x of list.slice(0, MAX)) {
    if (!x || typeof x.i !== 'string' || typeof x.u !== 'string') continue;
    let t = tiles.find(t => t.sid === x.i);
    if (!t || (t.said !== x.u && !(t.kind === 'site' && parse(x.u.replace(/\s/g, ''))?.kind === 'site'))) {
      const previous = t;
      let info = parse(x.u.replace(/\s/g, ''));
      if (info?.kind === 'other') info = parse('window:' + info.url);  // a link to click, never loaded by itself
      if (!info || info.error || !(KINDS.test(info.kind) || info.kind === 'file')) continue;
      t = make(info); t.sid = x.i;
      // Keep the permission on the tile even if other sources arrive at the same time.
      if (info.kind === 'file' || info.kind === 'embed') t.ask = new URL(info.ref).host;
      if (info.kind === 'local' && net?.suggestedFiles) {
        const i = net.suggestedFiles.findIndex(f => f.url === info.url);
        if (i >= 0) t.localFile = remember(t.ref, net.suggestedFiles.splice(i, 1)[0].file);
      }
      if (info.kind === 'local') t.localFile ||= chosen.get(t.ref);
      if (previous) { t.muted = previous.muted; t.vol = previous.vol; t.auto = previous.auto; if (focus === previous) focus = t; }
      fresh.push(t);
    }
    else if (t.kind === 'site' && x.u !== t.said) { const info = parse(x.u.replace(/\s/g, '')); if (info?.kind === 'site') { if (plainPath(info.ref) !== plainPath(t.ref)) { t.ref = info.ref; t.url = info.url; t.moved = !!t.far; } card(t); } }
    t.said = x.u; next.push(t);
    if (typeof x.page === 'string' && x.page.length < 1500) {
      try { const page = new URL(x.page); if (page.protocol === 'https:' && !page.username && !page.password) t.page = page.href; } catch {}
    } else t.page = null;
    const s = x.s, num = v => typeof v === 'number' && isFinite(v) ? v : null;
    t.sync = s && typeof s === 'object' ? {
      m: s.m, p: !!s.p, pos: num(s.pos), back: num(s.back), past: !!s.past, r: num(s.r), d: num(s.d), end: num(s.end), lag: num(s.lag), got,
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
// YouTube catches up by changing speed. Twitch recordings can only jump
// Jumps land a little late while the player loads. Measure how late, and aim ahead by that much next time
function aim(t, to, wait, still, lead = 0) {
  const run = still ? 0 : t.api.speed?.() || 1; if (moved(t, to)) t.jumps = 0;
  t.aimed = !still; t.lead = lead; t.hold = Date.now() + wait; t.goal = { to, at: Date.now(), run };
  t.api.seek(Math.max(0, to + lead + (t.bias || 0) * run), still);
}
// True when the target is not where the last jump was heading, because someone moved the video
const moved = (t, to) => !t.goal || Math.abs(to - t.goal.to - (Date.now() - t.goal.at) / 1000 * t.goal.run) > 1;
function landed(t, off, to) {
  if (!t.aimed) return; t.aimed = false; if (moved(t, to)) return;
  off = (off - t.lead) / t.goal.run;
  if (Math.abs(off) < 6) t.bias = Math.max(-1, Math.min(6, (t.bias || 0) - off));
}
// A new target is followed at once. For the same one, learn from the last landing first, and rest after four tries
function jump(t, off, to, wait) {
  const now = Date.now();
  if (moved(t, to)) t.jumps = 0;
  else if (t.aimed && !sureOf(t)) return;
  landed(t, off, to);
  if (t.jumps >= 4) { if (now < t.jumpRest) return; t.jumps = 0; }
  t.jumps = (t.jumps | 0) + 1; t.jumpRest = now + 30000; aim(t, to, wait);
}
// Players only offer certain speeds and round the rest. Picks the one that closes the gap best, or null when none is left on that side
const SPEEDS = [.25, .5, .75, 1, 1.25, 1.5, 1.75, 2];
function pace(off, base, list) {
  const want = Math.abs(off) > 1.5 ? .5 : .25, miss = r => Math.abs(Math.abs(r - base) - want);
  const fit = (list?.length ? list : SPEEDS).filter(r => (off < 0 ? r > base : r < base) && Math.abs(r - base) <= .5);
  return fit.length ? fit.reduce((a, b) => miss(b) < miss(a) ? b : a) : null;
}
// Not every answer comes at once, and an ad may refuse, so do not repeat it on every check
function askRate(t, rate) { const now = Date.now(); if (t.asked?.rate === rate && now < t.asked.at + 2000) return; t.asked = { rate, at: now }; t.api.rate(rate); }
// Plays slightly faster or slower for exactly as long as the gap needs
function push(t, off, base, rate) {
  const a = t.api, far = Math.abs(off), ms = far / Math.abs(rate - base) * 1000;
  const n = t.nudge = { at: Date.now(), till: Date.now() + ms, base, pace: base - rate };
  a.rate(rate); setTimeout(() => pushed(t, n, a), ms);
}
// A video shorter than the others: its end is reached, or the group is past it
const beyond = (t, to) => { const end = t.isLive || t.kind === 'tw' ? 0 : t.api.where().end; return end > 0 && Number.isFinite(end) && to > end - 1; };
// The shared clock is a large number, so the exact end can come out a fraction too low
const pastEnd = (t, to) => { const end = t.isLive || t.kind === 'tw' ? 0 : t.api.where().end; return end > 0 && to >= end - .05; };
function ended(t) {
  if (!t.api?.where || t.isLive || t.kind === 'tw') return false;
  const w = t.api.where();
  if (t.finishedBack && w.end > 0 && w.pos >= w.end - 3 && t.api.paused()) return true;
  // The player's own word counts, but it can be late after a jump
  if (t.api.ended?.() && w.pos > w.end - 3) return true;
  if (t.api.ended && !t.parked) return false;
  return w.end > 0 && w.pos >= w.end - (t.parked ? 1.5 : .05) &&  // parked: put at its end by the group, and a reported length can be slightly off
     !t.api.moving?.();
}
const revive = (t, to, still) => { t.parked = false; if (t.nudge) pushed(t, t.nudge); t.hold = Date.now() + 2500; t.api.seek(to, still); if (still) t.api?.pause(); };  // a jump starts an ended YouTube video
function pushed(t, n, a = t.api) { if (t.nudge !== n) return; t.nudge = null; if (t.api === a) try { a.rate(n.base); } catch {} }
// `least`: gaps below this are left alone. `most`: gaps above this are jumped
function steer(t, to, base = 1, least = .15, most = 4) {
  const a = t.api, now = Date.now(), free = now > (t.hold || 0);
  const off = t.off = a.where().pos - to, far = Math.abs(off);
  if (!a.moving()) { if (free && ended(t) && !beyond(t, to)) revive(t, Math.max(0, to)); return; }
  if (a.rate) {
    if (t.nudge && now >= t.nudge.till) pushed(t, t.nudge);
    // What is left should match the time left. If not, the first reading was wrong or something else moved, so stop and look again
    else if (t.nudge && sureOf(t) && Math.abs(off - t.nudge.pace * (t.nudge.till - now) / 1000) > .3) pushed(t, t.nudge);
    if (far > (/^(local|file)$/.test(t.kind) ? .7 : most) + (moved(t, to) ? 0 : Math.min(3, t.jumps | 0)))  // after a jump that missed, changing speed is the better way
      { if (free) { t.nudge = null; a.rate(base); jump(t, off, to, 2500); } return; }
    if (t.nudge || !free) return;
    if (a.speed() !== base) return askRate(t, base);
    if (!sureOf(t)) return;
    landed(t, off, to);
    if (far <= least) { t.pushes = t.jumps = 0; return; }
    // Four tries without success: rest for a while, unless the gap becomes a different one
    if (t.pushes >= 4) { if (now < t.rest.till && Math.abs(off - (t.rest.off ??= off)) < .5) return; t.pushes = 0; }
    if (far < (t.was || 0) * .6) t.pushes = 0;  // it is getting closer
    // No speed left on that side, or the player ignores it: only a jump helps, and jumps are too coarse for less than this
    const list = t.seekOnly ? [base] : a.rates?.(), rate = (t.pushes | 0) < 3 ? pace(off, base, list) : null;
    // At the fastest speed a late player lands a little ahead instead, and then slows down exactly. The same the other way round
    const lead = rate == null && pace(off, base, list) == null && pace(-off, base, list) != null ? -Math.sign(off) * (.3 * base) : 0;
    if (rate == null && !lead && far <= .2) { if (t.pushes) { t.pushes = 4; t.rest = { till: now + 30000 }; } return; }
    t.was = far; t.pushes = (t.pushes | 0) + 1; t.rest = { till: now + 30000 };
    if (rate == null) { aim(t, to, 2500, false, lead); t.jumps = Math.max(1, t.jumps | 0); } else push(t, off, base, rate);
    return;
  }
  if (!free) return;
  if (sureOf(t)) landed(t, off, to);
  if (far < (t.exact > 0 ? .15 : .4)) { t.jumps = 0; if (sureOf(t)) t.exact = 0; return; }
  if (t.exact > 0) t.exact--;
  jump(t, off, to, 3500);
}
function follow(t) {
  const s = t.sync, a = t.api, now = Date.now();
  if (!guest() || !s || !t.playing || !a?.paused || t.far?.ad) return;
  try {
    if (s.cast && t.kind === 'tw') t.cast = s.cast;
    const tw = t.kind.startsWith('tw'), still = a.paused(), free = now > (t.hold || 0), hold = ms => { t.hold = now + ms; };
    if (s.m === 'free') { if (s.p !== still) s.p ? a.pause() : a.play(); return; }
    const age = (now - s.got) / 1000;
    if (s.m === 'live' && t.kind === 'tw') {
      t.off = t.lag != null && s.lag != null ? s.lag - t.lag : null;
      if (free && (still || t.past || t.halt)) { hold(6000); relearn(t); a.live(); }
      else if (free && t.off < -2) { hold(45000); relearn(t); a.live(); }
      return;
    }
    if (s.m !== 'live' && s.m !== 'at') return;
    if (t.kind === 'tw' && !t.past) {
      if (s.p && !s.past) { if (!still) a.pause(); return; }
      if (s.pos != null && t.cast && free) { hold(5000); t.fixes = 0; a.seek(s.pos + (s.p ? 0 : age)); }
      return;
    }
    if (!a.where) { if (s.p !== still && free) { hold(700); s.p ? a.pause() : a.play(); } return; }
    const w = a.where(), run = s.p ? 0 : age * (s.r || 1);
    // Another length means an ad, or not the same video. Then only pause together
    if (!t.isLive && s.d > 0 && w.end > 0 && Math.abs(s.d - w.end) > Math.max(3, s.d * .01)) { t.off = null; if (s.p !== still && free) { hold(700); s.p ? a.pause() : a.play(); } return; }
    const shared = !t.isLive || s.end == null || Math.abs(s.end + age - w.end) < 30;
    const to = shared && s.pos != null ? s.pos + run : w.end - s.back - (s.p ? age : 0);
    const off = t.off = w.pos - to, far = Math.abs(off), base = !t.isLive && s.r || 1;
    if (s.p) {
      if (t.nudge) pushed(t, t.nudge);
      if (far > .15 && free && ended(t)) { revive(t, Math.max(0, to), true); return; }
      if (!still) a.pause();
      if (far > .15 && free) { hold(1500); a.seek(to, true); }
      return;
    }
    // play() on a finished HTML video starts at zero. Seek to the host first.
    if (ended(t)) {
      if (free && !beyond(t, to)) revive(t, Math.max(0, to), false);
      return;
    }
    if (still) { a.play(); return; }
    t.rewound = s.m === 'at';
    steer(t, to, base);
  } catch {}
}
let beaten = 0;
function beat() {
  if (Date.now() - beaten < 150) return; beaten = Date.now();
  if (net?.role === 'host') publish();
  else if (guest()) {
    tiles.forEach(follow);
    if (net.retry) return;
    // Hidden tabs may run this only once a minute, so silence alone proves nothing. Ask, and reconnect if no answer comes
    const now = Date.now(), quiet = now - net.heard;
    // After the first join the original deadline is gone. A replacement socket
    // may open without ever getting the room acknowledgement or a close event.
    if (net.reachedHost && !net.up && !net.conn?.open && !net.gaveUp && quiet > 12000) return net.redial(true);
    if ((net.up || net.conn?.open) && quiet > 6000) {
      if (!net.asked) { net.asked = net.pinged = now; ping(net); }
      else if (quiet > 8000 && now - net.asked > 1800) { net.asked = 0; return net.redial(); }
      return;
    }
    if ((net.up || net.awaitingApproval) && Date.now() - (net.pinged || 0) > 5000) {
      net.pinged = Date.now(); net.rtt *= 1.1; ping(net);
    }
  }
}
function sampleSession() { if (net && (net.role !== 'host' || net.conns.size || lineup)) for (const t of tiles) if (t.playing && t.api?.time) try { fine(t); } catch {} }

/* Messages */
function face(el, name) {
  let h = 7; for (const c of name) h = (h * 31 + c.codePointAt(0)) % 9973;
  el.style.setProperty('--hue', h * 47 % 360);
  const i = document.createElement('i'); i.setAttribute('aria-hidden', 'true'); i.textContent = ([...name][0] || '?').toUpperCase(); return i;
}
function line(m, live) {
  const li = document.createElement('li'), text = tidy(m?.x, 500);
  if (m.sys) { li.className = 'sys'; li.textContent = text; }
  else {
    const b = document.createElement('b'), who = tidy(m.n, 24), p = document.createElement('p');
    b.textContent = who; b.append(document.createElement('small')); li.append(face(li, who), b, p); li.dataset.n = who; li.at = m.at;
    for (const part of text.split(/(https?:\/\/\S+)/)) {
      if (!/^https?:\/\//.test(part)) { p.append(part); continue; }
      const a = document.createElement('a'); a.href = part; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = part; p.append(a);
      const info = parse(part);
      if (info && !info.error && KINDS.test(info.kind)) {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'put'; x.textContent = 'Add'; x.setAttribute('aria-label', 'Add to the session: ' + part);
        x.onclick = () => { if (!locked() && add(part)) { x.textContent = 'Added'; x.disabled = true; } };
        p.append(x);
      }
    }
  }
  const l = $('sLog'), end = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
  if (m.c) { li.dataset.c = m.c; for (const o of l.children) if (o.dataset.c === m.c) { o.remove(); break; } }
  let next = null;  // ordered by when each person pressed Enter, not by arrival
  while (li.at && (next ? next.previousSibling : l.lastChild)?.at > li.at) next = next ? next.previousSibling : l.lastChild;
  l.insertBefore(li, next); while (l.children.length > 200) l.firstChild.remove();
  for (const o of [li, li.nextSibling]) if (o?.at) {
    const before = o.previousSibling, other = before?.at && before.dataset.n !== o.dataset.n, gap = other ? (o.at - before.at) / 1000 : 9;
    o.classList.toggle('more', !!before && before.dataset.n === o.dataset.n);
    o.querySelector('small').textContent = gap < 5 ? `+${gap.toFixed(2)} s` : '';
  }
  if (end) l.scrollTop = l.scrollHeight;
  if (net && !m.sys && !onScreen(SES)) { unread++; chat(); paint(); }
}
function speak(text) {
  const x = tidy(text, 500);
  if (!x || !net) return false;
  if (net.role === 'host') { tell({ n: net.name, x, at: Date.now() }); return true; }
  if (!net.up || !net.conn?.open) { toast('Not connected to the host right now.'); return false; }
  const n = net, m = { k: 'chat', x, at: Date.now() + (n.skew || 0), c: newCode() };
  n.conn.send(m); line({ ...m, n: n.name });  // shown at once, replaced when the host confirms it
  const li = $('sLog').querySelector(`[data-c="${m.c}"]`);
  setTimeout(() => { if (net === n && li.isConnected) li.querySelector('small').textContent = 'Not delivered'; }, 6000);
  return true;
}
$('sForm').onsubmit = e => { e.preventDefault(); if (speak($('sText').value)) $('sText').value = ''; };

/* Starting, joining, leaving */
let door = null;
$('roomNoticeOK')?.addEventListener('click', () => $('roomNotice').close());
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
$('sLock').onchange = () => { if (net?.role !== 'host') return; net.rules.lock = $('sLock').checked; keepHost(net); people(); };
$('sGo').onclick = () => { const next = byStay(net.people)[0]; if (next) pass(next.peer, true); };
$('sEnd').onclick = () => {
  if (net.role === 'host') { const m = { k: 'bye', why: 'The host ended the session.' }; all(m); for (const w of net.wait.values()) w.c.send(m); keep(null); const n = net; net = { ...n, peer: null }; setTimeout(() => n.peer?.destroy(), 400); }
  close(); changed();
};
function resumeHost() {
  let v = null; try { v = JSON.parse(sessionStorage.getItem('mv.host')); } catch {}
  if (/^[a-z0-9]{12}$/.test(v?.code)) host(v.code, v.name, notes(v.log), 'resume', v.since, null, null, v.rules);
}
// Where the host's videos are when the page is refreshed. Without it everyone would be taken back to the start
const spot = t => {
  if (!/^(yt|twvod|file|local)$/.test(t.kind) || t.isLive) return null;
  const s = whereIs(t);
  if (!s) {
    if (t.back == null) return null;
    return t.finishedBack ? [t.back, true, true] : [t.back, !!t.restorePaused];
  }
  if (s.m === 'at' && s.p && s.d > 0 && s.pos === s.d && (t.kind === 'file' || t.kind === 'local')) return [s.d, true];
  // Remember an actual end separately from a user pause at the same frame.
  if ((t.kind === 'yt' || t.kind === 'twvod') && s.m === 'at' && s.p && s.d > 0 && s.pos > s.d - 3 &&
      (t.finishedBack || t.api?.ended?.())) return [Math.max(0, s.d - 2), true, true];
  // A YouTube player cannot open at its very end. It waits just before it instead of starting over for everyone
  if (s.m === 'at' && s.p && s.d > 0 && s.pos >= s.d - .05 && t.kind === 'yt') return [Math.max(0, s.d - 2), true];
  if (s.m !== 'at' || !Number.isFinite(s.pos) || s.pos < 0 || (s.d > 0 && s.pos >= s.d)) return null;
  return [s.pos, !!s.p];
};
const places = h => {
  try {
    const v = JSON.parse(sessionStorage.getItem('mv.host'));
    if (v?.page === h && Array.isArray(v.at)) return v.at.map((x, i) => {
      const id = v.ids?.[i], known = typeof id === 'string' && id;
      // A live stream has no position to restore, but guests keep its player too
      if (!Array.isArray(x) || !Number.isFinite(x[0]) || x[0] < 0) return known ? [null, false, id] : null;
      if (x[2] === true && x[1]) return [x[0], true, known || null, true];
      return known ? [x[0], !!x[1], id] : [x[0], !!x[1]];
    });
  } catch {}
  return [];
};
addEventListener('pagehide', () => {
  try { const v = JSON.parse(sessionStorage.getItem('mv.host')); if (v && net?.role === 'host') keep({ ...v, page: location.hash, at: tiles.map(spot), ids: tiles.map(t => t.sid) }); } catch {}
  const p = net?.peer; clearInterval(net?.beatTimer); clearInterval(net?.fineTimer); net = null; try { p?.destroy(); } catch {}  // net first, or closing connections announces guests as leaving
});
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

/* Who's live */
const YT_KEY = SET.youtube;
const ytKey = () => YT_KEY || store.get('ytKey', '');
async function ytGet(what, q) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${what}?` + new URLSearchParams({ ...q, key: ytKey() }));
  if (!res.ok) throw new Error(res.status === 403 ? 'YouTube refused: the key is limited, or today\'s free checks are used up.' : res.status === 400 ? 'YouTube did not accept the API key.' : 'YouTube did not answer. Try again in a moment.');
  return (await res.json()).items || [];
}
async function ytLives(channels) {
  const ids = (await Promise.all(channels.map(c => ytGet('playlistItems', { part: 'contentDetails', playlistId: 'UU' + c.id.slice(2), maxResults: 8 }).catch(e => { if (/refused|accept/.test(e.message)) throw e; return []; })))).flat().map(v => v.contentDetails.videoId);
  const out = [];
  for (let i = 0; i < ids.length; i += 50) out.push(...await ytGet('videos', { part: 'snippet,liveStreamingDetails', id: ids.slice(i, i + 50).join() }));
  return out.filter(v => v.snippet.liveBroadcastContent !== 'none').map(v => ({
    chan: v.snippet.channelId, name: v.snippet.channelTitle, title: v.snippet.title, url: 'https://youtu.be/' + v.id, live: v.snippet.liveBroadcastContent === 'live',
    seen: +v.liveStreamingDetails?.concurrentViewers || null, when: v.liveStreamingDetails?.scheduledStartTime }));
}
const ytFind = async at => { const [c] = await ytGet('channels', { part: 'snippet', forHandle: at }); if (!c) throw new Error(`YouTube has no channel called ${at}.`); return { p: 'yt', id: c.id, n: c.snippet.title }; };
async function fromChannel(at) {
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
    if (!token()) { if (tw.length || !yt.length) notes.push('Connect Twitch in Settings to see which Twitch channels are live, including the ones you follow there.'); tw.forEach(c => rows.push({ key: 'tw:' + c.id, name: c.id, own: true, title: 'Not checked' })); return; }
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
$('wKey').onchange = () => { store.set('ytKey', $('wKey').value.trim()); chapterCache.clear(); for (const t of tiles) if (t.chapters) { const id=t.chapters.id; resetChapters(t); loadChapters(t,id); } who(true); };
$('wNo').onclick = () => $('who').close();
$('bWho').onclick = () => act.who();
setInterval(() => { if ($('who').open && !document.hidden && Date.now() - whoAt > 150000) who(true); }, 15000);

/* The address bar holds the set of streams */
let mine = '';
const hash = () => tiles.length ? '#s=' + tiles.map(t => encodeURIComponent(t.kind === 'site' ? t.url : t.page || t.url)).join('|') + (focus ? '&f=' + (tiles.indexOf(focus) + 1) : '') : '';
function groups(list) {
  const out = []; let more = false;
  for (const s of list.split(/\||%7C/i)) { if (!s) more = true; else { if (more && out.length) out[out.length - 1].push(s); else out.push([s]); more = false; } }
  return out;
}
function load(h, localFiles = [], at = []) {
  const m = /^#s=([^&]*)(?:&f=(\d+))?/.exec(h);
  if (!m) return;
  for (const t of tiles.splice(0)) { t.run++; clearTimeout(t.timer); t.api?.stop?.(); t.el.remove(); }
  focus = null;
  const choices = (/[&]v=([0-9.]+)/.exec(h)?.[1] || '').split('.');
  for (const [i, group] of groups(m[1]).entries()) {
    try {
      // Old grouped links remain usable: open just the saved selection.
      const choice = Math.max(0, Math.min(group.length - 1, (+choices[i] || 1) - 1));
      add(decodeURIComponent(group[choice]).replace(/[\s,]/g, encodeURIComponent), true, localFiles[i], at[i]);
    } catch {}
  }
  if (m[2] && tiles.length > 1) focus = tiles[m[2] - 1] || null;
  changed();
}
addEventListener('hashchange', () => { if (location.hash !== mine && !joining()) load(location.hash); });

/* Controls */
let toastTimer;
function toast(text, label, act, ms = 6000) {
  const el = $('toast'); el.hidden = false; el.textContent = text;
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { el.hidden = true; b.remove(); act(); }; el.append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; el.replaceChildren(); }, ms);
}
const shiftAll = by => { if (!locked() && lineup) lineShift(by); tiles.forEach(t => { if (!t.lined) skip(t, by); }); };
const act = {
  grid: () => setFocus(null), focus: () => setFocus(focus || tiles[0]),
  side: () => { opt.side = opt.side === 'right' ? 'left' : 'right'; changed(); },
  mute: () => {
    const m = tiles.some(t => !t.muted);
    for (const t of tiles) {
      // Mute all also makes an existing automatic mute explicit.
      t.auto = false;
      if (t.muted !== m) setMuted(t, m);
    }
  },
  pause: () => { const p = !allPaused(), players = tiles.filter(t => t.api?.recovering || t.playing && t.api?.paused), done = players.filter(t => !t.api.recovering && ended(t)), all = done.length === players.length;
    let groupHandled = false;
    for (const t of players) {
      if (t.api.recovering) {
        t.restorePaused = p;
        if (p) t.api.pause();
        continue;
      }
      if (!all && done.includes(t)) continue;
      if (t.lined && t.playing && t.api?.pause) {
        if (groupHandled) continue;
        groupHandled = true;
      }
      toggle(t, p);
    }  // "resume" does not replay what already ended, unless everything did
    pauseLook(p);
  },
  back: () => shiftAll(-10),
  clear: () => {
    if (locked() || !tiles.length) return;
    const was = hash(), n = tiles.length, localFiles = tiles.map(t => t.localFile);
    lineStop(); for (const t of tiles.splice(0)) { t.run++; clearTimeout(t.timer); t.api?.stop?.(); t.el.remove(); }
    focus = null; changed();
    toast(n > 1 ? `Removed all ${n} streams.` : 'Removed the stream.', 'Undo', () => { if (!guest() && !tiles.length) load(was, localFiles); });
  },
  who: () => { $('who').showModal(); who(); },
  chat: () => { opt.chat = $('chat').hidden; changed(); if (opt.chat && $('chat').hidden) toast('Chat opens once a Twitch or live YouTube stream is playing.'); },
  full: () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {})
};
$('bView').onclick = () => focus ? act.grid() : act.focus(); $('bSide').onclick = act.side; $('bMute').onclick = act.mute;
$('bLive')?.remove();
$('bClear').onclick = act.clear; $('bPause').onclick = act.pause; $('bBack').onclick = act.back; $('bChat').onclick = act.chat; $('bFull').onclick = act.full;
$('bCopy').onclick = async () => {
  if (net) return invite();
  if (!tiles.length) return toast('Add a stream first.');
  try { await navigator.clipboard.writeText(location.href); toast('Link copied.'); } catch { toast('Copy the address from the address bar.'); }
};
$('oSolo').onchange = e => { opt.solo = e.target.checked; changed(); };
$('oEdge').onchange = e => { opt.edge = e.target.checked; if (!opt.edge) for (const t of tiles) try { t.api?.rate?.(1); } catch {} changed(); };
$('oSmall').onchange = e => { opt.small = e.target.value; for (const t of tiles) if (t.smallAt != null) t.smallAt = 1; changed(); };
$('oQual').onchange = e => { opt.quality = e.target.value; changed(); };
$('oStats').onchange = e => { opt.stats = e.target.checked; changed(); stats(); };
function stats() {
  for (const t of tiles) {
    const el = t.el.querySelector('.stats'); el.hidden = !opt.stats;
    if (opt.stats) { let x = []; try { x = t.api?.stats?.() || []; } catch {} el.textContent = x.filter(Boolean).join('  ') || 'No stats from this player'; }
  }
}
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
// Not a popover: Twitch pauses every player on the page while one is open
const menu = open => { $('menu').hidden = !open; $('bMore').setAttribute('aria-expanded', open); };
$('bMore').onclick = () => menu($('menu').hidden);
$('menu').addEventListener('click', e => { if (e.target.closest('button')) menu(false); });
$('hFile').onclick = $('bFile').onclick = () => { if (!locked()) pickFiles(addFiles); };
$('bSet').onclick = () => { $('opts').open = true; };
addEventListener('pointerdown', e => { if (!e.target.closest?.('#menu,#bMore')) menu(false); });
addEventListener('blur', () => menu(false));
addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && (!$('menu').hidden || $('opts').open)) { menu(false); $('opts').open = false; $('bMore').focus(); } });
$('add').onsubmit = e => { e.preventDefault(); if (add($('url').value)) { $('url').value = ''; $('url').blur(); } };
addEventListener('paste', e => {
  const s = e.clipboardData?.getData('text') || '';
  if (/https?:\/\//.test(s) && !(/^(url|hUrl)$/.test(e.target.id) && e.target.value) && !e.target.closest?.('dialog,#opts,#ses,#scChapters')) { e.preventDefault(); add(s); }
});
addEventListener('dragover', e => { if (!drag) e.preventDefault(); });
addEventListener('drop', e => { if (drag) return; e.preventDefault(); if (e.dataTransfer.files.length) { addFiles([...e.dataTransfer.files]); return; } const s = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text'); if (/^https?:/.test(s)) add(s); });
addEventListener('keydown', e => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input,select,textarea') || e.target.isContentEditable) return;
  if (document.querySelector('dialog[open],#opts[open]')) return;
  const big = focus || tiles[0];
  if (e.key === '[' || e.key === ']') {
    const t = tiles.find(o=>o.el.contains(e.target)) || big, rows=t?.chapters?.rows;
    if (!rows?.length || !canMove(t)) return;
    const i=chapterIndex(rows,t.api.where().pos), row=rows[Math.max(0,i+(e.key===']'?1:-1))];
    e.preventDefault(); if (row) seek(t,row.at); return;
  }
  if (e.key === ' ' && big && (e.shiftKey || !e.target.matches('button,summary'))) { e.preventDefault(); if (e.shiftKey) act.pause(); else toggle(big); return; }
  const by = { ArrowLeft: -10, ArrowRight: 10 }[e.key];
  if (by && big && !e.target.matches('[role=separator]')) { e.preventDefault(); if (e.shiftKey) shiftAll(by); else skip(big, by); return; }
  if (/^[1-9]$/.test(e.key)) { if (tiles[e.key - 1]) setFocus(tiles[e.key - 1]); return; }
  const k = { g: 'grid', s: 'side', m: 'mute', c: 'chat', f: 'full', w: 'who' }[e.key.toLowerCase()];
  if (k) act[k]();
});
addEventListener('pointerdown', e => { if (!$('opts').contains(e.target)) $('opts').open = false; });
{
  const g = $('grip'), set = v => {
    if (!sized) { sized = true; store.set('sized', true); }
    const rail = Math.min(.5, Math.max(.1, v));
    if (rail === opt.rail) return;
    opt.rail = rail; layout(false, true);
  };
  let raf = null, last = null;
  // Read the stage once per frame, even on high polling-rate mice.
  function flushDrag() {
    raf = null;
    const b = stage.getBoundingClientRect(), x = (last - b.left) / b.width;
    last = null;
    if (b.width) set(opt.side === 'right' ? 1 - x : x);
  }
  g.onpointerdown = e => { g.setPointerCapture(e.pointerId); stage.classList.add('busy'); };
  g.onpointermove = e => {
    if (!g.hasPointerCapture(e.pointerId)) return;
    last = e.clientX;
    if (raf == null) raf = requestAnimationFrame(flushDrag);
  };
  // After a quick drag, Firefox sends the click to whatever is under the pointer, which would make that video the large one
  g.onpointerup = () => {
    const stop = e => e.stopPropagation();
    addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true), 50);
  };
  g.ondblclick = () => { opt.rail = null; changed(); };
  g.onlostpointercapture = () => { if (last != null) { cancelAnimationFrame(raf); flushDrag(); } stage.classList.remove('busy'); store.set('opt', opt); };
  g.onkeydown = e => {
    const d = { ArrowLeft: -.02, ArrowRight: .02 }[e.key];
    if (d) { e.preventDefault(); set((opt.rail ?? .24) + (opt.side === 'right' ? -d : d)); store.set('opt', opt); }
  };
}
setInterval(() => {
  if (document.hidden) return;
  if (+opt.quality) tiles.forEach(quality);
  if (silent) { if (awake()) wake(); else if (!hinted && tiles.some(t => t.playing && !t.muted)) { hinted = true; toast('Click anywhere to turn the sound on.'); } return; }
  let diff = false;
  // A player takes a moment to report a change asked from here. Read back too early, its old state would undo the change
  for (const t of tiles) if (t.api && t.playing && Date.now() - (t.told || 0) > 1500) { try {
    const m = !!t.api.muted();
    if (!m) t.cold = false;
    // A Twitch recording that opened before the first click ignores being unmuted from here. Opened again, it has sound
    else if (t.cold && !t.muted && !t.lined) { if (!t.api.paused() && Date.now() > (t.quiet || 0)) { t.back = t.api.time(); mount(t); } continue; }
    if (m !== t.muted) { t.muted = m; t.auto = false; diff = true; }
  } catch {} }
  if (diff) paint();
  tiles.forEach(t => chase(t));
  if (opt.stats) stats();
}, 2000);

/* Start */
{
  let raf; new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => layout(false, true)); }).observe(stage);
  document.querySelectorAll('[data-i]').forEach(b => icon(b, b.dataset.i, b.title));
  againLook();
  paint();
  if (location.protocol === 'file:') toast('Opened as a file, YouTube and Twitch will refuse to play. Start it from a local server instead.');
  const before = backFromTwitch();
  twitchBox();
  if (token() || (watch().some(c => c.p === 'yt') && ytKey())) who(true);
  if (!joining()) { load(before ?? location.hash, [], places(before ?? location.hash)); resumeHost(); }
}
