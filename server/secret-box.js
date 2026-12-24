const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./paths');

const PREFIX = 'enc:v1:';
const KEY_PATH = path.join(DATA_DIR, '.message_key');

let cachedKey = null;

function messageKey() {
  if (cachedKey) return cachedKey;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(KEY_PATH)) {
    const existing = fs.readFileSync(KEY_PATH);
    if (existing.length === 32) {
      cachedKey = existing;
      return cachedKey;
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_PATH, key, { mode: 0o600 });
  cachedKey = key;
  return cachedKey;
}

function seal(value) {
  if (value == null || value === '') return value;
  const text = String(value);
  if (text.startsWith(PREFIX)) return text;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', messageKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function reveal(value) {
  if (value == null || value === '') return value;
  const text = String(value);
  if (!text.startsWith(PREFIX)) return text;
  try {
    const raw = Buffer.from(text.slice(PREFIX.length), 'base64');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', messageKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch (err) {
    console.error('[crypto] não foi possível abrir o conteúdo', err.message);
    return '';
  }
}

function openMessage(row) {
  if (!row) return row;
  return {
    ...row,
    content: reveal(row.content),
    transcript: row.transcript == null ? row.transcript : reveal(row.transcript),
    link_preview: row.link_preview == null ? row.link_preview : reveal(row.link_preview),
  };
}

function migrateStoredSecrets(database) {
  const messages = database.prepare('SELECT id, content, transcript, link_preview FROM messages').all();
  const updateMessage = database.prepare(
    'UPDATE messages SET content = ?, transcript = ?, link_preview = ? WHERE id = ?'
  );
  const deleted = database.prepare('SELECT id, original_content FROM deleted_messages_log').all();
  const updateDeleted = database.prepare('UPDATE deleted_messages_log SET original_content = ? WHERE id = ?');
  const run = database.transaction(() => {
    messages.forEach((row) => {
      const content = seal(row.content);
      const transcript = row.transcript == null ? null : seal(row.transcript);
      const preview = row.link_preview == null ? null : seal(row.link_preview);
      if (content !== row.content || transcript !== row.transcript || preview !== row.link_preview) {
        updateMessage.run(content, transcript, preview, row.id);
      }
    });
    deleted.forEach((row) => {
      const content = seal(row.original_content);
      if (content !== row.original_content) updateDeleted.run(content, row.id);
    });
  });
  run();
}

module.exports = {
  seal,
  reveal,
  openMessage,
  migrateStoredSecrets,
};
