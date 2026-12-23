const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { IMAGES_DIR, AUDIO_DIR, VIDEOS_DIR, AVATARS_DIR, STICKERS_DIR, FILES_DIR, GALLERY_DIR, VIZ_UNIC_DIR } = require('./paths');
const { safeStoredName } = require('./security');

const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const AUDIO_TYPES = {
  'audio/webm': 'webm',
  'audio/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp4',
};

const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_AUDIO = 15 * 1024 * 1024;
const MAX_VIDEO = 28 * 1024 * 1024;
const MAX_FILE = 20 * 1024 * 1024;
const FILE_EXTS = new Set(['pdf', 'txt', 'csv', 'zip', 'doc', 'docx', 'xls', 'xlsx', 'odt']);

function sniffImage(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) return 'image/gif';
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function sniffAudio(buffer, declared) {
  if (!buffer || buffer.length < 4) return null;
  if (buffer.toString('ascii', 0, 4) === 'OggS') return 'audio/ogg';
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'audio/webm';
  if (buffer.length > 8 && buffer.toString('ascii', 4, 8) === 'ftyp') return 'audio/mp4';
  if (declared && AUDIO_TYPES[declared]) return declared === 'audio/mpeg' ? 'audio/mp4' : declared;
  return null;
}

function randomName(ext) {
  return `${crypto.randomBytes(16).toString('hex')}.${ext}`;
}

function randomBinName() {
  const seed = `${Date.now()}-${crypto.randomUUID()}`;
  return `${crypto.createHash('sha256').update(seed).digest('hex')}.bin`;
}

function writeBuffer(dir, filename, buffer) {
  const full = path.join(dir, filename);
  if (!full.startsWith(dir)) throw new Error('Caminho inválido');
  fs.writeFileSync(full, buffer);
  return full;
}

function saveImage(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie uma imagem.');
  if (file.buffer.length > MAX_IMAGE) throw httpError(400, 'A imagem ultrapassa 10 MB.');
  const mime = sniffImage(file.buffer);
  if (!mime || !IMAGE_TYPES[mime]) throw httpError(400, 'Formato de imagem não suportado.');
  const filename = randomName(IMAGE_TYPES[mime]);
  writeBuffer(IMAGES_DIR, filename, file.buffer);
  return { filename, mime, size: file.buffer.length, relative: `images/${filename}` };
}

function saveGalleryImage(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie uma foto.');
  if (file.buffer.length > MAX_IMAGE) throw httpError(400, 'A imagem ultrapassa 10 MB.');
  const mime = sniffImage(file.buffer);
  if (!mime || !IMAGE_TYPES[mime]) throw httpError(400, 'Formato de imagem não suportado.');
  const filename = randomName(IMAGE_TYPES[mime]);
  writeBuffer(GALLERY_DIR, filename, file.buffer);
  return {
    filename,
    mime,
    size: file.buffer.length,
    originalName: sanitizeOriginal(file.originalname || 'foto'),
  };
}

function copyGalleryToChat(filename) {
  if (!safeStoredName(filename)) throw httpError(404, 'Foto não encontrada.');
  const source = path.join(GALLERY_DIR, filename);
  if (!fs.existsSync(source)) throw httpError(404, 'Foto não encontrada.');
  const ext = path.extname(filename).slice(1) || 'jpg';
  const stored = randomName(ext);
  fs.copyFileSync(source, path.join(IMAGES_DIR, stored));
  return `images/${stored}`;
}

function resolveGalleryFile(filename) {
  if (!safeStoredName(filename)) return null;
  const full = path.join(GALLERY_DIR, filename);
  if (!full.startsWith(GALLERY_DIR + path.sep)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}

function saveSticker(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie uma imagem para a figurinha.');
  if (file.buffer.length > 2 * 1024 * 1024) throw httpError(400, 'A figurinha ultrapassa 2 MB.');
  const mime = sniffImage(file.buffer);
  if (!mime || !IMAGE_TYPES[mime]) throw httpError(400, 'Use PNG, JPG, WEBP ou GIF.');
  const filename = randomName(IMAGE_TYPES[mime]);
  writeBuffer(STICKERS_DIR, filename, file.buffer);
  return { filename, mime, size: file.buffer.length, relative: `stickers/${filename}` };
}

function saveAvatar(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie uma foto de perfil.');
  if (file.buffer.length > MAX_IMAGE) throw httpError(400, 'A imagem ultrapassa 10 MB.');
  const mime = sniffImage(file.buffer);
  if (!mime || !IMAGE_TYPES[mime]) throw httpError(400, 'Formato de imagem não suportado.');
  const filename = randomName(IMAGE_TYPES[mime]);
  writeBuffer(AVATARS_DIR, filename, file.buffer);
  return { filename, mime, size: file.buffer.length, relative: `avatars/${filename}` };
}

function sniffVideo(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'video/webm';
  return null;
}

function saveVideo(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie um vídeo.');
  if (file.buffer.length > MAX_VIDEO) throw httpError(400, 'O vídeo ultrapassa 28 MB.');
  const mime = sniffVideo(file.buffer);
  if (!mime) throw httpError(400, 'Use um vídeo MP4 ou WEBM.');
  const filename = randomName(mime === 'video/mp4' ? 'mp4' : 'webm');
  writeBuffer(VIDEOS_DIR, filename, file.buffer);
  return { filename, mime, size: file.buffer.length, relative: `videos/${filename}` };
}

function saveAudio(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie um áudio.');
  if (file.buffer.length > MAX_AUDIO) throw httpError(400, 'O áudio ultrapassa 15 MB.');
  const mime = sniffAudio(file.buffer, file.mimetype);
  if (!mime || !AUDIO_TYPES[mime]) throw httpError(400, 'Formato de áudio não suportado.');
  const filename = randomName(AUDIO_TYPES[mime]);
  writeBuffer(AUDIO_DIR, filename, file.buffer);
  return { filename, mime, size: file.buffer.length, relative: `audio/${filename}` };
}

function saveSingleView(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie uma foto.');
  if (file.buffer.length > MAX_IMAGE) throw httpError(400, 'A imagem ultrapassa 10 MB.');
  const mime = sniffImage(file.buffer);
  if (!mime) throw httpError(400, 'Formato de imagem não suportado.');
  const stored = randomBinName();
  writeBuffer(VIZ_UNIC_DIR, stored, file.buffer);
  return {
    storedName: stored,
    mime,
    size: file.buffer.length,
    originalName: sanitizeOriginal(file.originalname),
  };
}

function sanitizeOriginal(name) {
  return String(name || 'foto')
    .replace(/[^\w.\- ()[\]]+/g, '_')
    .slice(0, 120);
}

function fileExt(name) {
  const ext = path.extname(String(name || '')).slice(1).toLowerCase();
  return FILE_EXTS.has(ext) ? ext : null;
}

function sniffFile(buffer, originalName) {
  const ext = fileExt(originalName);
  if (!ext || !buffer || !buffer.length) return null;
  if (ext === 'pdf' && buffer.slice(0, 4).toString('ascii') !== '%PDF') return null;
  if (['zip', 'docx', 'xlsx', 'odt'].includes(ext) && !(buffer[0] === 0x50 && buffer[1] === 0x4b)) return null;
  if (['doc', 'xls'].includes(ext) && !(buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0)) return null;
  if (ext === 'txt' || ext === 'csv') {
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
    if (sample.includes(0)) return null;
  }
  return ext;
}

function saveFile(file) {
  if (!file || !file.buffer) throw httpError(400, 'Envie um arquivo.');
  if (file.buffer.length > MAX_FILE) throw httpError(400, 'O arquivo ultrapassa 20 MB.');
  const ext = sniffFile(file.buffer, file.originalname);
  if (!ext) throw httpError(400, 'Use PDF, TXT, CSV, ZIP, DOC, DOCX, XLS, XLSX ou ODT.');
  const filename = randomName(ext);
  writeBuffer(FILES_DIR, filename, file.buffer);
  return {
    filename,
    size: file.buffer.length,
    relative: `files/${filename}`,
    originalName: sanitizeOriginal(file.originalname || `arquivo.${ext}`),
  };
}

function resolveUpload(kind, filename) {
  if (!safeStoredName(filename)) return null;
  const map = { images: IMAGES_DIR, audio: AUDIO_DIR, videos: VIDEOS_DIR, avatars: AVATARS_DIR, stickers: STICKERS_DIR, files: FILES_DIR };
  const dir = map[kind];
  if (!dir) return null;
  const full = path.join(dir, filename);
  if (!full.startsWith(dir + path.sep) && full !== path.join(dir, filename)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}

function resolveSingleView(storedName) {
  if (!safeStoredName(storedName) || !storedName.endsWith('.bin')) return null;
  const full = path.join(VIZ_UNIC_DIR, storedName);
  const root = path.resolve(VIZ_UNIC_DIR);
  if (!path.resolve(full).startsWith(root + path.sep)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}

function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return (
    {
      '.jpg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.webm': 'video/webm',
      '.mp4': 'video/mp4',
      '.ogg': 'audio/ogg',
      '.bin': 'application/octet-stream',
      '.pdf': 'application/pdf',
      '.txt': 'text/plain; charset=utf-8',
      '.csv': 'text/csv; charset=utf-8',
      '.zip': 'application/zip',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xls': 'application/vnd.ms-excel',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.odt': 'application/vnd.oasis.opendocument.text',
    }[ext] || 'application/octet-stream'
  );
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

module.exports = {
  MAX_IMAGE,
  MAX_AUDIO,
  MAX_VIDEO,
  MAX_FILE,
  saveImage,
  saveGalleryImage,
  copyGalleryToChat,
  resolveGalleryFile,
  saveFile,
  saveAvatar,
  saveSticker,
  saveAudio,
  saveVideo,
  saveSingleView,
  resolveUpload,
  resolveSingleView,
  contentTypeFor,
  httpError,
  sniffImage,
};
