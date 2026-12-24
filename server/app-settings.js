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

function natalEnabled() {
  return readFlag('natal_enabled', false);
}

function setNatalEnabled(enabled) {
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value) VALUES ('natal_enabled', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(enabled ? '1' : '0');
  return natalEnabled();
}

function publicFlags() {
  return { santaEnabled: santaEnabled(), natalEnabled: natalEnabled() };
}

module.exports = {
  santaEnabled,
  setSantaEnabled,
  natalEnabled,
  setNatalEnabled,
  publicFlags,
};
