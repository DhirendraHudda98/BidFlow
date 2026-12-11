const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const SellerApplication = require('../models/SellerApplication');
const ApiError = require('../utils/ApiError');

const PRIVATE_DOCS_DIR = path.resolve(__dirname, '../../private_uploads/seller_docs');
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES_PER_APP = 6;

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

function ensurePrivateDir() {
  if (!fs.existsSync(PRIVATE_DOCS_DIR)) {
    fs.mkdirSync(PRIVATE_DOCS_DIR, { recursive: true });
  }
}

/**
 * Validates file type using magic bytes rather than trusting filename or mimetype header.
 */
function detectMimeByMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  return null;
}

/**
 * Strips JPEG APP1 (EXIF/XMP) and PNG metadata chunks (eXIf/tEXt/iTXt/zTXt)
 * so uploaded verification images do not leak GPS/device metadata.
 */
function stripImageMetadata(buffer, mimeType) {
  if (mimeType === 'image/jpeg') {
    const chunks = [buffer.subarray(0, 2)];
    let offset = 2;
    while (offset < buffer.length - 1) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      if (marker === 0xda || marker === 0xd9) {
        chunks.push(buffer.subarray(offset));
        break;
      }
      if (offset + 3 >= buffer.length) break;
      const len = buffer.readUInt16BE(offset + 2);
      if (marker === 0xe1) {
        // Skip APP1 (EXIF/XMP)
        offset += 2 + len;
        continue;
      }
      chunks.push(buffer.subarray(offset, offset + 2 + len));
      offset += 2 + len;
    }
    return Buffer.concat(chunks);
  }

  if (mimeType === 'image/png') {
    const out = [buffer.subarray(0, 8)];
    let offset = 8;
    const stripTypes = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt']);
    while (offset + 8 <= buffer.length) {
      const len = buffer.readUInt32BE(offset);
      const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      const totalLen = 12 + len;
      if (offset + totalLen > buffer.length) break;
      if (!stripTypes.has(type)) {
        out.push(buffer.subarray(offset, offset + totalLen));
      }
      offset += totalLen;
    }
    return Buffer.concat(out);
  }

  return buffer;
}

function savePrivateDocument(buffer, originalName) {
  if (!buffer || buffer.length === 0) {
    throw ApiError.badRequest('Empty file uploaded', undefined, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_FILE_SIZE) {
    throw ApiError.badRequest('File exceeds 5 MB limit', undefined, 'FILE_TOO_LARGE');
  }

  const mimeType = detectMimeByMagicBytes(buffer);
  if (!mimeType) {
    throw ApiError.badRequest(
      'Only JPG, PNG, WebP, and PDF files are allowed',
      undefined,
      'INVALID_FILE_TYPE'
    );
  }

  const sanitizedBuffer = stripImageMetadata(buffer, mimeType);
  ensurePrivateDir();

  const ext = MIME_TO_EXT[mimeType];
  const storageKey = `${crypto.randomUUID()}.${ext}`;
  const filePath = path.join(PRIVATE_DOCS_DIR, storageKey);
  fs.writeFileSync(filePath, sanitizedBuffer);

  return {
    storageKey,
    originalName: (originalName || `document.${ext}`).slice(0, 120),
    mimeType,
    sizeBytes: sanitizedBuffer.length,
  };
}

function deletePrivateDocument(storageKey) {
  if (!storageKey) return;
  const safeKey = path.basename(storageKey);
  const filePath = path.join(PRIVATE_DOCS_DIR, safeKey);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

function readPrivateDocument(storageKey) {
  const safeKey = path.basename(storageKey);
  const filePath = path.join(PRIVATE_DOCS_DIR, safeKey);
  if (!fs.existsSync(filePath)) {
    throw ApiError.notFound('Document file not found', 'DOCUMENT_NOT_FOUND');
  }
  return fs.readFileSync(filePath);
}

function signDocumentStreamParams(docId, staffUserId, ttlSeconds = 60) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${docId}:${staffUserId}:${exp}`;
  const sig = crypto.createHmac('sha256', env.JWT_SECRET).update(payload).digest('hex');
  return { exp, sig };
}

function verifyDocumentStreamSignature(docId, staffUserId, exp, sig) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!exp || Number(exp) < nowSec) return false;
  const payload = `${docId}:${staffUserId}:${exp}`;
  const expected = crypto.createHmac('sha256', env.JWT_SECRET).update(payload).digest('hex');
  const a = Buffer.from(String(sig || ''), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function purgeExpiredApplicationDocuments() {
  const now = Date.now();
  const approvedCutoff = new Date(now - 30 * 24 * 60 * 60 * 1000);
  const rejectedCutoff = new Date(now - 90 * 24 * 60 * 60 * 1000);

  const expired = await SellerApplication.find({
    'documents.0': { $exists: true },
    $or: [
      { status: 'approved', reviewedAt: { $lte: approvedCutoff } },
      { status: 'rejected', reviewedAt: { $lte: rejectedCutoff } },
    ],
  });

  let purgedFiles = 0;
  for (const app of expired) {
    for (const doc of app.documents) {
      deletePrivateDocument(doc.storageKey);
      purgedFiles += 1;
    }
    app.documents = [];
    await app.save();
  }

  return { applicationsCleaned: expired.length, purgedFiles };
}

module.exports = {
  MAX_FILE_SIZE,
  MAX_FILES_PER_APP,
  detectMimeByMagicBytes,
  stripImageMetadata,
  savePrivateDocument,
  deletePrivateDocument,
  readPrivateDocument,
  signDocumentStreamParams,
  verifyDocumentStreamSignature,
  purgeExpiredApplicationDocuments,
};
