const fs = require('fs');
const webpush = require('web-push');
const { getDb } = require('./db');
const { VAPID_PATH } = require('./paths');
const { nowIso } = require('./time');
const chatService = require('./chat-service');
const { coverNotification } = require('./notify-cover');

let publicKey = null;

function loadVapid() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    publicKey = process.env.VAPID_PUBLIC_KEY;
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || 'mailto:lua@example.com',
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY
    );
    return;
  }
  let keys;
  if (fs.existsSync(VAPID_PATH)) {
    keys = JSON.parse(fs.readFileSync(VAPID_PATH, 'utf8'));
  } else {
    keys = webpush.generateVAPIDKeys();
    fs.writeFileSync(VAPID_PATH, JSON.stringify(keys), { mode: 0o600 });
  }
  publicKey = keys.publicKey;
  webpush.setVapidDetails('mailto:lua@example.com', keys.publicKey, keys.privateKey);
}

function getPublicKey() {
  if (!publicKey) loadVapid();
  return publicKey;
}

function saveSubscription(userId, subscription) {
  const endpoint = String(subscription && subscription.endpoint || '');
  const p256dh = subscription && subscription.keys && subscription.keys.p256dh;
  const auth = subscription && subscription.keys && subscription.keys.auth;
  if (!endpoint.startsWith('https://') || !p256dh || !auth) {
    const err = new Error('Inscrição de notificação inválida.');
    err.status = 400;
    throw err;
  }
  getDb()
    .prepare(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`
    )
    .run(userId, endpoint, p256dh, auth, nowIso());
}

function removeSubscription(userId, endpoint) {
  getDb().prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, endpoint);
}

async function notifyOfflineMembers(message) {
  loadVapid();
  const members = chatService.memberIds(message.chat_id);
  const db = getDb();
  for (const memberId of members) {
    if (memberId === message.sender_id) continue;
    if (chatService.isMuted(message.chat_id, memberId)) continue;
    const settings = db.prepare('SELECT desktop_notifications FROM user_settings WHERE user_id = ?').get(memberId);
    if (settings && !settings.desktop_notifications) continue;
    const rows = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(memberId);
    const cover = coverNotification();
    const payload = JSON.stringify({
      title: cover.title,
      body: cover.body,
      chatId: message.chat_id,
    });
    for (const row of rows) {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload
        );
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
        } else {
          console.error('[push]', err.statusCode || err.message);
        }
      }
    }
  }
}

async function notifyAdmins({ title, body, url }) {
  loadVapid();
  const db = getDb();
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
  const payload = JSON.stringify({
    title: title || 'Lua',
    body: body || '',
    url: url || '/admin',
    adminAlert: true,
  });
  let sent = 0;
  for (const admin of admins) {
    const rows = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(admin.id);
    for (const row of rows) {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload
        );
        sent += 1;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
        } else {
          console.error('[push] admin', err.statusCode || err.message);
        }
      }
    }
  }
  return sent;
}

module.exports = { loadVapid, getPublicKey, saveSubscription, removeSubscription, notifyOfflineMembers, notifyAdmins };
