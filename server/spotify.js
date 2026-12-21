const PLAYLIST_ID = '3CxJGoVAVbiGWb3EDyIKHi';
const EMBED_URL = `https://open.spotify.com/embed/playlist/${PLAYLIST_ID}`;
const CACHE_MS = 15 * 60 * 1000;

let cache = { at: 0, tracks: [] };

function collectTracks(node, found) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => collectTracks(item, found));
    return;
  }
  if (typeof node.uri === 'string' && /^spotify:track:[A-Za-z0-9]{22}$/.test(node.uri)) {
    const id = node.uri.slice('spotify:track:'.length);
    if (!found.has(id) && node.isPlayable !== false) {
      const preview = node.audioPreview && typeof node.audioPreview.url === 'string' ? node.audioPreview.url : '';
      found.set(id, {
        id,
        title: String(node.title || 'Faixa'),
        artist: String(node.subtitle || '').replace(/\u00a0/g, ' '),
        url: `https://open.spotify.com/track/${id}`,
        embedUrl: `https://open.spotify.com/embed/track/${id}?utm_source=generator&theme=0`,
        previewUrl: /^https:\/\/p\.scdn\.co\/mp3-preview\/[a-f0-9]+$/.test(preview) ? preview : '',
      });
    }
  }
  Object.values(node).forEach((value) => collectTracks(value, found));
}

async function loadTracks() {
  if (cache.tracks.length && Date.now() - cache.at < CACHE_MS) return cache.tracks;
  const response = await fetch(EMBED_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 LuaApp' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const err = new Error('Não foi possível ler a playlist.');
    err.status = 502;
    throw err;
  }
  const html = await response.text();
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/);
  if (!match) {
    const err = new Error('A playlist não devolveu as músicas.');
    err.status = 502;
    throw err;
  }
  const found = new Map();
  collectTracks(JSON.parse(match[1]), found);
  const tracks = [...found.values()];
  if (!tracks.length) {
    const err = new Error('A playlist está vazia.');
    err.status = 502;
    throw err;
  }
  cache = { at: Date.now(), tracks };
  return tracks;
}

async function randomTrack() {
  const tracks = await loadTracks();
  return tracks[Math.floor(Math.random() * tracks.length)];
}

module.exports = { randomTrack, PLAYLIST_ID };
