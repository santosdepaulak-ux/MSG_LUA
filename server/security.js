const buckets = new Map();

function clientIp(req) {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function rateLimit({ windowMs, max, prefix }) {
  return function rateLimitMiddleware(req, res, next) {
    const key = `${prefix}:${clientIp(req)}`;
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    if (entry.count >= max) {
      return res.status(429).json({ error: 'Muitas tentativas. Aguarde um minuto e tente de novo.' });
    }
    res.on('finish', () => {
      if (res.statusCode === 401 || res.statusCode === 400 || res.statusCode === 409) {
        entry.count += 1;
      }
    });
    next();
  };
}

function blockCrossSiteWrites(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const site = req.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return res.status(403).json({ error: 'Requisição bloqueada.' });
  }
  next();
}

function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws: wss:",
      "worker-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
  next();
}

function safeStoredName(name) {
  return typeof name === 'string' && /^[a-f0-9]{32,64}\.(jpg|png|webp|gif|webm|mp4|ogg|bin|pdf|txt|csv|zip|doc|docx|xls|xlsx|odt)$/.test(name);
}

module.exports = {
  rateLimit,
  blockCrossSiteWrites,
  securityHeaders,
  safeStoredName,
};
