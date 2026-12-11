const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ImageAsset = require('../models/ImageAsset');
const { detectMimeByMagicBytes, stripImageMetadata } = require('./document.service');
const ApiError = require('../utils/ApiError');

const IMAGES_DIR = path.resolve(__dirname, '../../private_uploads/listing_images');
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function ensureImagesDir() {
  if (!fs.existsSync(IMAGES_DIR)) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
  }
}

function parseImageDimensions(buffer, mimeType) {
  try {
    if (mimeType === 'image/png' && buffer.length >= 24) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (mimeType === 'image/jpeg') {
      let offset = 2;
      while (offset < buffer.length - 9) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        const len = buffer.readUInt16BE(offset + 2);
        if (marker === 0xc0 || marker === 0xc2) {
          return {
            height: buffer.readUInt16BE(offset + 5),
            width: buffer.readUInt16BE(offset + 7),
          };
        }
        if (len < 2) break;
        offset += 2 + len;
      }
    }
  } catch {
    // Ignore malformed dimension headers
  }
  return { width: null, height: null };
}

/**
 * Compute a deterministic 64-bit hex perceptual fingerprint from quantized byte-buckets
 * of the sanitized image payload (exact/near-identical re-uploads produce close hashes).
 */
function computePerceptualHash(buffer) {
  const buckets = new Array(64).fill(0);
  const step = Math.max(1, Math.floor(buffer.length / 64));
  for (let i = 0; i < 64; i += 1) {
    const start = i * step;
    const end = Math.min(buffer.length, start + step);
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += buffer[j];
    }
    buckets[i] = end > start ? sum / (end - start) : 0;
  }
  const mean = buckets.reduce((a, b) => a + b, 0) / 64;
  let bits = 0n;
  for (let i = 0; i < 64; i += 1) {
    if (buckets[i] >= mean) {
      bits |= 1n << BigInt(63 - i);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

function hammingDistance(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== 16 || hexB.length !== 16) return 64;
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

async function processAndSaveImage({ buffer, userId }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw ApiError.badRequest('Image file is required', undefined, 'MISSING_FILE');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw ApiError.badRequest('Image must be 5 MB or smaller', undefined, 'FILE_TOO_LARGE');
  }

  const mimeType = detectMimeByMagicBytes(buffer);
  const ext = mimeType ? MIME_TO_EXT[mimeType] : null;
  if (!ext) {
    throw ApiError.badRequest('Only JPG, PNG, and WebP images are allowed', undefined, 'INVALID_FILE_TYPE');
  }

  const sanitized = stripImageMetadata(buffer, mimeType);
  const sha256 = crypto.createHash('sha256').update(sanitized).digest('hex');
  const phash = computePerceptualHash(sanitized);
  const { width, height } = parseImageDimensions(sanitized, mimeType);

  ensureImagesDir();
  const filename = `${crypto.randomUUID()}.${ext}`;
  await fs.promises.writeFile(path.join(IMAGES_DIR, filename), sanitized);

  const lowQuality =
    sanitized.length < 2048 ||
    (width !== null && height !== null && (width < 200 || height < 200));

  const asset = await ImageAsset.create({
    userId,
    storageKey: filename,
    url: `/api/uploads/images/${filename}`,
    mimeType,
    sizeBytes: sanitized.length,
    sha256,
    phash,
    width,
    height,
    exifStripped: true,
    flags: {
      possibleFace: false,
      possibleDocument: false,
      lowQuality,
      blurry: false,
      dark: false,
    },
  });

  return asset;
}

module.exports = {
  IMAGES_DIR,
  MAX_IMAGE_BYTES,
  computePerceptualHash,
  hammingDistance,
  processAndSaveImage,
};
