const crypto = require('crypto');
const http = require('http');
const https = require('https');
const WebhookEndpoint = require('../models/WebhookEndpoint');
const WebhookDelivery = require('../models/WebhookDelivery');
const Notification = require('../models/Notification');
const env = require('../config/env');
const { validateUrlAndResolve } = require('./safeFetchImage');
const ApiError = require('../utils/ApiError');

const MAX_ATTEMPTS = 8;
const DISABLE_THRESHOLD = 5;

function getEncKey() {
  return crypto.createHash('sha256').update(env.JWT_SECRET || 'dev-secret').digest();
}

function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(encStr) {
  const [ivHex, tagHex, dataHex] = String(encStr || '').split(':');
  if (!ivHex || !tagHex || !dataHex) return '';
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

function signWebhookPayload(payloadString, secret, timestampSec = Math.floor(Date.now() / 1000)) {
  const signedContent = `${timestampSec}.${payloadString}`;
  const sig = crypto.createHmac('sha256', secret).update(signedContent).digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

function verifyWebhookSignature(payloadString, header, secret, maxAgeSec = 300) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    String(header)
      .split(',')
      .map((kv) => kv.split('='))
  );
  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - ts);
  if (age > maxAgeSec) return false;

  const expected = crypto.createHmac('sha256', secret).update(`${ts}.${payloadString}`).digest('hex');
  if (expected.length !== v1.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(v1, 'utf8'));
}

async function createWebhookEndpoint({ sellerId, url, events, allowHttpForTest = false }) {
  await validateUrlAndResolve(url, {
    allowHttp: allowHttpForTest,
    allowPrivateIpForTest: allowHttpForTest,
    allowedPorts: allowHttpForTest ? [80, 443, new URL(url).port ? Number(new URL(url).port) : 80] : [80, 443],
  });

  const plainSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
  const endpoint = await WebhookEndpoint.create({
    sellerId,
    url,
    secretEnc: encryptSecret(plainSecret),
    events: events && events.length ? events : ['listing.published', 'import.completed'],
    active: true,
  });

  return { endpoint, secret: plainSecret };
}

function postJsonPinned({ parsed, hostname, port, pinnedIp, pinnedFamily, body, headers, timeoutMs = 5000 }) {
  return new Promise((resolve, reject) => {
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        protocol: parsed.protocol,
        hostname,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          Host: parsed.host,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          ...headers,
        },
        lookup: (_h, _opts, cb) => cb(null, pinnedIp, pinnedFamily),
        servername: parsed.protocol === 'https:' ? hostname : undefined,
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve({ statusCode: res.statusCode || 0 });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Webhook delivery timed out')));
    req.on('error', (err) => reject(err));
    req.write(body);
    req.end();
  });
}

async function deliverWebhookNow(deliveryId, { allowHttpForTest = false } = {}) {
  const delivery = await WebhookDelivery.findById(deliveryId);
  if (!delivery) throw ApiError.notFound('Delivery not found', 'DELIVERY_NOT_FOUND');

  const endpoint = await WebhookEndpoint.findById(delivery.endpointId).select('+secretEnc');
  if (!endpoint || !endpoint.active) {
    delivery.status = 'failed';
    delivery.lastError = 'Endpoint inactive or deleted';
    await delivery.save();
    return delivery;
  }

  const secret = decryptSecret(endpoint.secretEnc);
  const body = JSON.stringify({
    id: delivery.eventId,
    type: delivery.type,
    createdAt: delivery.createdAt?.toISOString?.() || new Date().toISOString(),
    data: delivery.payload,
  });
  const sigHeader = signWebhookPayload(body, secret);

  let statusCode = 0;
  let errMsg = '';
  try {
    const parsed = new URL(endpoint.url);
    const validated = await validateUrlAndResolve(endpoint.url, {
      allowHttp: allowHttpForTest,
      allowPrivateIpForTest: allowHttpForTest,
      allowedPorts: allowHttpForTest ? [80, 443, parsed.port ? Number(parsed.port) : 80] : [80, 443],
    });
    const res = await postJsonPinned({
      ...validated,
      body,
      headers: { 'X-BidFlow-Signature': sigHeader },
    });
    statusCode = res.statusCode;
    if (statusCode < 200 || statusCode >= 300) {
      errMsg = `HTTP ${statusCode}`;
    }
  } catch (err) {
    errMsg = err.message || 'Delivery error';
  }

  delivery.attempts.push({ attemptedAt: new Date(), statusCode, error: errMsg });

  if (!errMsg) {
    delivery.status = 'delivered';
    delivery.lastError = '';
    delivery.nextAttemptAt = null;
    endpoint.failureCount = 0;
    await endpoint.save();
  } else {
    delivery.lastError = errMsg;
    endpoint.failureCount += 1;
    if (delivery.attempts.length >= MAX_ATTEMPTS) {
      delivery.status = 'dead_letter';
      delivery.nextAttemptAt = null;
    } else {
      delivery.status = 'failed';
      const backoffSec = Math.min(3600, Math.pow(2, delivery.attempts.length) * 15);
      delivery.nextAttemptAt = new Date(Date.now() + backoffSec * 1000);
    }

    if (endpoint.failureCount >= DISABLE_THRESHOLD && endpoint.active) {
      endpoint.active = false;
      endpoint.disabledAt = new Date();
      await Notification.create({
        userId: endpoint.sellerId,
        type: 'automation_update',
        message: `Webhook endpoint ${endpoint.url} was disabled after ${DISABLE_THRESHOLD} consecutive failures.`,
      });
    }
    await endpoint.save();
  }

  await delivery.save();
  return delivery;
}

async function emitWebhookEvent({ sellerId, type, payload = {}, allowHttpForTest = false }) {
  const endpoints = await WebhookEndpoint.find({ sellerId, active: true, events: type }).lean();
  const deliveries = [];
  for (const ep of endpoints) {
    const del = await WebhookDelivery.create({
      endpointId: ep._id,
      sellerId,
      eventId: `evt_${crypto.randomUUID()}`,
      type,
      payload,
      status: 'pending',
    });
    deliveries.push(await deliverWebhookNow(del._id, { allowHttpForTest }));
  }
  return deliveries;
}

module.exports = {
  signWebhookPayload,
  verifyWebhookSignature,
  createWebhookEndpoint,
  deliverWebhookNow,
  emitWebhookEvent,
};
