const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const { openDatabase, getJwtSecret, ensureFolders } = require('./db');
const { parseCookies, loadUserFromToken, readToken } = require('./auth');
const { blockCrossSiteWrites, securityHeaders } = require('./security');
const { PUBLIC_DIR } = require('./paths');
const { attachSockets, broadcastMessage, enrichLinkPreview, purgeAndBroadcastExpired } = require('./sockets');
const { backupBeforeChange, startPeriodicBackups, runBackup } = require('./backup');
const { closeDatabase } = require('./db');
const authRoutes = require('./routes/auth.routes');
const chatRoutes = require('./routes/chats.routes');
const messageRoutes = require('./routes/messages.routes');
const uploadRoutes = require('./routes/uploads.routes');
const adminRoutes = require('./routes/admin.routes');
const stickerRoutes = require('./routes/stickers.routes');
const spotifyRoutes = require('./routes/spotify.routes');
const keepsRoutes = require('./routes/keeps.routes');
const galleryRoutes = require('./routes/gallery.routes');
const natalRoutes = require('./routes/natal.routes');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: false },
});

app.set('io', io);
app.set('broadcastMessage', (message) => {
  broadcastMessage(io, message);
  void enrichLinkPreview(io, message);
});
app.set('purgeExpired', () => purgeAndBroadcastExpired(io));
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(securityHeaders);
app.use(parseCookies);
app.use(blockCrossSiteWrites);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

const SKIP_BACKUP = new Set([
  '/api/auth/login',
  '/api/auth/key',
  '/api/auth/unlock',
  '/api/auth/logout',
  '/api/auth/relock',
]);

app.use(async (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/admin/api/')) return next();
  if (SKIP_BACKUP.has(req.path) || req.path.endsWith('/read')) return next();
  try {
    await backupBeforeChange(`${req.method} ${req.path}`);
    next();
  } catch (err) {
    console.error('[backup] alteração bloqueada', err);
    try {
      require('./backup').recoverDiskSpace();
      await backupBeforeChange(`${req.method} ${req.path}`);
      next();
    } catch (retryErr) {
      console.error('[backup] alteração bloqueada de novo', retryErr);
      res.status(500).json({ error: 'Não foi possível guardar o backup antes da alteração.' });
    }
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/stickers', stickerRoutes);
app.use('/api/spotify', spotifyRoutes);
app.use('/api', keepsRoutes);
app.use('/api', galleryRoutes);
app.use('/api/natal', natalRoutes);
app.use('/api', uploadRoutes);
app.use('/admin/api', adminRoutes);

app.get('/manifest.webmanifest', (_req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json');
  res.sendFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'));
});

app.get('/sw.js', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(PUBLIC_DIR, 'sw.js'));
});

app.use(express.static(PUBLIC_DIR, {
  index: false,
  dotfiles: 'deny',
  setHeaders(res, filePath) {
    if (/\.(?:js|css|html)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store');
    }
  },
}));

function pageUser(req) {
  return loadUserFromToken(readToken(req));
}

app.get(['/', '/registrar'], (req, res) => {
  const loaded = pageUser(req);
  const switching = req.query.trocar === '1';
  if (loaded && !switching) {
    return res.redirect(loaded.user.role === 'admin' ? '/admin' : '/app');
  }
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/app', (req, res) => {
  const loaded = pageUser(req);
  if (!loaded) return res.redirect('/');
  if (loaded.user.role === 'admin') return res.redirect('/admin');
  res.sendFile(path.join(PUBLIC_DIR, 'app.html'));
});

app.get('/admin', (req, res) => {
  const loaded = pageUser(req);
  if (!loaded) return res.redirect('/');
  if (loaded.user.role !== 'admin') return res.redirect('/app');
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

app.use((req, res) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/admin/api/')) {
    return res.status(404).json({ error: 'Rota não encontrada.' });
  }
  res.redirect('/');
});

app.use((err, req, res, _next) => {
  console.error('[http]', err);
  if (res.headersSent) return;
  if (req.path.startsWith('/api/') || req.path.startsWith('/admin/api/')) {
    return res.status(500).json({ error: 'Erro interno.' });
  }
  res.status(500).send('Erro interno.');
});

process.on('uncaughtException', (err) => {
  console.error('[uncaught]', err);
});
process.on('unhandledRejection', (err) => {
  console.error('[unhandled]', err);
});

const PORT = Number(process.env.PORT) || 3000;

async function start() {
  ensureFolders();
  await openDatabase();
  getJwtSecret();
  require('./push').loadVapid();
  attachSockets(io);
  startPeriodicBackups();
  setInterval(() => purgeAndBroadcastExpired(io), 30 * 1000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Lua mensagens em http://localhost:${PORT}`);
  });
}

async function shutdown(signal) {
  console.log(`[db] ${signal}: guardando backup antes de encerrar`);
  try {
    await runBackup();
  } catch (err) {
    console.error('[backup] falhou no encerramento', err.message);
  }
  closeDatabase();
  process.exit(0);
}

process.on('SIGTERM', () => { shutdown('SIGTERM'); });
process.on('SIGINT', () => { shutdown('SIGINT'); });

if (require.main === module) {
  start().catch((err) => {
    console.error('[db] falha ao iniciar', err);
    process.exit(1);
  });
}

module.exports = { app, server, start };
