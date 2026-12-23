const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function persistentRoot() {
  const candidates = [
    process.env.DATA_DIR,
    process.env.RAILWAY_VOLUME_MOUNT_PATH,
    process.env.PERSIST_DIR,
  ];
  for (const value of candidates) {
    if (value && String(value).trim()) return path.resolve(String(value).trim());
  }
  return null;
}

const VOLUME_ROOT = persistentRoot();
const DATA_DIR = VOLUME_ROOT || path.join(ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'app.db');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const JWT_SECRET_PATH = path.join(DATA_DIR, '.jwt_secret');
const VAPID_PATH = path.join(DATA_DIR, '.vapid.json');
const UPLOADS_DIR = VOLUME_ROOT ? path.join(VOLUME_ROOT, 'uploads') : path.join(ROOT, 'uploads');
const IMAGES_DIR = path.join(UPLOADS_DIR, 'images');
const AUDIO_DIR = path.join(UPLOADS_DIR, 'audio');
const VIDEOS_DIR = path.join(UPLOADS_DIR, 'videos');
const AVATARS_DIR = path.join(UPLOADS_DIR, 'avatars');
const STICKERS_DIR = path.join(UPLOADS_DIR, 'stickers');
const FILES_DIR = path.join(UPLOADS_DIR, 'files');
const GALLERY_DIR = path.join(UPLOADS_DIR, 'gallery');
const VIZ_UNIC_DIR = process.env.VIZ_UNIC_DIR
  ? path.resolve(process.env.VIZ_UNIC_DIR)
  : (VOLUME_ROOT ? path.join(VOLUME_ROOT, 'viz_unic') : path.join(ROOT, 'viz_unic'));
const PUBLIC_DIR = path.join(ROOT, 'public');

function persistenceStatus() {
  const onRailway = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID);
  return {
    dataDir: DATA_DIR,
    volume: Boolean(VOLUME_ROOT),
    onRailway,
    durable: !onRailway || Boolean(VOLUME_ROOT),
  };
}

module.exports = {
  ROOT,
  DATA_DIR,
  DB_PATH,
  BACKUP_DIR,
  JWT_SECRET_PATH,
  VAPID_PATH,
  UPLOADS_DIR,
  IMAGES_DIR,
  AUDIO_DIR,
  VIDEOS_DIR,
  AVATARS_DIR,
  STICKERS_DIR,
  FILES_DIR,
  GALLERY_DIR,
  VIZ_UNIC_DIR,
  PUBLIC_DIR,
  persistenceStatus,
};
