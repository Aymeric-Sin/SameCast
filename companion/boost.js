// Runs inside embedded players. Raises volume past 100%, describes the sound so Samecast can line streams up, and moves players that take no commands themselves
const SITES = ['https://samecast.pages.dev'];  // the only pages it answers
const around = location.ancestorOrigins ? location.ancestorOrigins[0] : (() => { try { return new URL(document.referrer).origin; } catch { return ''; } })();
if (window.parent === window.top && window !== window.top && SITES.includes(around)) {
  const made = new WeakMap();
  let ctx = null, gain = 1, busy = false;

  // gain → limiter → trim. The limiter stops clipping, trim removes the make-up gain browsers add to it
  // Firefox's limiter reacts harder and longer to the same sound, so it starts later and lets go sooner there
  const MILD = /Firefox\//.test(navigator.userAgent), LIMIT = MILD ? 0 : -2, RATIO = 20;
  const chain = c => {
    const g = c.createGain(), l = c.createDynamicsCompressor(), trim = c.createGain();
    l.threshold.value = LIMIT; l.knee.value = 0; l.ratio.value = RATIO; l.attack.value = MILD ? .003 : .001; l.release.value = MILD ? .05 : .12;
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
          if (gain <= 1) continue;
          if (/^https?:/.test(v.currentSrc) && !v.crossOrigin && new URL(v.currentSrc).origin !== location.origin) continue;  // browsers would silence it
          ctx ||= new AudioContext();
          await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 400))]);
          if (ctx.state !== 'running') continue;  // needs a click first, retried below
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
  // Compute 32 pitch bands about 94 times a second while matching audio.
  const N = 2048, HOP = 512, BANDS = 32;
  // Allocate scratch space only when matching is requested. Each call is synchronous.
  let scratch;
  function makeScratch() {
    const win = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
    const cos = new Float64Array(N), sin = new Float64Array(N);
    for (let len = 2; len <= N; len <<= 1) {
      const half = len >> 1, a = -2 * Math.PI / len;
      for (let k = 0; k < half; k++) { cos[half + k] = Math.cos(a * k); sin[half + k] = Math.sin(a * k); }
    }
    return { win, cos, sin, re: new Float32Array(N), im: new Float32Array(N), power: new Float32Array(N / 2) };
  }
  function spectrum(x) {
    const { win, cos, sin, re, im, power } = scratch ||= makeScratch();
    im.fill(0);
    for (let i = 0, j = 0; i < N; i++) { re[j] = x[i] * win[i]; let m = N >> 1; while (m >= 1 && j & m) { j ^= m; m >>= 1; } j |= m; }
    for (let len = 2; len <= N; len <<= 1) {
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const wr = cos[half + k], wi = sin[half + k];
        for (let i = k; i < N; i += len) { const j = i + half, tr = re[j] * wr - im[j] * wi, ti = re[j] * wi + im[j] * wr; re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti; }
      }
    }
    for (let i = 0; i < power.length; i++) power[i] = re[i] * re[i] + im[i] * im[i];
    return power;
  }
  let ear = null;
  async function listen(seconds, id) {
    const tell = m => window.parent.postMessage({ mvHeard: { id, ...m } }, around);
    if (ear) ear();
    const v = [...document.querySelectorAll('video')].find(v => !v.paused) || document.querySelector('video');
    let c, p, media, on = true;
    // Works at any moment, also while the sound is still being set up
    const stop = ear = () => { if (!on) return; on = false; if (ear === stop) ear = null; if (p) p.onaudioprocess = null; media?.getTracks().forEach(t => t.stop()); c?.close().catch(() => {}); };
    try {
      const grab = v.captureStream || v.mozCaptureStream; media = grab.call(v); const track = media.getAudioTracks()[0];
      if (!track) throw new Error('no sound track');
      c = new AudioContext(); await Promise.race([c.resume(), new Promise(r => setTimeout(r, 1500))]);
      if (!on) return;
      if (c.state !== 'running') throw new Error('needs a click first');
      p = c.createScriptProcessor(HOP, 1, 1); const src = c.createMediaStreamSource(new MediaStream([track])), hush = c.createGain(); hush.gain.value = 0;
      const buf = new Float32Array(N), edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round(150 * (7000 / 150) ** (i / BANDS) / c.sampleRate * N));
      let n = 0, zero = Infinity, out = [], from = 0;
      p.onaudioprocess = e => {
        buf.copyWithin(0, HOP); buf.set(e.inputBuffer.getChannelData(0), N - HOP); n++;
        zero = Math.min(zero, performance.timeOrigin + performance.now() - n * HOP / c.sampleRate * 1000);  // the least delayed call gives the true clock
        const s = spectrum(buf);
        for (let b = 0; b < BANDS; b++) { let t = 1e-9; for (let i = edges[b]; i < Math.max(edges[b] + 1, edges[b + 1]); i++) t += s[i]; out.push(Math.log(t)); }
        const done = n * HOP / c.sampleRate >= seconds;
        if (out.length >= BANDS * 90 || done) { tell({ from, data: new Float32Array(out), zero, step: HOP / c.sampleRate * 1000, bands: BANDS, done }); from = n; out = []; }
        if (done) stop();
      };
      src.connect(p); p.connect(hush); hush.connect(c.destination);
    } catch (e) { if (on) { stop(); tell({ error: e.message }); } }
  }
  addEventListener('message', e => {
    const x = e.source === window.parent && e.origin === around && e.data && e.data.mvListen;
    if (x && x.seconds > 0) listen(Math.min(95, +x.seconds || 0), String(x.id).slice(0, 40)); else if (x && ear) ear();
  });
  setInterval(() => { if (gain > 1) apply(); }, 1000);  // ads and quality changes can replace the video element
  if (!/(^|\.)(youtube|twitch)\.(com|tv)$/.test(location.hostname)) {
    const video = samecastVideo(s => window.parent.postMessage({ mvState: s }, around));
    setInterval(video.tick, 250);
    addEventListener('message', e => { const m = e.source === window.parent && e.origin === around && e.data && e.data.mvDo; if (m) video.act(m); });
  }
  // Read only chapter labels and times exposed by the embedded player.
  function embeddedChapters(id) {
    const link = document.querySelector('.ytp-title-link[href],.ytp-youtube-button[href]');
    let current;
    try { current = link && new URL(link.href).searchParams.get('v'); } catch {}
    if ((current || location.pathname.split('/')[2]) !== id) return [];
    for (const track of document.querySelector('video')?.textTracks || []) {
      if (track.kind === 'chapters' && track.cues?.length >= 3)
        return Array.from(track.cues, cue => ({at:cue.startTime,title:cue.text}));
    }
    const rows=[];
    for (const item of document.querySelectorAll('.ytp-chapter-menu-item,.ytp-chapter-list-item,ytd-macro-markers-list-item-renderer')) {
      const stamp=item.querySelector('.ytp-chapter-menu-item-time,.ytp-chapter-list-item-time,#time')?.textContent?.trim();
      const title=item.querySelector('.ytp-chapter-menu-item-title,.ytp-chapter-list-item-title,#title')?.textContent?.trim();
      if (title && /^(?:\d+:)?\d{1,2}:[0-5]\d$/.test(stamp || '')) rows.push({at:stamp.split(':').reduce((n,v)=>60*n+Number(v),0),title});
    }
    if (rows.length >= 3) return rows;
    // Some embeds include a JSON chapters array in the original page.
    if (location.pathname !== '/embed/'+id) return [];
    for (const script of document.scripts) {
      if (script.src || !script.textContent.includes('"chapterRenderer"')) continue;
      const rows=markerRows(script.textContent);
      if (rows.length) return rows;
    }
    return [];
  }
  function markerRows(text) {
      for (const m of text.matchAll(/"chapters"\s*:\s*(?=\[)/g)) {
        const start=m.index+m[0].length;
        let depth=0, quoted=false;
        for(let i=start;i<Math.min(text.length,start+500000);i++){
          const ch=text[i];
          if(quoted && ch==='\\'){ i++; continue; }
          if(ch==='"') quoted=!quoted;
          if(quoted) continue;
          if(ch==='[') depth++;
          if(ch===']' && --depth===0){
            try{
              const entries=JSON.parse(text.slice(start,i+1));
              if(entries.length>=3 && entries.every(x=>x?.chapterRenderer)) return entries.map(({chapterRenderer:r})=>({
                at:Number(r.timeRangeStartMillis)/1000,title:r.title?.simpleText || r.title?.runs?.map(v=>v.text).join('')
              }));
            }catch{}
            break;
          }
        }
      }
    return [];
  }
  function watchChapters(html,id) {
    const start=html.indexOf('ytInitialPlayerResponse =');
    const data=html.indexOf('ytInitialData =');
    if (start < 0) return {};
    const player=html.slice(start,html.indexOf('</script>',start) < 0 ? undefined : html.indexOf('</script>',start));
    const details=player.slice(player.indexOf('"videoDetails":'));
    if (!details.includes('"videoId":"'+id+'"')) return {};
    const match=details.match(/"shortDescription"\s*:\s*("(?:[^"\\]|\\.)*")/);
    const description=match ? JSON.parse(match[1]).slice(0,6000) : '';
    return {description,rows:data < 0 ? [] : markerRows(html.slice(data))};
  }
  if (location.hostname === 'www.youtube.com') {
    let timer;
    addEventListener('message',e=>{
      const m=e.data?.mvChapters;
      if(e.source!==window.parent || e.origin!==around || !m || !/^[\w-]{11}$/.test(m.id) || typeof m.request!=='string') return;
      clearTimeout(timer);
      if (m.lookup === true) {
        const rows=embeddedChapters(m.id);
        const send=result=>window.parent.postMessage({mvChapterList:{id:m.id,request:m.request,checked:true,...result}},around);
        if (rows.length) return send({rows});
        // User opened Chapters. Only request the currently embedded public video.
        const titleLink=document.querySelector('.ytp-title-link[href]');
        const current=titleLink && new URL(titleLink.href,location.href).searchParams.get('v');
        if ((current || location.pathname.split('/')[2])!==m.id) return send({});
        fetch('/watch?v='+m.id,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)})
          .then(r=>r.ok?r.text():'').then(html=>send(watchChapters(html,m.id))).catch(()=>send({}));
        return;
      }
      let tries=0;
      const read=()=>{
        const rows=embeddedChapters(m.id);
        if(rows.length>=3) window.parent.postMessage({mvChapterList:{id:m.id,request:m.request,rows}},around);
        else if(++tries<4) timer=setTimeout(read,1500*tries);
      };
      read();
    });
  }
  const hello = () => window.parent.postMessage({ mvBoost: 'ready', mvEars: 1 }, around);
  hello(); addEventListener('load', hello);
}
