// Runs in a page that was opened from Samecast, for example a streaming site. Keeps its video in time with the session
if (!globalThis.samecastSite) {
  globalThis.samecastSite = true;
  let last = Date.now(), timer, active = true, hadVideo = false;
  const stop = () => { active = false; clearInterval(timer); v.dispose(); chrome.runtime.onMessage.removeListener(receive); window.removeEventListener('pagehide', lost); globalThis.samecastSite = false; };
  const say = m => { if (!active) return; try { chrome.runtime.sendMessage(m).catch(() => {}); } catch { stop(); } };  // the extension was updated or removed
  const v = samecastVideo(s => { hadVideo = true; say({ k: 'state', s }); });
  const lost = () => { if (hadVideo) { hadVideo = false; say({ k: 'lost' }); } };
  window.addEventListener('pagehide', lost);
  const receive = m => { if (m.k === 'do') v.act(m.m); else if (m.k === 'stop') stop(); };
  chrome.runtime.onMessage.addListener(receive);
  // Inspect only visible, plausibly video-sized frames. Decorative and ad
  // widgets are not candidates for extension permission or playback control.
  function candidateFrames() {
    const unrelated = /doubleclick|googlesyndication|googletagmanager|adservice|adnxs|taboola|outbrain|amazon-adsystem|criteo|(^|[^a-z])(ads?|advert[a-z]*|analytics|tracking|pixel|banner|avatar|profile|account|login|chat|comments?|widget|captcha|thumbnail|poster)([^a-z]|$)/i;
    const out = [];
    for (const f of document.querySelectorAll('iframe[src]')) {
      let u; try { u = new URL(f.src); } catch { continue; }
      const label = [u.hostname, u.pathname, f.id, f.name, f.title, f.className].join(' ');
      if (u.protocol !== 'https:' || unrelated.test(label)) continue;
      const evidence = /\b(video|player|embed|playback)\b/i.test(label) || f.allowFullscreen || /(?:fullscreen|autoplay)/i.test(f.allow || '');
      if (!evidence && u.pathname === '/' && !u.search) continue;  // generic homepages aren't credible players
      const r = f.getBoundingClientRect();
      if (r.width < 160 || r.height < 90 || r.width * r.height < 60000) continue;
      const style = getComputedStyle(f);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      out.push({ origin: u.origin, score: r.width * r.height * (evidence ? 3 : 1) });
    }
    return [...new Set(out.sort((a, b) => b.score - a.score).map(f => f.origin))].slice(0, 5);
  }
  timer = setInterval(() => {
    if (v.tick()) { last = Date.now(); return; }
    lost();
    if (Date.now() - last > 3000 && (window === window.top || document.querySelector('iframe[src]'))) {
      last = Date.now(); say({ k: 'look', frames: candidateFrames() });
    }
  }, 250);
}
