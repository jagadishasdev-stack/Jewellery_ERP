/**
 * File Upload Route — logo, stamp, signature for Invoice Studio
 * Stored in Cloudflare R2 (see utils/objectStorage.js) — not local disk —
 * so files survive Render's free-tier ephemeral filesystem.
 */
const router = require('express').Router();
const multer = require('multer');
const path = require('path');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate } = require('../middleware/auth');
const objectStorage = require('../utils/objectStorage');

// The single source of truth for which upload sub-folders exist — used to
// pick a safe destination for a new upload AND to validate `type` on
// delete (see the DELETE route further down).
const UPLOAD_TYPES = ['logos', 'stamps', 'signatures', 'scheme-groups', 'approval-items'];

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.gif': 'image/gif', '.webp': 'image/webp',
};

const fileFilter = (req, file, cb) => {
  const allowed = Object.keys(MIME_BY_EXT);
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) cb(null, true);
  else cb(new Error('Only image files allowed (JPG, PNG, SVG, GIF, WEBP)'), false);
};

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
});

// ── POST /api/upload/image ─────────────────────────────────────────────────────
// upload.single('file') wrapped in its own error handler: when fileFilter
// rejects a file (wrong extension) or the 5MB limit is exceeded, multer
// calls next(err) rather than invoking the route handler at all — the
// `if (!req.file)` check below the middleware was dead code for that case,
// since it never got reached. Uncaught, that error fell through to the
// app's generic error handler, which always replies with a flat "An
// unexpected error occurred." 500 and discards fileFilter's own actually-
// useful message ("Only image files allowed..."). Now surfaced as a clean
// 400 with the real reason.
router.post('/image', authenticate, (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) return sendError(res, 400, err.message || 'Upload failed.');
    next();
  });
}, async (req, res) => {
  if (!req.file) return sendError(res, 400, 'No file uploaded or invalid file type.');

  const type = UPLOAD_TYPES.includes(req.query.type) ? req.query.type : 'logos';
  const tenantId = req.user?.tenantId || 'unknown';
  const ext = path.extname(req.file.originalname).toLowerCase();
  const filename = `${tenantId}_${Date.now()}${ext}`;

  try {
    const url = await objectStorage.putPublic(`${type}/${filename}`, req.file.buffer, MIME_BY_EXT[ext]);
    return sendSuccess(res, {
      url,
      filename,
      originalname: req.file.originalname,
      size: req.file.size,
      type,
    }, 'File uploaded successfully.');
  } catch (err) {
    return sendError(res, 500, `Upload failed: ${err.message}`);
  }
});

// ── DELETE /api/upload/image ───────────────────────────────────────────────────
router.delete('/image', authenticate, async (req, res) => {
  const { filename, type = 'logos' } = req.body;
  if (!filename) return sendError(res, 400, 'Filename required.');
  // `type` used to go straight into the object key unchecked, unlike the
  // upload destination above which whitelists it — a caller could pass
  // type: '../../../../etc' (or any other traversal) and walk the key
  // outside the intended folder. path.basename(filename) alone doesn't
  // help since `type` is a separate, unsanitized path segment.
  if (!UPLOAD_TYPES.includes(type)) return sendError(res, 400, 'Invalid type.');
  try {
    await objectStorage.deleteObject(objectStorage.PUBLIC_BUCKET, `${type}/${path.basename(filename)}`);
    return sendSuccess(res, null, 'File deleted.');
  } catch { return sendError(res, 500, 'Failed to delete file.'); }
});

module.exports = router;
