// Public, publisher-declared alternative sources. Do not execute page scripts,
// follow player API calls, or infer alternative servers from unrelated iframes.
export const SOURCE_LIMIT = 6;
export const SELECTORS = [
  '[data-server][data-embed-url]', '[data-server][data-video-url]',
  '[data-samecast-server][data-embed-url]', '[data-samecast-server][data-video-url]',
  '.server-list [data-embed-url]', '.server-list [data-video-url]',
  '#servers [data-embed-url]', '#servers [data-video-url]'
];
export function collectServer(list, element, resolve) {
  if (list.length >= SOURCE_LIMIT) return;
  if (element.getAttribute('disabled') !== null || element.getAttribute('aria-disabled') === 'true') return;
  const rawEmbed = element.getAttribute('data-embed-url');
  const raw = rawEmbed || element.getAttribute('data-video-url');
  if (!raw) return;
  const url = resolve(raw);
  if (!url || !mediaAddress(url) || list.some(x => x.url === url)) return;
  // data-video-url must point to an ordinary browser-playable media file.
  const file = /\.(mp4|webm|ogv|mov|m4v|m3u8|mp3|m4a|ogg|oga|opus|flac|wav)$/i.test(new URL(url).pathname);
  if (!rawEmbed && !file) return;
  const label = (element.getAttribute('data-label') || element.getAttribute('aria-label') ||
    element.getAttribute('data-server') || element.getAttribute('data-samecast-server') || '').trim().slice(0, 50);
  list.push({ url, kind: file ? 'file' : 'embed', label: label || 'Server ' + (list.length + 1) });
}

// Filter candidate addresses, not the publisher's page or its network requests.
// In particular, a profile image, chat iframe, ad or analytics endpoint is
// never a video server. This is intentionally conservative.
const NON_VIDEO = /(^|[./_-])(ads?|adbox|advert[a-z]*|analytics|tracking|pixel|banner|sponsor[a-z]*|avatars?|profile|account|login|signup|comments?|chat|widget|captcha|recaptcha|thumbnail[s]?|poster|logo)(?=$|[./_-])/i;
const AD_HOST = /doubleclick|googlesyndication|googletagmanager|adservice|adnxs|adform|taboola|outbrain|amazon-adsystem|criteo/i;
const ASSET = /\.(png|jpe?g|webp|gif|svg|ico|avif|css|m?js|json|woff2?|ttf|pdf)$/i;
const MEDIA = /\.(mp4|webm|ogv|mov|m4v|mkv|m3u8|mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;
export function mediaAddress(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      !AD_HOST.test(u.hostname) && !NON_VIDEO.test(u.hostname + u.pathname) && !ASSET.test(u.pathname);
  } catch { return false; }
}
export const mediaFile = raw => { try { return mediaAddress(raw) && MEDIA.test(new URL(raw).pathname); } catch { return false; } };
export function playerAddress(raw) {
  if (!mediaAddress(raw)) return false;
  const u = new URL(raw);
  // Known providers can legitimately publish watch-page links, which the
  // frontend already knows how to convert using their official player APIs.
  if (/^(www\.|m\.|player\.|clips\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com|twitch\.tv|kick\.com|vimeo\.com|dailymotion\.com|dai\.ly|bilibili\.com)$/i.test(u.hostname)) return true;
  return /(^|[./_-])(embed|emb|player|video)(?=$|[./_-])/i.test(u.hostname + u.pathname);
}
// Only an actual VideoObject/AudioObject may publish media fields. Generic
// JSON-LD records can contain avatars, organizations, articles and widgets.
export function structuredMedia(text, resolve) {
  let root;
  try { root = JSON.parse(text); } catch { return []; }
  const found = [], stack = [root]; let count = 0;
  while (stack.length && count++ < 1500 && found.length < 16) {
    const x = stack.pop();
    if (!x || typeof x !== 'object') continue;
    if (Array.isArray(x)) { stack.push(...x.slice(0, 100)); continue; }
    const types = Array.isArray(x['@type']) ? x['@type'] : [x['@type']];
    if (types.some(t => typeof t === 'string' && /^(?:https?:\/\/schema\.org\/)?(?:VideoObject|AudioObject)$/.test(t))) {
      for (const [key, kind] of [['contentUrl', 'file'], ['embedUrl', 'embed']]) {
        const url = typeof x[key] === 'string' ? resolve(x[key]) : null;
        if (!url || !mediaAddress(url)) continue;
        if (kind === 'file' && !mediaFile(url)) continue;
        if (kind === 'embed' && !playerAddress(url)) continue;
        if (!found.some(v => v.url === url)) found.push({ url, kind });
      }
    }
    for (const value of Object.values(x).slice(0, 150)) if (value && typeof value === 'object') stack.push(value);
  }
  return found;
}
