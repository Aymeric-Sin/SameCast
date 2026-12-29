// Reads and moves the video of one page: an embedded player on Samecast, or a site opened in its own window
globalThis.samecastVideo ||= tell => {
  // Netflix breaks when a page moves its video directly
  const still = /(^|\.)netflix\.com$/.test(location.hostname), events = ['play', 'pause', 'seeked', 'ratechange', 'durationchange'];
  let wired = null;
  function select(next) {
    if (wired === next) return;
    for (const event of events) wired?.removeEventListener(event, send);
    wired = next;
    for (const event of events) wired?.addEventListener(event, send);
  }
  // The main video is large, long and has sound. Ads, previews and backgrounds are short, looped, muted or sit in a box named after what they are
  const ADS = /(^|[^a-z])(ads?|adbox|advert\w*|sponsor\w*|promo\w*|pre-?roll|mid-?roll|banner|teaser|preview|thumb\w*)([^a-z]|$)/i;
  const named = (v, pattern = ADS) => { for (let e = v, i = 0; e && e !== document.body && i < 5; e = e.parentElement, i++) if (pattern.test(`${e.id} ${typeof e.className === 'string' ? e.className : ''}`)) return true; return false; };
  const AD_ONLY = /(^|[^a-z])(ads?|adbox|advert[a-z]*|sponsor[a-z]*|pre-?roll|mid-?roll|banner)([^a-z]|$)/i;
  const PREVIEW = /(^|[^a-z])(teaser|preview|thumb[a-z]*|poster|background|avatar)([^a-z]|$)/i;
  function score(v) {
    if (v.readyState < 1) return 0;
    const r = v.getBoundingClientRect();
    if (r.width < 120 || r.height < 70) return 0;
    const d = v.duration, live = d === Infinity, style = getComputedStyle(v);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return 0;
    if (named(v, PREVIEW) && (v.loop || (v.muted && v.autoplay && !v.controls))) return 0;
    return r.width * r.height * (v.paused ? 1 : 1.5) * (live ? 2 : d >= 600 ? 4 : d >= 180 ? 2 : d < 65 ? .2 : 1) * (v.loop ? .1 : 1) * (v.muted && v.autoplay && !v.controls ? .5 : 1) * (named(v) ? .15 : 1);
  }
  let page = '', longest = 0;
  // Many players show ads in the same video element. Then its length drops for a while
  const isAd = v => {
    if (page !== location.pathname) { page = location.pathname; longest = 0; }
    if (named(v, AD_ONLY)) return true;
    if (Number.isFinite(v.duration)) longest = Math.max(longest, v.duration);
    return Number.isFinite(v.duration) && longest >= 180 && v.duration < 180 && v.duration < longest * .5;
  };
  const best = () => {
    let top = null, size = 0;
    for (const v of document.querySelectorAll('video')) { const a = score(v); if (a > size) { top = v; size = a; } }
    select(top);
    return [top, size];
  };
  let sent = 0, was = null;
  function send(found) {
    const [v, size] = Array.isArray(found) ? found : best(); if (!v) { was = null; return false; }
    sent = Date.now(); was = v;
    const live = !Number.isFinite(v.duration);
    const ad = isAd(v);
    // Newly clicked pages do not become tiles from a thumbnail, looping preview,
    // or player that has not started. Existing tiles can still sync paused video.
    const eligible = !ad && !v.loop && !named(v, PREVIEW) &&
      (v.duration === Infinity || Number.isFinite(v.duration) && v.duration > 0) &&
      (v.currentTime > 0 || !v.paused && v.readyState >= 3);
    tell({ t: v.currentTime, d: live ? 0 : v.duration, p: v.paused, r: v.playbackRate, m: v.muted, w: v.readyState < 3 || v.seeking, live, still, size, ad, eligible, at: Date.now() });
    return true;
  }
  // Changes are sent at once. In between, twice a second is enough while playing and once while paused, since Samecast counts on by itself
  function tick() {
    const now = Date.now(), wait = was?.isConnected && was.paused ? 950 : 450;
    if (was?.isConnected && was.readyState > 0 && now - sent < wait) return true;
    return send(best());
  }
  const act = m => {
    if (m?.k === 'ask') return void send();
    const [v] = best(); if (!v || !m) return; const x = m.x;
    if (isAd(v) && /^(seek|rate|live)$/.test(m.k)) return;  // ads play as they are
    if (m.k === 'play') v.play().catch(() => {});
    else if (m.k === 'pause') v.pause();
    else if (m.k === 'mute') v.muted = !!x;
    else if (!Number.isFinite(x)) { if (m.k === 'live' && v.seekable.length) { v.currentTime = v.seekable.end(v.seekable.length - 1) - 2; v.play().catch(() => {}); } }
    else if (m.k === 'seek' && !still) v.currentTime = Math.max(0, x);
    else if (m.k === 'rate' && !still) v.playbackRate = Math.max(.25, Math.min(4, x));
    else if (m.k === 'volume') v.volume = Math.max(0, Math.min(1, x));
  };
  return { send, tick, act, dispose: () => { was = null; select(null); } };
};
