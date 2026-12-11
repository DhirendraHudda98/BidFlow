const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ExportJob = require('../models/ExportJob');
const User = require('../models/User');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const Report = require('../models/Report');
const AuditLog = require('../models/AuditLog');
const { sha256Hex } = require('../utils/crypto');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');
const { requireRecentReauth } = require('./security.controller');

const EXPORTS_DIR = path.resolve(__dirname, '../../private_uploads/exports');
const MAX_ROWS = 100_000;

function ensureExportsDir() {
  if (!fs.existsSync(EXPORTS_DIR)) {
    fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  }
}

/**
 * Neutralize CSV formula injection (=, +, -, @, tab, CR) and quote properly.
 */
function sanitizeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => sanitizeCsvCell(row[h])).join(','));
  }
  return lines.join('\n');
}

const listExports = asyncHandler(async (req, res) => {
  const items = await ExportJob.find({ requestedBy: req.user._id })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  res.status(200).json({ items });
});

const createExport = asyncHandler(async (req, res) => {
  const { type } = req.body;
  if (!['users', 'auctions', 'bids', 'reports', 'audit'].includes(type)) {
    throw ApiError.badRequest('Invalid export type', undefined, 'INVALID_EXPORT_TYPE');
  }

  // Personal data exports require recent re-auth
  if (type === 'users' || type === 'reports') {
    const userWithSecrets = await User.findById(req.user._id).select(
      '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
    );
    await requireRecentReauth(userWithSecrets, req.body);
  }

  let headers = [];
  let rows = [];

  if (type === 'users') {
    headers = ['id', 'name', 'email', 'accountType', 'role', 'sellerStatus', 'accountStatus', 'createdAt'];
    const docs = await User.find({}).sort({ createdAt: -1 }).limit(MAX_ROWS).lean();
    rows = docs.map((u) => ({
      id: u._id,
      name: u.name,
      email: u.email,
      accountType: u.accountType,
      role: u.role,
      sellerStatus: u.sellerStatus || '',
      accountStatus: u.accountStatus,
      createdAt: u.createdAt?.toISOString?.() || '',
    }));
  } else if (type === 'auctions') {
    headers = ['id', 'title', 'category', 'status', 'moderationStatus', 'currentPrice', 'bidCount', 'endsAt'];
    const docs = await Auction.find({}).sort({ createdAt: -1 }).limit(MAX_ROWS).lean();
    rows = docs.map((a) => ({
      id: a._id,
      title: a.title,
      category: a.category,
      status: a.status,
      moderationStatus: a.moderationStatus,
      currentPrice: a.currentPrice,
      bidCount: a.bidCount,
      endsAt: a.endsAt?.toISOString?.() || '',
    }));
  } else if (type === 'bids') {
    headers = ['id', 'auctionId', 'bidderId', 'amount', 'voided', 'createdAt'];
    const docs = await Bid.find({}).sort({ createdAt: -1 }).limit(MAX_ROWS).lean();
    rows = docs.map((b) => ({
      id: b._id,
      auctionId: b.auctionId,
      bidderId: b.bidderId,
      amount: b.amount,
      voided: Boolean(b.voided),
      createdAt: b.createdAt?.toISOString?.() || '',
    }));
  } else if (type === 'reports') {
    headers = ['id', 'targetType', 'targetId', 'reason', 'status', 'priority', 'createdAt'];
    const docs = await Report.find({}).sort({ createdAt: -1 }).limit(MAX_ROWS).lean();
    rows = docs.map((r) => ({
      id: r._id,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason,
      status: r.status,
      priority: r.priority,
      createdAt: r.createdAt?.toISOString?.() || '',
    }));
  } else {
    headers = ['id', 'actorRole', 'action', 'targetType', 'targetId', 'reason', 'requestId', 'createdAt'];
    const docs = await AuditLog.find({}).sort({ createdAt: -1 }).limit(MAX_ROWS).lean();
    rows = docs.map((l) => ({
      id: l._id,
      actorRole: l.actorRole,
      action: l.action,
      targetType: l.targetType,
      targetId: l.targetId,
      reason: l.reason,
      requestId: l.requestId,
      createdAt: l.createdAt?.toISOString?.() || '',
    }));
  }

  ensureExportsDir();
  const filename = `${crypto.randomUUID()}.csv`;
  const csvContent = toCsv(headers, rows);
  await fs.promises.writeFile(path.join(EXPORTS_DIR, filename), csvContent, 'utf8');

  const rawToken = crypto.randomBytes(24).toString('hex');
  const job = await ExportJob.create({
    type,
    requestedBy: req.user._id,
    status: 'ready',
    rowCount: rows.length,
    storageKey: filename,
    downloadTokenHash: sha256Hex(rawToken),
  });

  await recordAudit(req, {
    action: 'export.created',
    targetType: 'ExportJob',
    targetId: job._id,
    after: { type, rowCount: rows.length },
  });

  res.status(201).json({
    job: {
      _id: job._id,
      type: job.type,
      status: job.status,
      rowCount: job.rowCount,
      expiresAt: job.expiresAt,
      createdAt: job.createdAt,
    },
    downloadToken: rawToken,
  });
});

const downloadExport = asyncHandler(async (req, res) => {
  const token = String(req.query.token || '');
  const job = await ExportJob.findById(req.params.id).select('+downloadTokenHash');
  if (!job) {
    throw ApiError.notFound('Export job not found', 'EXPORT_NOT_FOUND');
  }
  if (new Date(job.expiresAt).getTime() <= Date.now()) {
    throw ApiError.gone('Export download link has expired', 'EXPORT_EXPIRED');
  }
  if (!token || sha256Hex(token) !== job.downloadTokenHash) {
    throw ApiError.forbidden('Invalid export download token', 'INVALID_EXPORT_TOKEN');
  }

  const fullPath = path.join(EXPORTS_DIR, job.storageKey);
  if (!fs.existsSync(fullPath)) {
    throw ApiError.notFound('Export file no longer exists', 'EXPORT_FILE_MISSING');
  }

  job.downloadedAt = new Date();
  await job.save();

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="bidflow-${job.type}-export.csv"`);
  fs.createReadStream(fullPath).pipe(res);
});

module.exports = {
  sanitizeCsvCell,
  listExports,
  createExport,
  downloadExport,
};
