// Connects a video in one tab to Samecast in another. Only pages opened from Samecast, or where you click this extension's button, are touched
const SITES = ['https://samecast.pages.dev', 'http://localhost:8000'];
const inside = new Map();  // video tab: origins of large frames whose video we cannot see yet
const frames = new Map();  // video tab: the frame that holds its main video
const get = async () => ({ links: {}, wants: {}, ...await chrome.storage.session.get(['links', 'wants', 'offers', 'recent']) });
let queue = Promise.resolve();
const change = f => queue = queue.then(async () => { const s = await get(); const r = await f(s); await chrome.storage.session.set(s); return r; }).catch(() => {});
const toPage = (tab, m) => chrome.tabs.sendMessage(+tab, m, { frameId: 0 }).catch(() => {});
const domain = host => { const p = host.split('.'), n = p.length > 2 && /^(co|com|net|org|ne|or|ac)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? 3 : 2; return p.slice(-n).join('.'); };
const hostOf = u => { try { return new URL(u).hostname; } catch { return ''; } };
// The tab's own address can hold more, like private codes that Samecast left out. Loading it again would stop the video
const sameVideo = (want, now) => { try { const a = new URL(want), b = new URL(now); return a.hostname === b.hostname && a.pathname.replace(/\/$/, '') === b.pathname.replace(/\/$/, '') && [...a.searchParams].every(([k, v]) => b.searchParams.get(k) === v); } catch { return false; } };
const fromSamecast = s => s.frameId === 0 && SITES.includes(s.origin || new URL(s.url).origin);

async function inject(tab) {
  try { await chrome.scripting.executeScript({ target: { tabId: tab, allFrames: true }, files: ['video.js', 'site.js'] }); return true; } catch { return false; }
}
const linkFor = (s, page, id) => Object.keys(s.links).find(k => s.links[k].page === page && s.links[k].id === id);

chrome.runtime.onMessage.addListener((m, from) => {
  const tab = from.tab?.id; if (tab == null || !m) return;
  if (m.k === 'state') return void relay(tab, from, m.s);
  if (m.k === 'look') return void get().then(async s => {
    const l = s.links[tab], f = frames.get(tab); if (!l || f?.main && Date.now() - f.at < 3000) return;  // its video is already known, other frames do not matter
    await inject(tab);
    const list = (Array.isArray(m.frames) ? m.frames : []).filter(o => /^https:\/\/[\w.-]+$/.test(o) && domain(hostOf(o)) !== l.dom), miss = [];
    for (const o of list) if (!await chrome.permissions.contains({ origins: [o + '/*'] })) miss.push(o);
    const mine = inside.get(tab) || new Map(); inside.set(tab, mine); mine.set(from.frameId, miss);
    if (miss.length) { toPage(l.page, { k: 'inside', id: l.id, host: hostOf(miss[0]) }); flag(tab, '!', 'Click once more to allow the player inside this page'); }
  });
  if (!fromSamecast(from)) return;
  if (m.k === 'want') change(s => { s.wants[tab] = m.list; s.recent = tab; for (const [k, l] of Object.entries(s.links)) if (l.page === tab && !m.list.some(w => w.id === l.id)) { delete s.links[k]; chrome.tabs.sendMessage(+k, { k: 'stop' }).catch(() => {}); } });
  else if (m.k === 'took') change(s => { const o = s.offers?.[m.tab]; if (!o || o.page !== tab) return; delete s.offers[m.tab]; return join(s, m.tab, tab, m.id, o.dom); });
  else if (m.k === 'do') get().then(s => { const v = linkFor(s, tab, m.id); if (v) chrome.tabs.sendMessage(+v, { k: 'do', m: m.m }, frames.has(+v) ? { frameId: frames.get(+v).id } : {}).catch(() => {}); });
  else if (m.k === 'open' && /^https:\/\//.test(m.url)) change(async s => {
    const old = linkFor(s, tab, m.id);
    if (old) { try { const there = sameVideo(m.url, (await chrome.tabs.get(+old)).url), t = await chrome.tabs.update(+old, there ? { active: true } : { url: m.url, active: true }); chrome.windows.update(t.windowId, { focused: true }); return; } catch { delete s.links[old]; } }
    const w = await chrome.windows.create({ url: m.url, focused: true });
    s.links[w.tabs[0].id] = { page: tab, id: m.id, dom: domain(hostOf(m.url)) };
  });
});

async function relay(tab, from, s) {
  const now = Date.now(), f = frames.get(tab);
  if (f && f.id !== from.frameId && now - f.at < 1500 && (s.ad && f.main || s.size < f.size * 1.2)) return;
  if (inside.get(tab)?.size && !s.ad) { inside.delete(tab); flag(tab, 'on', 'Connected to Samecast'); }
  frames.set(tab, { id: from.frameId, at: now, size: s.size, main: !s.ad && (s.live || s.d >= 65) });
  const l = (await get()).links[tab];
  if (!l) return chrome.tabs.sendMessage(tab, { k: 'stop' }).catch(() => {});
  toPage(l.page, { k: 'state', id: l.id, s, url: from.tab.url || '', title: from.tab.title || '' });
}

const usable = tab => /^https:/.test(tab.url || '') && !SITES.includes(new URL(tab.url).origin);
const flag = (tab, text, tip) => { chrome.action.setBadgeText({ tabId: tab, text }).catch(() => {}); chrome.action.setTitle({ tabId: tab, title: tip }).catch(() => {}); };
async function join(s, tab, page, id, dom) {
  s.links[tab] = { page, id, dom, on: true };
  await chrome.storage.session.set(s);
  const ok = await inject(tab);
  flag(tab, ok ? 'on' : '!', ok ? 'Connected to Samecast' : 'This page could not be connected');
  toPage(page, { k: ok ? 'joined' : 'refused', id });
}
const connect = tab => change(async s => {
  const dom = domain(hostOf(tab.url)), now = s.links[tab.id];
  const same = Object.entries(s.wants).flatMap(([page, list]) => list.map(w => ({ page: +page, ...w }))).filter(w => domain(w.host) === dom);
  const w = now ? { page: now.page, id: now.id } : same.find(w => !linkFor(s, w.page, w.id));  // a second page of the same site becomes its own tile
  if (w) return join(s, tab.id, w.page, w.id, dom);
  // Samecast does not have this page yet. Offer it to the tab used last
  const page = s.wants[s.recent] ? s.recent : +Object.keys(s.wants).pop();
  if (!page) return flag(tab.id, '?', 'Open samecast.pages.dev first, then click here again');
  s.offers = { ...s.offers, [tab.id]: { page, dom } };
  await chrome.tabs.sendMessage(page, { k: 'offer', tab: tab.id, url: tab.url, title: tab.title || '' }, { frameId: 0 }).catch(() => { delete s.wants[page]; flag(tab.id, '?', 'Open samecast.pages.dev first, then click here again'); });
});
chrome.action.onClicked.addListener(tab => {
  if (!usable(tab)) return flag(tab.id, '', 'Click this on the page with your video, not here');
  // Asked first, since browsers only allow the question right after a click. Without it, only this page can be used, not its frames or the next one
  const more = [...inside.get(tab.id)?.values() || []].flat().map(o => o + '/*');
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
chrome.tabs.onUpdated.addListener((tab, x, info) => { if (x.status === 'loading') inside.delete(tab); if (x.status === 'complete') change(async s => {
  const l = s.links[tab]; if (!l) return;
  if (!info.url || domain(hostOf(info.url)) === l.dom) { const ok = await inject(tab); if (ok) l.on = true; if (ok || !l.on) return; }
  delete s.links[tab]; toPage(l.page, { k: 'gone', id: l.id });  // went to another site
}); });
chrome.tabs.onRemoved.addListener(tab => { frames.delete(tab); inside.delete(tab); change(s => {
  const l = s.links[tab]; delete s.links[tab]; delete s.wants[tab];
  if (l) toPage(l.page, { k: 'gone', id: l.id });
  for (const [k, x] of Object.entries(s.links)) if (x.page === tab) delete s.links[k];
}); });
