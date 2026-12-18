/**
 * Object storage for uploads, backups, and Data Migration Center files —
 * Cloudflare R2 (S3-compatible) when configured, local disk otherwise.
 *
 * This app ships two ways: a hosted deployment (e.g. Render) with no
 * persistent disk, and a self-hosted/Electron-desktop install where local
 * disk is normal and persistent. Rather than force R2 on every deployment,
 * this module falls back to the exact local-disk layout this app already
 * used (server/uploads/ for public assets, the same secure backup root
 * backupDir.js already defined for private files) whenever the R2_* env
 * vars aren't set — so desktop/self-hosted installs keep working with zero
 * configuration, and only a hosted deployment needs an R2 account.
 */
const fs = require('fs');
const path = require('path');
const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getUploadsRoot } = require('./uploadsDir');
const { getBackupRoot } = require('./backupDir');

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const PUBLIC_BUCKET = process.env.R2_PUBLIC_BUCKET || 'jewellery-erp-public';
const PRIVATE_BUCKET = process.env.R2_PRIVATE_BUCKET || 'jewellery-erp-private';
const R2_PUBLIC_BASE_URL = process.env.R2_PUBLIC_BASE_URL; // e.g. https://pub-xxxx.r2.dev

const R2_ENABLED = Boolean(
  R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && R2_PUBLIC_BASE_URL
);

let client = null;
function getClient() {
  if (client) return client;
  client = new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
  return client;
}

// Local-fallback roots: PUBLIC_BUCKET's local stand-in is the existing
// server/uploads/ dir (and stays reachable the same way, via the /uploads
// static mount in index.js); PRIVATE_BUCKET's is the same hidden,
// non-web-served backup root backupDir.js already used for backups —
// reused here for migration files too, since both are sensitive,
// server-only data.
function localRootFor(bucket) {
  return bucket === PRIVATE_BUCKET ? getBackupRoot() : getUploadsRoot();
}

function localPathFor(bucket, key) {
  return path.join(localRootFor(bucket), key);
}

async function putPublic(key, buffer, contentType) {
  if (R2_ENABLED) {
    await getClient().send(new PutObjectCommand({ Bucket: PUBLIC_BUCKET, Key: key, Body: buffer, ContentType: contentType }));
    return `${R2_PUBLIC_BASE_URL}/${key}`;
  }
  const fullPath = localPathFor(PUBLIC_BUCKET, key);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${key}`;
}

async function putPrivate(key, buffer, contentType) {
  if (R2_ENABLED) {
    await getClient().send(new PutObjectCommand({ Bucket: PRIVATE_BUCKET, Key: key, Body: buffer, ContentType: contentType }));
    return key;
  }
  const fullPath = localPathFor(PRIVATE_BUCKET, key);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(fullPath, buffer, { mode: 0o600 });
  return key;
}

async function getObjectBuffer(bucket, key) {
  if (R2_ENABLED) {
    const res = await getClient().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const chunks = [];
    for await (const chunk of res.Body) chunks.push(chunk);
    return Buffer.concat(chunks);
  }
  return fs.readFileSync(localPathFor(bucket, key));
}

async function deleteObject(bucket, key) {
  if (R2_ENABLED) {
    await getClient().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return;
  }
  const fullPath = localPathFor(bucket, key);
  if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
}

module.exports = {
  PUBLIC_BUCKET,
  PRIVATE_BUCKET,
  R2_ENABLED,
  putPublic,
  putPrivate,
  getObjectBuffer,
  deleteObject,
};
