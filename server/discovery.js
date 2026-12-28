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
  if (!url || list.some(x => x.url === url)) return;
  // data-video-url must point to an ordinary browser-playable media file.
  const file = /\.(mp4|webm|ogv|mov|m4v|m3u8|mp3|m4a|ogg|oga|opus|flac|wav)$/i.test(new URL(url).pathname);
  if (!rawEmbed && !file) return;
  const label = (element.getAttribute('data-label') || element.getAttribute('aria-label') ||
    element.getAttribute('data-server') || element.getAttribute('data-samecast-server') || '').trim().slice(0, 50);
  list.push({ url, kind: file ? 'file' : 'embed', label: label || 'Server ' + (list.length + 1) });
}
