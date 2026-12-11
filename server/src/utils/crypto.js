const crypto = require('crypto');
const env = require('../config/env');

/**
 * Derive a 32-byte AES-256 key from SETTINGS_ENC_KEY (or JWT_SECRET fallback in dev/test).
 */
function getEncryptionKey() {
  const source = env.SETTINGS_ENC_KEY || `${env.JWT_SECRET}:bidflow-settings`;
  return crypto.createHash('sha256').update(source).digest();
}

/**
 * Encrypt a plaintext string using AES-256-GCM.
 * Returns `ivHex:tagHex:cipherHex`.
 */
function encryptSecret(plaintext) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt an `ivHex:tagHex:cipherHex` string encrypted with encryptSecret.
 */
function decryptSecret(payload) {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

module.exports = {
  encryptSecret,
  decryptSecret,
  sha256Hex,
};
