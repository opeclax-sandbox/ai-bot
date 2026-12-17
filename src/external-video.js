import { Parser } from 'htmlparser2';

const articleHosts = new Set([
  'cgicg22.com', 'cgicg23.com', '51cge38.com', 'www.chigua.com',
  'tyu35.cc', 'tyu7.cc', 'cg51.com', '51cgm24.com', '51cg1.com',
]);
const catalogHosts = new Set(['hcclip-m4x9.web.zaka.live', 'hcclip-hn2k.web.zaka.live']);
const maxBytes = 2 * 1024 * 1024;

function httpUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function stream(value) {
  const url = httpUrl(value);
  if (!url) return null;
  if (/\.m3u8$/i.test(url.pathname)) return { url: url.href, hls: true };
  if (/\.(mp4|webm|ogv)$/i.test(url.pathname)) return { url: url.href, hls: false };
  return null;
}

async function readSource(url) {
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
  if (!response.ok || !response.body) return null;
  if (Number(response.headers.get('content-length')) > maxBytes) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = '', bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) { await reader.cancel(); return null; }
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } finally { reader.releaseLock(); }
}

// Only fetch specific article and catalog URLs. Media is fetched by the browser.
export async function externalVideos(value) {
  const url = httpUrl(value);
  if (!url) return [];
  const direct = stream(url.href);
  if (direct) return [direct];
  if (url.protocol !== 'https:' || url.port) return [];
  try {
    if (articleHosts.has(url.hostname) && /^\/archives\/\d+\/?$/.test(url.pathname)) {
      const page = await readSource(url.href);
      if (!page) return [];
      const videos = [];
      const parser = new Parser({ onopentag(_name, attrs) {
        if (!attrs['data-config'] || videos.length >= 10) return;
        try {
          const video = stream(JSON.parse(attrs['data-config']).video?.url);
          if (video && !videos.some(item => item.url === video.url)) videos.push(video);
        } catch { /* Ignore unrelated or malformed player configuration. */ }
      } });
      parser.end(page);
      return videos;
    }
    const match = /^#\/xem\/([a-zA-Z0-9_-]+)\/?$/.exec(url.hash);
    if (catalogHosts.has(url.hostname) && url.pathname === '/' && match) {
      const page = await readSource(url.origin + '/data/catalog.json');
      if (!page) return [];
      const data = JSON.parse(page);
      const video = stream(Array.isArray(data.videos) && data.videos.find(item => item?.id === match[1])?.url);
      return video ? [video] : [];
    }
  } catch { /* Keep the source link available if the source cannot be read. */ }
  return [];
}

export function safeExternalUrl(value) {
  return httpUrl(value)?.href ?? null;
}
