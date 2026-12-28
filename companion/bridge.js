// Runs on Samecast itself. Passes messages between the page and the extension
if (!globalThis.samecastBridge) {
globalThis.samecastBridge = true;
const say = m => { try { return chrome.runtime.sendMessage(m).catch(() => {}); } catch {} };
const ready = () => window.postMessage({ mvSite: { k: 'ready' } }, location.origin);
addEventListener('message', e => {
  const m = e.source === window && e.origin === location.origin && e.data && e.data.mvLink;
  if (!m || typeof m !== 'object') return;
  if (m.k === 'hi') ready();
  else if (m.k === 'want' && Array.isArray(m.list)) say({ k: 'want', list: m.list.slice(0, 16).map(x => ({ id: String(x.id).slice(0, 40), host: String(x.host).slice(0, 100), url: String(x.url || '').slice(0, 2000) })) });
  else if (m.k === 'open') say({ k: 'open', id: String(m.id).slice(0, 40), url: String(m.url).slice(0, 2000) });
  else if (m.k === 'took' && Number.isInteger(m.tab)) say({ k: 'took', tab: m.tab, id: String(m.id).slice(0, 40) });
  else if (m.k === 'discard' && Number.isInteger(m.tab)) say({ k: 'discard', tab: m.tab });
  else if (m.k === 'do' && m.m) say({ k: 'do', id: String(m.id).slice(0, 40), m: { k: String(m.m.k), x: m.m.x } });
});
chrome.runtime.onMessage.addListener(m => { window.postMessage({ mvSite: m }, location.origin); });
ready();
}
