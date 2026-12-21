const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const { openDatabase, getJwtSecret, ensureFolders } = require('./db');
const { parseCookies, loadUserFromToken, readToken } = require('./auth');
const { blockCrossSiteWrites, securityHeaders } = require('./security');
const { PUBLIC_DIR } = require('./paths');
const { attachSockets, broadcastMessage } = require('./sockets');
const authRoutes = require('./routes/auth.routes');
const chatRoutes = require('./routes/chats.routes');
const messageRoutes = require('./routes/messages.routes');
const uploadRoutes = require('./routes/uploads.routes');
const adminRoutes = require('./routes/admin.routes');

ensureFolders();
openDatabase();
getJwtSecret();
require('./push').loadVapid();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: false },
});

app.set('io', io);
app.set('broadcastMessage', (message) => broadcastMessage(io, message));
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(securityHeaders);
app.use(parseCookies);
app.use(blockCrossSiteWrites);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

app.use('/api/auth', authRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/messages', messageRoutes);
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

app.use(express.static(PUBLIC_DIR, { index: false, dotfiles: 'deny' }));

function pageUser(req) {
  return loadUserFromToken(readToken(req));
}

app.get(['/', '/registrar'], (req, res) => {
  const loaded = pageUser(req);
  if (loaded) {
    return res.redirect(loaded.user.role === 'admin' ? '/admin' : '/app');
  }
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

function relockSession(loaded) {
  if (!loaded) return;
  require('./db').getDb()
    .prepare('UPDATE sessions SET key_ok = 0, lock_ok = 0 WHERE token = ?')
    .run(loaded.token);
}

app.get('/app', (req, res) => {
  const loaded = pageUser(req);
  if (!loaded) return res.redirect('/');
  if (loaded.user.role === 'admin') return res.redirect('/admin');
  relockSession(loaded);
  res.sendFile(path.join(PUBLIC_DIR, 'app.html'));
});

app.get('/admin', (req, res) => {
  const loaded = pageUser(req);
  if (!loaded) return res.redirect('/');
  if (loaded.user.role !== 'admin') return res.redirect('/app');
  relockSession(loaded);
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

attachSockets(io);

process.on('uncaughtException', (err) => {
  console.error('[uncaught]', err);
});
process.on('unhandledRejection', (err) => {
  console.error('[unhandled]', err);
});

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Lua mensagens em http://localhost:${PORT}`);
});

module.exports = { app, server };
