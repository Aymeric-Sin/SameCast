// Runs in a page that was opened from Samecast, for example a streaming site. Keeps its video in time with the session
if (!globalThis.samecastSite) {
  globalThis.samecastSite = true;
  let last = Date.now(), timer;
  const stop = () => { clearInterval(timer); globalThis.samecastSite = false; };
  const say = m => { try { chrome.runtime.sendMessage(m).catch(() => {}); } catch { stop(); } };  // the extension was updated or removed
  const v = samecastVideo(s => say({ k: 'state', s }));
  chrome.runtime.onMessage.addListener(m => { if (m.k === 'do') v.act(m.m); else if (m.k === 'stop') stop(); });
  timer = setInterval(() => {
    if (v.send()) last = Date.now();
    else if ((window === window.top || document.querySelector('iframe[src]')) && Date.now() - last > 3000) { last = Date.now(); say({ k: 'look', frames: [...document.querySelectorAll('iframe[src]')].filter(f => f.offsetWidth * f.offsetHeight > 60000 && !/doubleclick|googlesyndication|adservice|adnxs|taboola|outbrain|amazon-adsystem|criteo|(^|[^a-z])ads?[^a-z]/i.test(f.src)).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight).map(f => { try { return new URL(f.src).origin; } catch { return ''; } }).filter(o => /^https:/.test(o)).slice(0, 5) }); }  // the player may sit in a frame that loaded later
  }, 250);
}
