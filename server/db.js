const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const Database = require('better-sqlite3');
const {
  DATA_DIR,
  DB_PATH,
  BACKUP_DIR,
  JWT_SECRET_PATH,
  UPLOADS_DIR,
  IMAGES_DIR,
  AUDIO_DIR,
  AVATARS_DIR,
  STICKERS_DIR,
  VIDEOS_DIR,
  FILES_DIR,
  GALLERY_DIR,
  VIZ_UNIC_DIR,
  persistenceStatus,
} = require('./paths');
const { nowIso } = require('./time');

let db = null;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function ensureFolders() {
  [
    DATA_DIR,
    BACKUP_DIR,
    UPLOADS_DIR,
    IMAGES_DIR,
    AUDIO_DIR,
    AVATARS_DIR,
    STICKERS_DIR,
    VIDEOS_DIR,
    FILES_DIR,
    GALLERY_DIR,
    VIZ_UNIC_DIR,
  ].forEach(ensureDir);
}

function getJwtSecret() {
  ensureFolders();
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) {
    return process.env.JWT_SECRET.trim();
  }
  if (fs.existsSync(JWT_SECRET_PATH)) {
    const existing = fs.readFileSync(JWT_SECRET_PATH, 'utf8').trim();
    if (existing) return existing;
  }
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(JWT_SECRET_PATH, secret, { mode: 0o600 });
  return secret;
}

function applySchema(database) {
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');

  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      avatar_path TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      online INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT,
      blocked INTEGER NOT NULL DEFAULT 0,
      lock_hash TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      key_ok INTEGER NOT NULL DEFAULT 0,
      lock_ok INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS chats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT,
      owner_id INTEGER,
      direct_key TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_members (
      chat_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      muted_until TEXT,
      last_read_at TEXT,
      PRIMARY KEY (chat_id, user_id),
      FOREIGN KEY (chat_id) REFERENCES chats(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      content TEXT,
      attachment_path TEXT,
      duration_ms INTEGER,
      reply_to_id INTEGER,
      forwarded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      deleted_for_all INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (chat_id) REFERENCES chats(id),
      FOREIGN KEY (sender_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS message_receipts (
      message_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      delivered_at TEXT,
      seen_at TEXT,
      PRIMARY KEY (message_id, user_id),
      FOREIGN KEY (message_id) REFERENCES messages(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS message_hidden (
      message_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      hidden_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id),
      FOREIGN KEY (message_id) REFERENCES messages(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS deleted_messages_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER,
      chat_id INTEGER,
      original_sender_id INTEGER NOT NULL,
      original_type TEXT NOT NULL,
      original_content TEXT,
      attachment_path TEXT,
      deleted_by INTEGER NOT NULL,
      deleted_for_all INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS single_view_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      recipient_id INTEGER,
      stored_name TEXT NOT NULL,
      original_name TEXT,
      mime_type TEXT,
      size_bytes INTEGER,
      seen_by TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (message_id) REFERENCES messages(id)
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id INTEGER PRIMARY KEY,
      notify_sound INTEGER NOT NULL DEFAULT 1,
      desktop_notifications INTEGER NOT NULL DEFAULT 1,
      theme TEXT NOT NULL DEFAULT 'dark',
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chat_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_receipts_message ON message_receipts(message_id);
    CREATE INDEX IF NOT EXISTS idx_members_user ON chat_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_deleted_log_time ON deleted_messages_log(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_single_view_message ON single_view_media(message_id);

    CREATE TABLE IF NOT EXISTS stickers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      UNIQUE(user_id, kind, ref),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  const userCols = database.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('blocked')) {
    database.exec('ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0');
  }
  if (!userCols.includes('lock_hash')) {
    database.exec('ALTER TABLE users ADD COLUMN lock_hash TEXT');
  }
  const sessionCols = database.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  if (!sessionCols.includes('key_ok')) {
    database.exec('ALTER TABLE sessions ADD COLUMN key_ok INTEGER NOT NULL DEFAULT 0');
  }
  if (!sessionCols.includes('lock_ok')) {
    database.exec('ALTER TABLE sessions ADD COLUMN lock_ok INTEGER NOT NULL DEFAULT 0');
  }
  const chatCols = database.prepare('PRAGMA table_info(chats)').all().map((c) => c.name);
  if (!chatCols.includes('direct_key')) {
    database.exec('ALTER TABLE chats ADD COLUMN direct_key TEXT');
    database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_direct_key ON chats(direct_key)');
  }
  const msgCols = database.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  if (!msgCols.includes('duration_ms')) {
    database.exec('ALTER TABLE messages ADD COLUMN duration_ms INTEGER');
  }
  if (!msgCols.includes('reply_to_id')) {
    database.exec('ALTER TABLE messages ADD COLUMN reply_to_id INTEGER');
  }
  if (!msgCols.includes('forwarded')) {
    database.exec('ALTER TABLE messages ADD COLUMN forwarded INTEGER NOT NULL DEFAULT 0');
  }
  if (!msgCols.includes('edited_at')) {
    database.exec('ALTER TABLE messages ADD COLUMN edited_at TEXT');
  }
  if (!msgCols.includes('expires_at')) {
    database.exec('ALTER TABLE messages ADD COLUMN expires_at TEXT');
  }
  if (!msgCols.includes('link_preview')) {
    database.exec('ALTER TABLE messages ADD COLUMN link_preview TEXT');
  }
  if (!sessionCols.includes('user_agent')) {
    database.exec('ALTER TABLE sessions ADD COLUMN user_agent TEXT');
  }
  if (!sessionCols.includes('label')) {
    database.exec('ALTER TABLE sessions ADD COLUMN label TEXT');
  }
  if (!sessionCols.includes('last_seen_at')) {
    database.exec('ALTER TABLE sessions ADD COLUMN last_seen_at TEXT');
  }
  if (!chatCols.includes('disappear_seconds')) {
    database.exec('ALTER TABLE chats ADD COLUMN disappear_seconds INTEGER NOT NULL DEFAULT 0');
  }
  const memberCols = database.prepare('PRAGMA table_info(chat_members)').all().map((c) => c.name);
  if (!memberCols.includes('wallpaper')) {
    database.exec("ALTER TABLE chat_members ADD COLUMN wallpaper TEXT NOT NULL DEFAULT 'none'");
  }
  const chatColsNow = database.prepare('PRAGMA table_info(chats)').all().map((c) => c.name);
  if (!chatColsNow.includes('pinned_message_id')) {
    database.exec('ALTER TABLE chats ADD COLUMN pinned_message_id INTEGER');
  }
  database.exec(`
    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id),
      FOREIGN KEY (message_id) REFERENCES messages(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_reactions_message ON message_reactions(message_id);
  `);
  database.exec(`
    CREATE TABLE IF NOT EXISTS stickers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      UNIQUE(user_id, kind, ref),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);
  const settingCols = database.prepare('PRAGMA table_info(user_settings)').all().map((c) => c.name);
  if (!settingCols.includes('theme')) {
    database.exec("ALTER TABLE user_settings ADD COLUMN theme TEXT NOT NULL DEFAULT 'dark'");
  }
  if (!settingCols.includes('lock_on_hide')) {
    database.exec('ALTER TABLE user_settings ADD COLUMN lock_on_hide INTEGER NOT NULL DEFAULT 0');
  }
  if (!settingCols.includes('bubble_density')) {
    database.exec("ALTER TABLE user_settings ADD COLUMN bubble_density TEXT NOT NULL DEFAULT 'cozy'");
  }
  const userColsNow = database.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userColsNow.includes('status_text')) {
    database.exec("ALTER TABLE users ADD COLUMN status_text TEXT NOT NULL DEFAULT ''");
  }
  const msgColsNow = database.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  if (!msgColsNow.includes('transcript')) {
    database.exec('ALTER TABLE messages ADD COLUMN transcript TEXT');
  }
  const memberColsNow = database.prepare('PRAGMA table_info(chat_members)').all().map((c) => c.name);
  if (!memberColsNow.includes('archived')) {
    database.exec('ALTER TABLE chat_members ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  }
  if (!memberColsNow.includes('folder')) {
    database.exec("ALTER TABLE chat_members ADD COLUMN folder TEXT NOT NULL DEFAULT ''");
  }
  if (!memberColsNow.includes('chat_theme')) {
    database.exec("ALTER TABLE chat_members ADD COLUMN chat_theme TEXT NOT NULL DEFAULT 'inherit'");
  }
  if (!memberColsNow.includes('pinned')) {
    database.exec('ALTER TABLE chat_members ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
  }
  if (!memberColsNow.includes('marked_unread')) {
    database.exec('ALTER TABLE chat_members ADD COLUMN marked_unread INTEGER NOT NULL DEFAULT 0');
  }
  if (!memberColsNow.includes('locked')) {
    database.exec('ALTER TABLE chat_members ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
  }
  const userColsPrivacy = database.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userColsPrivacy.includes('last_seen_privacy')) {
    database.exec("ALTER TABLE users ADD COLUMN last_seen_privacy TEXT NOT NULL DEFAULT 'everyone'");
  }
  const userColsSeal = database.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userColsSeal.includes('chats_sealed')) {
    database.exec('ALTER TABLE users ADD COLUMN chats_sealed INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColsSeal.includes('chats_sealed_at')) {
    database.exec('ALTER TABLE users ADD COLUMN chats_sealed_at TEXT');
  }
  if (!userColsSeal.includes('restore_requested_at')) {
    database.exec('ALTER TABLE users ADD COLUMN restore_requested_at TEXT');
  }
  if (!userColsSeal.includes('key_failed_at')) {
    database.exec('ALTER TABLE users ADD COLUMN key_failed_at TEXT');
  }
  const memberColsClear = database.prepare('PRAGMA table_info(chat_members)').all().map((c) => c.name);
  if (!memberColsClear.includes('cleared_before_id')) {
    database.exec('ALTER TABLE chat_members ADD COLUMN cleared_before_id INTEGER NOT NULL DEFAULT 0');
  }
  const settingColsPrivacy = database.prepare('PRAGMA table_info(user_settings)').all().map((c) => c.name);
  if (!settingColsPrivacy.includes('receipts_enabled')) {
    database.exec('ALTER TABLE user_settings ADD COLUMN receipts_enabled INTEGER NOT NULL DEFAULT 1');
  }
  const msgColsAlbum = database.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  if (!msgColsAlbum.includes('album_id')) {
    database.exec('ALTER TABLE messages ADD COLUMN album_id TEXT');
  }
  database.exec(`
    CREATE TABLE IF NOT EXISTS user_blocks (
      blocker_id INTEGER NOT NULL,
      blocked_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (blocker_id, blocked_id),
      FOREIGN KEY (blocker_id) REFERENCES users(id),
      FOREIGN KEY (blocked_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS starred_messages (
      user_id INTEGER NOT NULL,
      message_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, message_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (message_id) REFERENCES messages(id)
    );
    CREATE TABLE IF NOT EXISTS wishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL,
      recipient_id INTEGER NOT NULL,
      body TEXT NOT NULL,
      style TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting',
      created_at TEXT NOT NULL,
      opened_at TEXT,
      FOREIGN KEY (sender_id) REFERENCES users(id),
      FOREIGN KEY (recipient_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS letter_sessions (
      user_id INTEGER PRIMARY KEY,
      step TEXT NOT NULL,
      recipient_id INTEGER,
      body TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  database.prepare(
    `INSERT OR IGNORE INTO app_settings (key, value) VALUES ('santa_enabled', '0')`
  ).run();
  database.prepare(
    `INSERT OR IGNORE INTO app_settings (key, value) VALUES ('natal_enabled', '0')`
  ).run();
  database.exec(`
    CREATE TABLE IF NOT EXISTS natal_choices (
      user_id INTEGER PRIMARY KEY,
      choice TEXT NOT NULL,
      chosen_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);
  const userColsGallery = database.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userColsGallery.includes('gallery_authorized')) {
    database.exec('ALTER TABLE users ADD COLUMN gallery_authorized INTEGER NOT NULL DEFAULT 0');
  }
  const galleryPhotoCols = database.prepare('PRAGMA table_info(user_gallery_photos)').all().map((c) => c.name);
  if (galleryPhotoCols.length && !galleryPhotoCols.includes('content_hash')) {
    database.exec("ALTER TABLE user_gallery_photos ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''");
  }
  const letterCols = database.prepare('PRAGMA table_info(letters)').all().map((c) => c.name);
  if (!letterCols.includes('extras')) {
    database.exec('ALTER TABLE letters ADD COLUMN extras TEXT');
  }
  const letterSessionCols = database.prepare('PRAGMA table_info(letter_sessions)').all().map((c) => c.name);
  if (!letterSessionCols.includes('style')) {
    database.exec('ALTER TABLE letter_sessions ADD COLUMN style TEXT');
  }
  database.exec(`
    CREATE TABLE IF NOT EXISTS letter_favorites (
      user_id INTEGER NOT NULL,
      letter_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, letter_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (letter_id) REFERENCES letters(id)
    );
    CREATE TABLE IF NOT EXISTS user_gallery_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      content_hash TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS letter_gallery (
      user_id INTEGER NOT NULL,
      letter_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, letter_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (letter_id) REFERENCES letters(id)
    );
  `);
}

function backfillGalleryHashes(database) {
  const rows = database.prepare("SELECT id, filename FROM user_gallery_photos WHERE content_hash = ''").all();
  const update = database.prepare('UPDATE user_gallery_photos SET content_hash = ? WHERE id = ?');
  rows.forEach((row) => {
    const filePath = require('./media').resolveGalleryFile(row.filename);
    if (!filePath) return;
    const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    update.run(hash, row.id);
  });
}

function seedLetterBot(database) {
  const existing = database.prepare('SELECT id FROM users WHERE username = ?').get('cartas');
  if (!existing) {
    const hash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10);
    const created = nowIso();
    const info = database
      .prepare(
        `INSERT INTO users (username, password_hash, display_name, role, online, created_at, status_text)
         VALUES ('cartas', ?, 'Cartas', 'bot', 0, ?, 'Eu escrevo cartas para quem você escolher.')`
      )
      .run(hash, created);
    database
      .prepare(
        `INSERT INTO user_settings (user_id, notify_sound, desktop_notifications, theme)
         VALUES (?, 0, 0, 'dark')`
      )
      .run(info.lastInsertRowid);
  }
  const source = path.join(__dirname, '..', 'public', 'assets', 'cartas-avatar.png');
  if (fs.existsSync(source)) {
    const bytes = fs.readFileSync(source);
    const stored = `${crypto.createHash('sha256').update(bytes).digest('hex')}.png`;
    const target = path.join(AVATARS_DIR, stored);
    fs.mkdirSync(AVATARS_DIR, { recursive: true });
    fs.writeFileSync(target, bytes);
    database.prepare("UPDATE users SET avatar_path = ? WHERE username = 'cartas'").run(`avatars/${stored}`);
  }
}

function seedAdmin(database) {
  const existing = database.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (existing) return;
  const hash = bcrypt.hashSync('admin', 10);
  const created = nowIso();
  const insert = database.transaction(() => {
    const info = database
      .prepare(
        `INSERT INTO users (username, password_hash, display_name, role, online, created_at)
         VALUES (?, ?, ?, 'admin', 0, ?)`
      )
      .run('admin', hash, 'Administrador', created);
    database
      .prepare(
        `INSERT INTO user_settings (user_id, notify_sound, desktop_notifications, theme)
         VALUES (?, 1, 1, 'dark')`
      )
      .run(info.lastInsertRowid);
  });
  insert();
}

async function openDatabase() {
  ensureFolders();
  const backup = require('./backup');
  backup.recoverDiskSpace();
  backup.restoreLatestBackupIfDatabaseMissing();
  const fresh = !fs.existsSync(DB_PATH);
  db = new Database(DB_PATH);
  if (!fresh) {
    try {
      await backup.runBackup();
      console.log('[backup] cópia feita antes de abrir e atualizar o banco');
    } catch (err) {
      console.error('[backup] não foi possível copiar o banco antes da atualização:', err.message);
    }
  }
  applySchema(db);
  require('./secret-box').migrateStoredSecrets(db);
  backfillGalleryHashes(db);
  seedAdmin(db);
  seedLetterBot(db);
  require('./chat-service').ensureLetterChatsForEveryone();
  db.prepare('UPDATE users SET online = 0').run();
  const status = persistenceStatus();
  if (fresh) {
    console.log('[db] Banco criado em', DB_PATH);
  } else {
    console.log('[db] Banco aberto em', DB_PATH);
  }
  console.log('[db] Pasta persistente:', status.dataDir);
  if (!status.durable) {
    console.error('[db] Este servidor está no Railway sem volume. O próximo deploy apaga usuários, senhas e conversas. Monte um volume no serviço.');
  }
  return db;
}

function getDb() {
  if (!db) throw new Error('Banco ainda não inicializado');
  return db;
}

function closeDatabase() {
  if (!db) return;
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch (err) {
    console.error('[db] checkpoint', err);
  }
  db.close();
  db = null;
}

function reopenDatabase() {
  closeDatabase();
  return openDatabase();
}

function withTransaction(fn) {
  const database = getDb();
  const wrapped = database.transaction(fn);
  return wrapped();
}

module.exports = {
  ensureFolders,
  getJwtSecret,
  openDatabase,
  getDb,
  closeDatabase,
  reopenDatabase,
  withTransaction,
};
