// Connects a video in one tab to Samecast in another. Only pages opened from Samecast, or where you click this extension's button, are touched
const SITES = ['https://samecast.pages.dev'];
const inside = new Map();  // video tab: origins of large frames whose video we cannot see yet
const frames = new Map();  // video tab: the frame that holds its main video
const FRESH_MS = 6000, watches = new Map(), badges = new Map();
// A successful script injection is not proof of video playback. Only current
// state reports can make a tab "on"; silence returns it to the waiting badge.
let kept = null;  // the stored state, read again only after the browser unloaded this script
const get = () => kept ||= chrome.storage.session.get(['links', 'wants', 'offers', 'recent', 'pending'])
  .then(data => ({ links: {}, wants: {}, pending: {}, offers: {}, ...data }))
  .catch(error => { kept = null; throw error; });
const UNCHANGED = Symbol();
let queue = Promise.resolve();
const change = f => queue = queue.then(async () => { const s = await get(); const r = await f(s); if (r !== UNCHANGED) await chrome.storage.session.set(s); return r; }).catch(() => { kept = null; });
const toPage = (tab, m) => chrome.tabs.sendMessage(+tab, m, { frameId: 0 }).catch(() => {});
// Every name under these belongs to somebody else, so permission for one must not cover the others
const SHARED = /(^|\.)(github\.io|gitlab\.io|pages\.dev|workers\.dev|vercel\.app|netlify\.app|web\.app|firebaseapp\.com|herokuapp\.com|onrender\.com|fly\.dev|surge\.sh|glitch\.me|repl\.co|replit\.app|blogspot\.com|wordpress\.com|weebly\.com|wixsite\.com|neocities\.org|tumblr\.com|b-cdn\.net|r2\.dev|cloudfront\.net|amazonaws\.com|azurewebsites\.net|appspot\.com|ngrok\.io|ngrok-free\.app)$/;
const domain = host => { if (SHARED.test(host)) return host; const p = host.split('.'), n = p.length > 2 && /^(co|com|net|org|ne|or|ac)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? 3 : 2; return p.slice(-n).join('.'); };
const hostOf = u => { try { return new URL(u).hostname; } catch { return ''; } };
// The tab's own address can hold more, like private codes that Samecast left out. Loading it again would stop the video
const sameVideo = (want, now) => { try { const a = new URL(want), b = new URL(now); return a.hostname === b.hostname && a.pathname.replace(/\/$/, '') === b.pathname.replace(/\/$/, '') && [...a.searchParams].every(([k, v]) => b.searchParams.get(k) === v); } catch { return false; } };
const fromSamecast = s => s.frameId === 0 && SITES.includes(s.origin || new URL(s.url).origin);
const currentProbe = (pending, url) => pending && Date.now() - pending.at < 120000 && sameVideo(pending.url, url);
const confirmedVideo = s => s && s.eligible === true && !s.ad;
const expireProbe = tab => change(s => {
  const p = s.pending[tab];
  if (s.links[tab] || !p || Date.now() - p.at < 120000) return;
  delete s.pending[tab];
  chrome.tabs.sendMessage(tab, { k: 'stop' }).catch(() => {});
  flag(tab, '?', 'No video detected. Start playback and click again.');
});

async function inject(tab) {
  try { await chrome.scripting.executeScript({ target: { tabId: tab, allFrames: true }, files: ['video.js', 'site.js'] }); return true; } catch { return false; }
}
const linkFor = (s, page, id) => Object.keys(s.links).find(k => s.links[k].page === page && s.links[k].id === id);
const freshFrame = tab => {
  const f = frames.get(tab);
  return f && Date.now() - f.at < FRESH_MS ? f : null;
};
const missingFrames = tab => [...new Set([...inside.get(tab)?.values() || []].flat())];
function showStatus(tab) {
  const f = freshFrame(tab);
  if (f && !f.ad) return flag(tab, 'on', 'Video detected; Samecast playback controls are available');
  if (missingFrames(tab).length) return flag(tab, '!', 'A possible video frame needs permission. Stay on this page and click again.');
  if (f?.ad) return flag(tab, 'ad', 'Ad detected; waiting for the main video');
  flag(tab, '...', 'Connected to the page; waiting for video. Click again if it is already playing.');
}
function stopWatch(tab) {
  if (watches.has(tab)) clearTimeout(watches.get(tab));
  watches.delete(tab);
}
function watch(tab) {
  if (watches.has(tab) || !frames.has(tab)) return;
  const delay = Math.max(1, FRESH_MS - (Date.now() - frames.get(tab).at));
  watches.set(tab, setTimeout(() => {
    watches.delete(tab);
    if (freshFrame(tab)) return watch(tab);
    showStatus(tab); // keep the last frame for routing, but it is no longer fresh
  }, delay));
}
function lostFrame(tab, from) {
  const f = frames.get(tab);
  if (!f || f.id !== from.frameId || (f.doc && from.documentId && f.doc !== from.documentId)) return;
  frames.delete(tab); stopWatch(tab); showStatus(tab);
}
// A sleeping worker forgets the frame. Wait for a report, never for a guessed startup time.
const wakes = new Map();
function cancelWake(tab) {
  const w = wakes.get(tab);
  if (!w) return;
  clearTimeout(w.expiry); clearTimeout(w.flush);
  wakes.delete(tab);
}
function deliver(tab, frame, m) {
  const target = frame.doc ? { documentId: frame.doc } : { frameId: frame.id };
  chrome.tabs.sendMessage(tab, { k: 'do', m }, target).catch(() => {});
}
function control(s, tab, m) {
  const f = freshFrame(tab);
  let w = wakes.get(tab);
  if (w && (w.link !== s.links[tab] || Date.now() >= w.until)) { cancelWake(tab); w = null; }
  if (!w && f) return deliver(tab, f, m);
  if (!w) {
    w = { link: s.links[tab], until: Date.now() + 2000, commands: [] };
    wakes.set(tab, w);
    w.expiry = setTimeout(() => cancelWake(tab), 2000);
    chrome.tabs.sendMessage(tab, { k: 'do', m: { k: 'ask' } }).catch(() => {});
  }
  if (m.k === 'ask') return;
  if (w.commands.length >= 32) w.commands.shift();
  w.commands.push(m);
}
function resumeControls(s, tab) {
  const w = wakes.get(tab);
  if (!w || w.flush) return;
  // Give simultaneous frame replies a chance to select the main video.
  w.flush = setTimeout(() => {
    if (wakes.get(tab) !== w) return;
    const f = freshFrame(tab);
    if (!f) { w.flush = null; return; }
    cancelWake(tab);
    if (s.links[tab] !== w.link || Date.now() >= w.until) return;
    for (const m of w.commands) deliver(tab, f, m);
  }, 80);
}
function resetVideo(tab) {
  cancelWake(tab);
  frames.delete(tab); inside.delete(tab); stopWatch(tab);
}
function disconnected(tab) {
  resetVideo(tab); flag(tab, '', 'Click to connect a video to Samecast'); badges.delete(tab);
}


chrome.runtime.onMessage.addListener((m, from) => {
  const tab = from.tab?.id; if (tab == null || !m) return;
  if (m.k === 'state') return void relay(tab, from, m.s);
  if (m.k === 'lost') return lostFrame(tab, from);
  if (m.k === 'look') return void get().then(async s => {
    const l = s.links[tab], p = s.pending[tab]; if (!l && !currentProbe(p, from.tab.url)) { if (p) expireProbe(tab); return; } if (freshFrame(tab)?.main) return;  // its video is already known, other frames do not matter
    await inject(tab);
    const list = (Array.isArray(m.frames) ? m.frames : []).filter(o => /^https:\/\/[\w.-]+$/.test(o) && domain(hostOf(o)) !== (l || p).dom), miss = [];
    for (const o of list) if (!await chrome.permissions.contains({ origins: [o + '/*'] })) miss.push(o);
    const latest = await get();
    if (!latest.links[tab] && !currentProbe(latest.pending[tab], from.tab.url)) return;
    const mine = inside.get(tab) || new Map(); inside.set(tab, mine); mine.set(from.frameId, miss);
    // State may arrive during async injection/permission checks. Never replace
    // a freshly detected main video's status with another frame's warning.
    if (freshFrame(tab) && !freshFrame(tab).ad) { inside.delete(tab); return showStatus(tab); }
    const missing = missingFrames(tab), linked = latest.links[tab];
    if (linked && missing.length) toPage(linked.page, { k: 'inside', id: linked.id, host: hostOf(missing[0]) });
    showStatus(tab);
  });
  if (!fromSamecast(from)) return;
  if (m.k === 'want') change(s => { s.wants[tab] = m.list; s.recent = tab; for (const [k, l] of Object.entries(s.links)) if (l.page === tab && !m.list.some(w => w.id === l.id)) { delete s.links[k]; disconnected(+k); chrome.tabs.sendMessage(+k, { k: 'stop' }).catch(() => {}); } });
  else if (m.k === 'took') change(async s => { const o = s.offers?.[m.tab]; if (!o || o.page !== tab) return; delete s.offers[m.tab]; delete s.pending[m.tab]; const current = await chrome.tabs.get(m.tab).catch(() => null); if (!current || !sameVideo(o.url, current.url)) return; return join(s, m.tab, tab, m.id, o.dom); });
  else if (m.k === 'discard') change(s => { const o = s.offers[m.tab]; if (o?.page === tab) { delete s.offers[m.tab]; chrome.tabs.sendMessage(m.tab, { k: 'stop' }).catch(() => {}); disconnected(m.tab); } });
  else if (m.k === 'do' && m.m) get().then(s => {
    const videoTab = +linkFor(s, tab, m.id);
    if (videoTab) control(s, videoTab, m.m);
  });
  else if (m.k === 'open' && /^https:\/\//.test(m.url)) change(async s => {
    const old = linkFor(s, tab, m.id);
    if (old) { try { const there = sameVideo(m.url, (await chrome.tabs.get(+old)).url), t = await chrome.tabs.update(+old, there ? { active: true } : { url: m.url, active: true }); chrome.windows.update(t.windowId, { focused: true }); return; } catch { delete s.links[old]; disconnected(+old); } }
    const w = await chrome.windows.create({ url: m.url, focused: true });
    s.links[w.tabs[0].id] = { page: tab, id: m.id, dom: domain(hostOf(m.url)) };
    showStatus(w.tabs[0].id);
  });
});

async function relay(tab, from, s) {
  if (!s || typeof s !== 'object') return;
  const data = await get(), l = data.links[tab];
  if (l && from.tab.url && domain(hostOf(from.tab.url)) !== l.dom) return;
  if (!l) {
    const p = data.pending[tab];
    if (!currentProbe(p, from.tab.url)) { if (p) expireProbe(tab); return; }
    if (!confirmedVideo(s)) return;
    return change(async data => {
      const p = data.pending[tab];
      if (data.links[tab] || data.offers[tab] || !currentProbe(p, from.tab.url)) return;
      // Only send an offer for the explicitly clicked page, not a different
      // redirect or popup, and only after actual video has been detected.
      delete data.pending[tab];
      data.offers[tab] = { page: p.page, dom: p.dom, url: p.url, at: Date.now() };
      flag(tab, '...', 'Video detected; adding it to Samecast');
      await chrome.tabs.sendMessage(p.page, { k: 'offer', tab, url: from.tab.url, title: from.tab.title || '' }, { frameId: 0 }).catch(() => { delete data.offers[tab]; flag(tab, '?', 'Open Samecast first and click again'); });
    });
  }
  const now = Date.now(), f = frames.get(tab);
  if (f && f.id !== from.frameId && now - f.at < 1500) {
    const main = !s.ad && (s.live || s.d >= 65);
    if (f.main && !main || !!f.main === !!main && s.size < f.size * 1.2) return;
  }
  if (!s.ad) inside.delete(tab);
  frames.set(tab, { id: from.frameId, doc: from.documentId, at: now, size: s.size, ad: !!s.ad, main: !s.ad && (s.live || s.d >= 65) });
  showStatus(tab); watch(tab); resumeControls(data, tab);
  toPage(l.page, { k: 'state', id: l.id, s, url: from.tab.url || '', title: from.tab.title || '' });
}

const usable = tab => /^https:/.test(tab.url || '') && !SITES.includes(new URL(tab.url).origin);
const flag = (tab, text, tip) => {
  const key = text + '|' + tip;
  if (badges.get(tab) === key) return; // do not update the badge on every video heartbeat
  badges.set(tab, key);
  chrome.action.setBadgeText({ tabId: tab, text }).catch(() => {});
  chrome.action.setTitle({ tabId: tab, title: tip }).catch(() => {});
  const color = { on: '#237a48', '...': '#936207', '!': '#bc3737', ad: '#6d56a3', '?': '#626977' }[text];
  if (color) chrome.action.setBadgeBackgroundColor({ tabId: tab, color }).catch(() => {});
};
async function join(s, tab, page, id, dom) {
  const old = linkFor(s, page, id);
  if (old && +old !== tab) { delete s.links[old]; disconnected(+old); chrome.tabs.sendMessage(+old, { k: 'stop' }).catch(() => {}); }
  delete s.pending[tab]; delete s.offers[tab];
  s.links[tab] = { page, id, dom, on: true };
  await chrome.storage.session.set(s);
  showStatus(tab);
  const ok = await inject(tab);
  if (ok || freshFrame(tab)) showStatus(tab);
  else flag(tab, '!', 'Could not inspect this page; allow access and click again.');
  toPage(page, { k: ok ? 'joined' : 'refused', id });
}
const connect = tab => change(async s => {
  const dom = domain(hostOf(tab.url));
  const previous = s.links[tab.id];
  if (previous && previous.dom !== dom) {
    delete s.links[tab.id]; disconnected(tab.id);
    toPage(previous.page, { k: 'gone', id: previous.id });
  }
  const now = s.links[tab.id];
  const same = Object.entries(s.wants).flatMap(([page, list]) => list.map(w => ({ page: +page, ...w }))).filter(w => w.url && sameVideo(w.url, tab.url));
  const w = now ? { page: now.page, id: now.id } : same.find(w => !linkFor(s, w.page, w.id));
  if (w) return join(s, tab.id, w.page, w.id, dom);
  // New pages wait for playback evidence before Samecast creates a tile.
  const page = s.wants[s.recent] ? s.recent : +Object.keys(s.wants).pop();
  if (!page) return flag(tab.id, '?', 'Open samecast.pages.dev first, then click here again');
  if (currentProbe(s.offers[tab.id], tab.url)) return;
  delete s.offers[tab.id];
  s.pending[tab.id] = { page, dom, url: tab.url, at: Date.now() };
  await chrome.storage.session.set(s);
  flag(tab.id, '...', 'Waiting for a video on this page; start playback. No tile is added yet.');
  const ok = await inject(tab.id);
  if (!ok) flag(tab.id, '!', 'Could not inspect this page; allow access and click again');
});
chrome.action.onClicked.addListener(tab => {
  if (!usable(tab)) return flag(tab.id, '', 'Click this on the page with your video, not here');
  // Asked first, since browsers only allow the question right after a click. Without it, only this page can be used, not its frames or the next one
  const more = missingFrames(tab.id).map(o => o + '/*');
  const asked = chrome.permissions.request({ origins: [`https://*.${domain(hostOf(tab.url))}/*`, ...more] }).catch(() => false);
  chrome.storage.session.set({ asking: { id: tab.id, url: tab.url, title: tab.title, at: Date.now() } });
  asked.then(() => chrome.storage.session.remove('asking').then(() => connect(tab)));
});
// The browser may unload this script while the question is open
chrome.permissions.onAdded.addListener(() => setTimeout(async () => {
  const { asking } = await chrome.storage.session.get('asking');
  if (asking) { await chrome.storage.session.remove('asking'); if (Date.now() - asking.at < 120000) connect(asking); }
}, 400));
// Right-click on the button. With this, no site asks again
chrome.contextMenus.onClicked.addListener((m, tab) => {
  if (m.menuItemId !== 'all') return;
  chrome.permissions.request({ origins: ['https://*/*'] }).then(ok => { if (ok && tab && usable(tab)) connect(tab); }).catch(() => {});
});
// Samecast tabs that were open before the extension was installed
chrome.runtime.onInstalled.addListener(async () => {
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({ id: 'all', title: 'Allow on every site, so it never asks again', contexts: ['action'] }));
  for (const site of SITES) for (const t of await chrome.tabs.query({ url: new URL(site).protocol + '//' + new URL(site).hostname + '/*' }).catch(() => [])) chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['bridge.js'] }).catch(() => {});
});
chrome.tabs.onUpdated.addListener((tab, x, info) => {
  if (x.url) cancelWake(tab);
  if (x.status === 'loading') {
    resetVideo(tab);
    change(s => {
      if (s.links[tab]) showStatus(tab);
      let dirty = false;
      for (const map of [s.pending, s.offers]) {
        if (x.url && map[tab] && !sameVideo(map[tab].url, x.url)) { delete map[tab]; dirty = true; }
      }
      if (!dirty) return UNCHANGED;
    });
  }
  if (x.status !== 'complete') return;
  change(async s => {
    const l = s.links[tab];
    if (!l) return UNCHANGED;
    if (info.url && domain(hostOf(info.url)) !== l.dom) {
      delete s.links[tab]; disconnected(tab); toPage(l.page, { k: 'gone', id: l.id });
      return;
    }
    const ok = await inject(tab);
    if (ok) {
      showStatus(tab);
      if (!l.on) { l.on = true; return; }
    } else if (!freshFrame(tab)) {
      flag(tab, '!', 'Could not inspect this page; allow access and click again.');
      toPage(l.page, { k: 'gone', id: l.id });
    }
    return UNCHANGED;
  });
});
chrome.tabs.onRemoved.addListener(tab => { resetVideo(tab); badges.delete(tab); change(s => {
  const l = s.links[tab];
  if (s.recent === tab) s.recent = null;
  else if (!l && !s.wants[tab] && !s.pending[tab] && !s.offers[tab] &&
    ![s.links, s.pending, s.offers].some(map => Object.values(map).some(x => x.page === tab))) return UNCHANGED;
  delete s.links[tab]; delete s.wants[tab]; delete s.pending[tab]; delete s.offers[tab];
  if (l) toPage(l.page, { k: 'gone', id: l.id });
  for (const map of [s.links, s.pending, s.offers]) for (const [k, x] of Object.entries(map)) if (x.page === tab) { delete map[k]; disconnected(+k); chrome.tabs.sendMessage(+k,{ k: 'stop' }).catch(()=>{}); }
}); });
