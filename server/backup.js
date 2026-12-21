const fs = require('fs');
const path = require('path');
const { getDb } = require('./db');
const {
  BACKUP_DIR,
  DB_PATH,
  UPLOADS_DIR,
  VIZ_UNIC_DIR,
} = require('./paths');
const { backupStamp } = require('./time');

const MAX_BACKUPS = 144;
const BACKUP_EVERY_MS = 20 * 60 * 1000;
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

function companionDir(dbFile) {
  return dbFile.replace(/\.db$/, '');
}

function copyTree(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(from, to, { recursive: true, force: true });
}

function removeTree(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function pruneBackups() {
  const files = listBackupFiles();
  while (files.length > MAX_BACKUPS) {
    const oldest = files.shift();
    const full = path.join(BACKUP_DIR, oldest.name);
    try {
      fs.unlinkSync(full);
      for (const extra of [`${full}-wal`, `${full}-shm`]) {
        if (fs.existsSync(extra)) fs.unlinkSync(extra);
      }
      removeTree(companionDir(full));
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

function snapshotMedia(destDb) {
  const folder = companionDir(destDb);
  fs.mkdirSync(folder, { recursive: true });
  copyTree(UPLOADS_DIR, path.join(folder, 'uploads'));
  copyTree(VIZ_UNIC_DIR, path.join(folder, 'viz_unic'));
}

function restoreMedia(sourceDb) {
  const folder = companionDir(sourceDb);
  if (!fs.existsSync(folder)) return;
  const uploads = path.join(folder, 'uploads');
  const viz = path.join(folder, 'viz_unic');
  if (fs.existsSync(uploads)) {
    removeTree(UPLOADS_DIR);
    copyTree(uploads, UPLOADS_DIR);
  }
  if (fs.existsSync(viz)) {
    removeTree(VIZ_UNIC_DIR);
    copyTree(viz, VIZ_UNIC_DIR);
  }
}

function sealBackup(dest) {
  const Database = require('better-sqlite3');
  const snap = new Database(dest);
  try {
    snap.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    snap.close();
  }
  for (const extra of [`${dest}-wal`, `${dest}-shm`]) {
    if (fs.existsSync(extra)) fs.unlinkSync(extra);
  }
}

async function runBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const dest = uniqueBackupPath();
  const db = getDb();
  await db.backup(dest);
  sealBackup(dest);
  snapshotMedia(dest);
  pruneBackups();
  return path.basename(dest);
}

function scheduleBackup(reason) {
  chain = chain
    .then(() => runBackup())
    .then((name) => {
      console.log(`[backup] ${reason}: ${name}`);
      return name;
    })
    .catch((err) => {
      console.error('[backup] falhou:', reason, err.message);
    });
  return chain;
}

async function backupBeforeChange(reason) {
  const name = await runBackup();
  console.log(`[backup] antes de ${reason}: ${name}`);
  return name;
}

function resolveBackupFile(name) {
  if (!/^app-\d{8}-\d{6}(?:-\d+)?\.db$/.test(name)) return null;
  const full = path.join(BACKUP_DIR, name);
  if (!full.startsWith(BACKUP_DIR)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}

function restoreLatestBackupIfDatabaseMissing() {
  if (fs.existsSync(DB_PATH)) return null;
  const files = listBackupFiles();
  const latest = files[files.length - 1];
  if (!latest) return null;
  const source = path.join(BACKUP_DIR, latest.name);
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.copyFileSync(source, DB_PATH);
  restoreMedia(source);
  console.log('[backup] banco ausente; restaurado de', latest.name);
  return latest.name;
}

function restoreBackupFile(name) {
  const source = resolveBackupFile(name);
  if (!source) return null;
  fs.copyFileSync(source, DB_PATH);
  for (const extra of [`${DB_PATH}-wal`, `${DB_PATH}-shm`]) {
    if (fs.existsSync(extra)) fs.unlinkSync(extra);
  }
  restoreMedia(source);
  return source;
}

function startPeriodicBackups() {
  const timer = setInterval(() => {
    scheduleBackup('intervalo de 20 minutos');
  }, BACKUP_EVERY_MS);
  return timer;
}

module.exports = {
  scheduleBackup,
  backupBeforeChange,
  listBackupFiles,
  resolveBackupFile,
  runBackup,
  restoreLatestBackupIfDatabaseMissing,
  restoreBackupFile,
  startPeriodicBackups,
  BACKUP_EVERY_MS,
};
