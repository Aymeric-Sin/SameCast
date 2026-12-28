// Connects a video in one tab to Samecast in another. Only pages opened from Samecast, or where you click this extension's button, are touched
const SITES = ['https://samecast.pages.dev', 'http://localhost:8000'];
const inside = new Map();  // video tab: origins of large frames whose video we cannot see yet
const frames = new Map();  // video tab: the frame that holds its main video
const get = async () => ({ links: {}, wants: {}, ...await chrome.storage.session.get(['links', 'wants']) });
let queue = Promise.resolve();
const change = f => queue = queue.then(async () => { const s = await get(); const r = await f(s); await chrome.storage.session.set(s); return r; }).catch(() => {});
const toPage = (tab, m) => chrome.tabs.sendMessage(+tab, m, { frameId: 0 }).catch(() => {});
const domain = host => { const p = host.split('.'), n = p.length > 2 && /^(co|com|net|org|ne|or|ac)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? 3 : 2; return p.slice(-n).join('.'); };
const hostOf = u => { try { return new URL(u).hostname; } catch { return ''; } };
const fromSamecast = s => s.frameId === 0 && SITES.includes(s.origin || new URL(s.url).origin);

async function inject(tab) {
  try { await chrome.scripting.executeScript({ target: { tabId: tab, allFrames: true }, files: ['video.js', 'site.js'] }); return true; } catch { return false; }
}
const linkFor = (s, page, id) => Object.keys(s.links).find(k => s.links[k].page === page && s.links[k].id === id);

chrome.runtime.onMessage.addListener((m, from) => {
  const tab = from.tab?.id; if (tab == null || !m) return;
  if (m.k === 'state') return void relay(tab, from, m.s);
  if (m.k === 'look') return void get().then(async s => {
    const l = s.links[tab]; if (!l) return;
    await inject(tab);
    const list = (Array.isArray(m.frames) ? m.frames : []).filter(o => /^https:\/\/[\w.-]+$/.test(o) && domain(hostOf(o)) !== l.dom), miss = [];
    for (const o of list) if (!await chrome.permissions.contains({ origins: [o + '/*'] })) miss.push(o);
    if (miss.length) { inside.set(tab, miss); toPage(l.page, { k: 'inside', id: l.id, host: hostOf(miss[0]) }); chrome.action.setBadgeText({ tabId: tab, text: '!' }); } else inside.delete(tab);
  });
  if (!fromSamecast(from)) return;
  if (m.k === 'want') change(s => { s.wants[tab] = m.list; for (const [k, l] of Object.entries(s.links)) if (l.page === tab && !m.list.some(w => w.id === l.id)) { delete s.links[k]; chrome.tabs.sendMessage(+k, { k: 'stop' }).catch(() => {}); } });
  else if (m.k === 'do') get().then(s => { const v = linkFor(s, tab, m.id); if (v) chrome.tabs.sendMessage(+v, { k: 'do', m: m.m }, frames.has(+v) ? { frameId: frames.get(+v).id } : {}).catch(() => {}); });
  else if (m.k === 'open' && /^https:\/\//.test(m.url)) change(async s => {
    const old = linkFor(s, tab, m.id);
    if (old) { try { const t = await chrome.tabs.update(+old, { url: m.url, active: true }); chrome.windows.update(t.windowId, { focused: true }); return; } catch { delete s.links[old]; } }
    const w = await chrome.windows.create({ url: m.url, focused: true });
    s.links[w.tabs[0].id] = { page: tab, id: m.id, dom: domain(hostOf(m.url)) };
  });
});

async function relay(tab, from, s) {
  const now = Date.now(), f = frames.get(tab);
  if (f && f.id !== from.frameId && now - f.at < 1500 && s.size < f.size * 1.2) return;
  frames.set(tab, { id: from.frameId, at: now, size: s.size });
  const l = (await get()).links[tab];
  if (!l) return chrome.tabs.sendMessage(tab, { k: 'stop' }).catch(() => {});
  toPage(l.page, { k: 'state', id: l.id, s, url: from.tab.url || '', title: from.tab.title || '' });
}

chrome.action.onClicked.addListener(tab => {
  const host = hostOf(tab.url), dom = domain(host);
  if (!/^https:/.test(tab.url) || SITES.includes(new URL(tab.url).origin)) return;
  // Asked first, since browsers only allow the question right after a click. Without it, only this page can be used, not its frames or the next one
  const asked = chrome.permissions.request({ origins: [`https://*.${dom}/*`, ...(inside.get(tab.id) || []).map(o => o + '/*')] }).catch(() => false);
  change(async s => {
    await asked;
    const free = Object.entries(s.wants).flatMap(([page, list]) => list.map(w => ({ page: +page, ...w }))), same = free.filter(w => domain(w.host) === dom);
    const now = s.links[tab.id], w = now ? { page: now.page, id: now.id } : same.find(w => !linkFor(s, w.page, w.id)) || same[0];
    const flag = (t, tip) => { chrome.action.setBadgeText({ tabId: tab.id, text: t }); chrome.action.setTitle({ tabId: tab.id, title: tip }); };
    if (!w) return flag('?', `Add a ${dom} link on Samecast first, then click here again`);
    s.links[tab.id] = { page: w.page, id: w.id, dom, on: true };
    await chrome.storage.session.set(s);
    const ok = await inject(tab.id); flag(ok ? 'on' : '!', ok ? 'Connected to Samecast' : 'This page could not be connected');
  });
});
chrome.tabs.onUpdated.addListener((tab, x, info) => { if (x.status === 'complete') change(async s => {
  const l = s.links[tab]; if (!l) return;
  if (!info.url || domain(hostOf(info.url)) === l.dom) { const ok = await inject(tab); if (ok) l.on = true; if (ok || !l.on) return; }
  delete s.links[tab]; toPage(l.page, { k: 'gone', id: l.id });  // went to another site
}); });
chrome.tabs.onRemoved.addListener(tab => { frames.delete(tab); inside.delete(tab); change(s => {
  const l = s.links[tab]; delete s.links[tab]; delete s.wants[tab];
  if (l) toPage(l.page, { k: 'gone', id: l.id });
  for (const [k, x] of Object.entries(s.links)) if (x.page === tab) delete s.links[k];
}); });
