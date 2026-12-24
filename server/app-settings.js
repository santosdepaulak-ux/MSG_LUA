const { getDb } = require('./db');

function readFlag(key, fallback) {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  if (!row) return fallback;
  return row.value === '1';
}

function santaEnabled() {
  return readFlag('santa_enabled', false);
}

function setSantaEnabled(enabled) {
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value) VALUES ('santa_enabled', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(enabled ? '1' : '0');
  return santaEnabled();
}

function publicFlags() {
  return { santaEnabled: santaEnabled() };
}

module.exports = {
  santaEnabled,
  setSantaEnabled,
  publicFlags,
};
