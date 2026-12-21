const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'app.db');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const JWT_SECRET_PATH = path.join(DATA_DIR, '.jwt_secret');
const VAPID_PATH = path.join(DATA_DIR, '.vapid.json');
const UPLOADS_DIR = path.join(ROOT, 'uploads');
const IMAGES_DIR = path.join(UPLOADS_DIR, 'images');
const AUDIO_DIR = path.join(UPLOADS_DIR, 'audio');
const AVATARS_DIR = path.join(UPLOADS_DIR, 'avatars');
const VIZ_UNIC_DIR = process.env.VIZ_UNIC_DIR
  ? path.resolve(process.env.VIZ_UNIC_DIR)
  : path.join(ROOT, 'viz_unic');
const PUBLIC_DIR = path.join(ROOT, 'public');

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
  AVATARS_DIR,
  VIZ_UNIC_DIR,
  PUBLIC_DIR,
};
