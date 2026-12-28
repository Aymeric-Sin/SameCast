// Runs inside embedded YouTube and Twitch players, and only acts when Samecast is the page around them and asks. Two jobs:
// 1. turn the sound up past 100%
// 2. for up to a minute and a half, describe the sound as rough loudness per pitch, so the page can line up streams of the same event.
//    That description goes to the page around the player and nowhere else. It cannot be turned back into sound.
const SITES = ['https://samecast.pages.dev', 'http://localhost:8000', 'http://localhost:8123'];   // the only pages this answers to
const around = location.ancestorOrigins ? location.ancestorOrigins[0] : (() => { try { return new URL(document.referrer).origin; } catch { return ''; } })();
if (window.parent === window.top && window !== window.top && SITES.includes(around)) {
  const made = new WeakMap();
  let ctx = null, gain = 1, busy = false;

  // gain → limiter → trim. Below the limit the sound is only multiplied, so it stays the same, just louder.
  // The limiter catches peaks that would clip. Browsers add a fixed make-up gain to it, which trim takes back out.
  const LIMIT = -2, RATIO = 20;
  const chain = c => {
    const g = c.createGain(), l = c.createDynamicsCompressor(), trim = c.createGain();
    l.threshold.value = LIMIT; l.knee.value = 0; l.ratio.value = RATIO; l.attack.value = .001; l.release.value = .12;
    trim.gain.value = 10 ** (.6 * (LIMIT - LIMIT / RATIO) / 20);
    g.connect(l).connect(trim).connect(c.destination);
    return g;
  };

  async function apply() {
    if (busy) return; busy = true;
    try {
      for (const v of document.querySelectorAll('video')) {
        let n = made.get(v);
        if (!n) {
          if (gain <= 1) continue;                      // never touch a player that does not need it
          ctx ||= new AudioContext();
          await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 400))]);
          if (ctx.state !== 'running') continue;        // the browser wants a click first; tried again below, sound untouched meanwhile
          const src = ctx.createMediaElementSource(v), g = chain(ctx);
          made.set(v, n = { src, g, on: null });
        }
        const on = gain > 1;
        if (n.on !== on) { n.src.disconnect(); n.src.connect(on ? n.g : ctx.destination); n.on = on; }
        n.g.gain.setTargetAtTime(gain, ctx.currentTime, .02);
        if (ctx.state === 'suspended') ctx.resume();
      }
    } catch (e) { console.debug('Samecast booster:', e.message); }
    busy = false;
  }

  addEventListener('message', e => {
    const x = e.source === window.parent && e.origin === around && e.data && e.data.mvBoost;
    if (Number.isFinite(x) && x >= 1) { gain = Math.min(3, x); apply(); }
  });
  // Listening: 32 pitch bands, about 94 times a second
  const N = 2048, HOP = 512, BANDS = 32, win = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
  function spectrum(x) {                                // plain in-place FFT, returns power per bin
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0, j = 0; i < N; i++) { re[j] = x[i] * win[i]; let m = N >> 1; while (m >= 1 && j & m) { j ^= m; m >>= 1; } j |= m; }
    for (let len = 2; len <= N; len <<= 1) {
      const a = -2 * Math.PI / len, half = len >> 1;
      for (let k = 0; k < half; k++) {
        const wr = Math.cos(a * k), wi = Math.sin(a * k);
        for (let i = k; i < N; i += len) { const j = i + half, tr = re[j] * wr - im[j] * wi, ti = re[j] * wi + im[j] * wr; re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti; }
      }
    }
    return re.subarray(0, N / 2).map((r, i) => r * r + im[i] * im[i]);
  }
  let ear = null;
  async function listen(seconds, id) {
    const tell = m => window.parent.postMessage({ mvHeard: { id, ...m } }, around);
    if (ear) ear();
    const v = [...document.querySelectorAll('video')].find(v => !v.paused) || document.querySelector('video');
    let c;
    try {
      const grab = v.captureStream || v.mozCaptureStream, media = grab.call(v), track = media.getAudioTracks()[0];
      if (!track) throw new Error('no sound track');
      c = new AudioContext(); await Promise.race([c.resume(), new Promise(r => setTimeout(r, 1500))]);
      if (c.state !== 'running') throw new Error('needs a click first');
      const src = c.createMediaStreamSource(new MediaStream([track])), p = c.createScriptProcessor(HOP, 1, 1), hush = c.createGain(); hush.gain.value = 0;
      const buf = new Float32Array(N), edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round(150 * (7000 / 150) ** (i / BANDS) / c.sampleRate * N));
      let n = 0, zero = Infinity, out = [], from = 0;
      const stop = ear = () => { p.onaudioprocess = null; ear = null; track.stop(); c.close(); };
      p.onaudioprocess = e => {
        buf.copyWithin(0, HOP); buf.set(e.inputBuffer.getChannelData(0), N - HOP); n++;
        zero = Math.min(zero, performance.timeOrigin + performance.now() - n * HOP / c.sampleRate * 1000);   // the least delayed call gives the true clock
        const s = spectrum(buf);
        for (let b = 0; b < BANDS; b++) { let t = 1e-9; for (let i = edges[b]; i < Math.max(edges[b] + 1, edges[b + 1]); i++) t += s[i]; out.push(Math.log(t)); }
        const done = n * HOP / c.sampleRate >= seconds;
        if (out.length >= BANDS * 90 || done) { tell({ from, data: new Float32Array(out), zero, step: HOP / c.sampleRate * 1000, bands: BANDS, done }); from = n; out = []; }
        if (done) stop();
      };
      src.connect(p); p.connect(hush); hush.connect(c.destination);
    } catch (e) { c?.close(); tell({ error: e.message }); }
  }
  addEventListener('message', e => {
    const x = e.source === window.parent && e.origin === around && e.data && e.data.mvListen;
    if (x && x.seconds > 0) listen(Math.min(95, +x.seconds || 0), String(x.id).slice(0, 40)); else if (x && ear) ear();
  });
  setInterval(() => { if (gain > 1) apply(); }, 1000);  // ads and quality changes can swap the video element
  const hello = () => window.parent.postMessage({ mvBoost: 'ready', mvEars: 1 }, around);
  hello(); addEventListener('load', hello);
}
