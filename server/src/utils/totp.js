const crypto = require('crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const clean = String(str || '')
    .toUpperCase()
    .replace(/=+$/, '')
    .replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];

  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateSecret(byteLength = 20) {
  return base32Encode(crypto.randomBytes(byteLength));
}

function generateURI({ issuer = 'BidFlow', label, secret }) {
  const encodedIssuer = encodeURIComponent(issuer);
  const encodedLabel = encodeURIComponent(label);
  return `otpauth://totp/${encodedIssuer}:${encodedLabel}?secret=${encodeURIComponent(
    secret
  )}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;
}

function generateHotp(secret, counter) {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function generateSync({ secret, epochMs = Date.now(), stepSec = 30 }) {
  const counter = Math.floor(epochMs / 1000 / stepSec);
  return generateHotp(secret, counter);
}

function verifySync({ token, secret, window = 1, epochMs = Date.now(), stepSec = 30 }) {
  const normalized = String(token || '').trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false };
  }
  const currentCounter = Math.floor(epochMs / 1000 / stepSec);
  for (let delta = -window; delta <= window; delta += 1) {
    const expected = generateHotp(secret, currentCounter + delta);
    if (crypto.timingSafeEqual(Buffer.from(normalized), Buffer.from(expected))) {
      return { valid: true, delta };
    }
  }
  return { valid: false };
}

module.exports = {
  generateSecret,
  generateURI,
  generateSync,
  verifySync,
};
