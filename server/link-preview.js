const https = require('https');
const http = require('http');
const { URL } = require('url');

const cache = new Map();
const CACHE_MS = 30 * 60 * 1000;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

function extractFirstUrl(text) {
  const match = String(text || '').match(URL_RE);
  if (!match) return null;
  try {
    const url = new URL(match[0].replace(/[.,;:!?)]+$/, ''));
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function fetchText(url, limit = 180000) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LuaPreview/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      timeout: 4500,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        fetchText(next, limit).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`preview ${res.statusCode}`));
        return;
      }
      const type = String(res.headers['content-type'] || '');
      if (!type.includes('text/html') && !type.includes('application/xhtml')) {
        res.resume();
        reject(new Error('not html'));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size <= limit) chunks.push(chunk);
        if (size > limit) res.destroy();
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.on('error', reject);
  });
}

function meta(html, property) {
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${property}["']`, 'i'),
    new RegExp(`<meta[^>]+name=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${property}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return decode(match[1]);
  }
  return '';
}

function decode(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function titleTag(html) {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match ? decode(match[1]) : '';
}

async function buildPreview(text) {
  const url = extractFirstUrl(text);
  if (!url) return null;
  const cached = cache.get(url);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  try {
    const html = await fetchText(url);
    const title = meta(html, 'og:title') || meta(html, 'twitter:title') || titleTag(html) || new URL(url).hostname;
    const description = meta(html, 'og:description') || meta(html, 'description') || meta(html, 'twitter:description');
    let image = meta(html, 'og:image') || meta(html, 'twitter:image');
    if (image) {
      try {
        image = new URL(image, url).toString();
      } catch {
        image = '';
      }
    }
    const site = meta(html, 'og:site_name') || new URL(url).hostname.replace(/^www\./, '');
    const value = {
      url,
      title: title.slice(0, 120),
      description: description.slice(0, 180),
      image: image || null,
      site: site.slice(0, 80),
    };
    cache.set(url, { at: Date.now(), value });
    return value;
  } catch {
    const fallback = {
      url,
      title: new URL(url).hostname.replace(/^www\./, ''),
      description: '',
      image: null,
      site: new URL(url).hostname.replace(/^www\./, ''),
    };
    cache.set(url, { at: Date.now(), value: fallback });
    return fallback;
  }
}

module.exports = { extractFirstUrl, buildPreview };
