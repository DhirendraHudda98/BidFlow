const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const logger = require('../utils/logger');

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isPrivateOrReservedIpv4(ip) {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  const inCidr = (baseIp, maskBits) => {
    const base = ipv4ToInt(baseIp);
    const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
    return (n & mask) === (base & mask);
  };
  return (
    inCidr('0.0.0.0', 8) ||
    inCidr('10.0.0.0', 8) ||
    inCidr('100.64.0.0', 10) ||
    inCidr('127.0.0.0', 8) ||
    inCidr('169.254.0.0', 16) ||
    inCidr('172.16.0.0', 12) ||
    inCidr('192.0.0.0', 24) ||
    inCidr('192.0.2.0', 24) ||
    inCidr('192.168.0.0', 16) ||
    inCidr('198.18.0.0', 15) ||
    inCidr('198.51.100.0', 24) ||
    inCidr('203.0.113.0', 24) ||
    inCidr('224.0.0.0', 4) ||
    inCidr('240.0.0.0', 4)
  );
}

function normalizeMappedIpv6ToIpv4(ip) {
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const tail = lower.slice(7);
    if (net.isIPv4(tail)) return tail;
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (Number.isInteger(hi) && Number.isInteger(lo)) {
        return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      }
    }
  }
  return null;
}

function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').replace(/^\[|\]$/g, '').split('%')[0];
  const ver = net.isIP(clean);
  if (ver === 4) return isPrivateOrReservedIpv4(clean);
  if (ver === 6) {
    const mappedV4 = normalizeMappedIpv6ToIpv4(clean);
    if (mappedV4) return isPrivateOrReservedIpv4(mappedV4);
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    const firstHextet = parseInt(lower.split(':')[0] || '0', 16);
    // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

function detectMagicImageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function makeSsrfError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

async function validateUrlAndResolve(rawUrl, opts = {}) {
  const {
    allowHttp = false,
    allowedPorts = [80, 443],
    domainAllowlist = [],
    domainDenylist = [],
    dnsLookup = (hostname) => dns.promises.lookup(hostname, { all: true }),
    allowPrivateIpForTest = false,
  } = opts;

  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw makeSsrfError('INVALID_URL', 'Malformed image URL');
  }

  if (parsed.username || parsed.password) {
    throw makeSsrfError('URL_CREDENTIALS_FORBIDDEN', 'URL credentials are not allowed');
  }

  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    throw makeSsrfError('INVALID_PROTOCOL', 'Only HTTPS image URLs are allowed');
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  if (!allowedPorts.includes(port)) {
    throw makeSsrfError('INVALID_PORT', 'Non-standard URL port is not allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw makeSsrfError('SSRF_BLOCKED', 'Localhost or internal hostnames are forbidden');
  }

  if (domainDenylist.some((d) => hostname === d.toLowerCase() || hostname.endsWith(`.${d.toLowerCase()}`))) {
    throw makeSsrfError('DOMAIN_DENIED', 'Image domain is on the denylist');
  }
  if (
    domainAllowlist.length > 0 &&
    !domainAllowlist.some((d) => hostname === d.toLowerCase() || hostname.endsWith(`.${d.toLowerCase()}`))
  ) {
    throw makeSsrfError('DOMAIN_NOT_ALLOWED', 'Image domain is not on the allowlist');
  }

  if (net.isIP(hostname)) {
    if (!allowPrivateIpForTest && isPrivateOrReservedIp(hostname)) {
      throw makeSsrfError('SSRF_BLOCKED', 'Private or reserved IP addresses are forbidden');
    }
    return { parsed, hostname, port, pinnedIp: hostname, pinnedFamily: net.isIP(hostname) };
  }

  const records = await dnsLookup(hostname);
  if (!Array.isArray(records) || records.length === 0) {
    throw makeSsrfError('DNS_FAILED', 'Could not resolve hostname');
  }
  for (const rec of records) {
    if (!allowPrivateIpForTest && isPrivateOrReservedIp(rec.address)) {
      throw makeSsrfError('SSRF_BLOCKED', 'Hostname resolved to a private or reserved IP');
    }
  }

  return {
    parsed,
    hostname,
    port,
    pinnedIp: records[0].address,
    pinnedFamily: records[0].family || net.isIP(records[0].address) || 4,
  };
}

function requestPinned({ parsed, hostname, port, pinnedIp, pinnedFamily, timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        protocol: parsed.protocol,
        hostname,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: {
          Host: parsed.host,
          'User-Agent': 'BidFlowImageFetcher/1.0',
          Accept: 'image/jpeg,image/png,image/webp',
        },
        lookup: (_h, _opts, cb) => cb(null, pinnedIp, pinnedFamily),
        servername: parsed.protocol === 'https:' ? hostname : undefined,
        timeout: timeoutMs,
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        if (REDIRECT_STATUSES.has(statusCode)) {
          res.resume();
          resolve({ redirectLocation: res.headers.location || '' });
          return;
        }
        if (statusCode < 200 || statusCode >= 300) {
          res.resume();
          reject(makeSsrfError('HTTP_ERROR', `Remote server returned HTTP ${statusCode}`));
          return;
        }

        const contentType = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (contentType && !ALLOWED_IMAGE_MIME.has(contentType)) {
          res.destroy();
          reject(makeSsrfError('INVALID_CONTENT_TYPE', 'Unsupported remote content type'));
          return;
        }

        const chunks = [];
        let totalBytes = 0;
        res.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            res.destroy();
            reject(makeSsrfError('FILE_TOO_LARGE', 'Remote image exceeds maximum allowed size'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({ buffer: Buffer.concat(chunks), contentType });
        });
        res.on('error', (err) => reject(err));
      }
    );

    req.on('timeout', () => {
      req.destroy(makeSsrfError('FETCH_TIMEOUT', 'Image fetch timed out'));
    });
    req.on('error', (err) => reject(err));
    req.end();
  });
}

async function safeFetchImage(url, options = {}) {
  const {
    timeoutMs = 8000,
    maxBytes = 5 * 1024 * 1024,
    maxRedirects = 3,
  } = options;

  let currentUrl = url;
  const startedAt = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const elapsed = Date.now() - startedAt;
    const remaining = timeoutMs - elapsed;
    if (remaining <= 0) {
      throw makeSsrfError('FETCH_TIMEOUT', 'Image fetch timed out');
    }

    const validated = await validateUrlAndResolve(currentUrl, options);
    const res = await requestPinned({ ...validated, timeoutMs: remaining, maxBytes });

    if (res.redirectLocation !== undefined) {
      if (hop >= maxRedirects) {
        throw makeSsrfError('TOO_MANY_REDIRECTS', 'Too many redirects');
      }
      currentUrl = new URL(res.redirectLocation, validated.parsed).toString();
      continue;
    }

    const magicMime = detectMagicImageMime(res.buffer);
    if (!magicMime) {
      throw makeSsrfError('INVALID_MAGIC_BYTES', 'Remote payload is not a valid JPG, PNG, or WebP image');
    }

    logger.info(
      { host: validated.hostname, mimeType: magicMime, bytes: res.buffer.length },
      'safeFetchImage succeeded'
    );
    return { buffer: res.buffer, mimeType: magicMime, host: validated.hostname };
  }

  throw makeSsrfError('TOO_MANY_REDIRECTS', 'Too many redirects');
}

module.exports = {
  isPrivateOrReservedIp,
  detectMagicImageMime,
  validateUrlAndResolve,
  safeFetchImage,
};
