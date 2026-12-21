const fs = require('fs');
const path = require('path');
const { getDb } = require('./db');
const { BACKUP_DIR } = require('./paths');
const { backupStamp } = require('./time');

const MAX_BACKUPS = 20;
let chain = Promise.resolve();

function listBackupFiles() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((name) => /^app-\d{8}-\d{6}(?:-\d+)?\.db$/.test(name))
    .map((name) => {
      const full = path.join(BACKUP_DIR, name);
      const stat = fs.statSync(full);
      return { name, size: stat.size, mtime: stat.mtime.toISOString() };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function pruneBackups() {
  const files = listBackupFiles();
  while (files.length > MAX_BACKUPS) {
    const oldest = files.shift();
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, oldest.name));
    } catch (err) {
      console.error('[backup] falha ao remover', oldest.name, err.message);
    }
  }
}

function uniqueBackupPath() {
  const stamp = backupStamp();
  let candidate = path.join(BACKUP_DIR, `app-${stamp}.db`);
  let n = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(BACKUP_DIR, `app-${stamp}-${n}.db`);
    n += 1;
  }
  return candidate;
}

async function runBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const dest = uniqueBackupPath();
  const db = getDb();
  await db.backup(dest);
  pruneBackups();
  return path.basename(dest);
}

function scheduleBackup(reason) {
  chain = chain
    .then(() => runBackup())
    .then((name) => {
      console.log(`[backup] ${reason}: ${name}`);
    })
    .catch((err) => {
      console.error('[backup] falhou:', reason, err.message);
    });
  return chain;
}

function resolveBackupFile(name) {
  if (!/^app-\d{8}-\d{6}(?:-\d+)?\.db$/.test(name)) return null;
  const full = path.join(BACKUP_DIR, name);
  if (!full.startsWith(BACKUP_DIR)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}

module.exports = {
  scheduleBackup,
  listBackupFiles,
  resolveBackupFile,
  runBackup,
};
