const crypto = require('crypto');
const ImportBatch = require('../models/ImportBatch');
const ImportRow = require('../models/ImportRow');
const Auction = require('../models/Auction');
const AuditLog = require('../models/AuditLog');
const { getTemplateByCategory } = require('../services/categoryTemplate.service');
const ApiError = require('../utils/ApiError');
const {
  escapeCsvCell,
  parseCsvRecords,
  parseJsonRecords,
  detectColumnMapping,
  applyColumnMapping,
} = require('./importParser');
const {
  getAutomationSettings,
  checkAutomationEligibility,
  reserveDailyQuota,
  releaseDailyQuota,
  normalizeAndValidateItem,
  ingestListing,
} = require('./ingestion.service');

async function generateCategoryCsvTemplate(categoryName) {
  const template = await getTemplateByCategory(categoryName).catch(() => null);
  const cat = template ? template.categoryName : categoryName || 'Other';
  const attrHeaders = (template?.attributes || []).map((a) => `attr_${a.key}`);

  const baseHeaders = [
    'externalId',
    'title',
    'description',
    'category',
    'condition',
    'startPrice',
    'reservePrice',
    'minIncrement',
    'durationHours',
    'images',
    'tags',
  ];
  const headers = [...baseHeaders, ...attrHeaders];

  const exampleAttrValues = (template?.attributes || []).map((a) => {
    if (a.type === 'enum' && a.options?.length) return a.options[0];
    if (a.type === 'number') return '10';
    if (a.type === 'boolean') return 'true';
    return `Sample ${a.label || a.key}`;
  });

  const exampleRow = [
    'SKU-001',
    `Sample ${cat} Listing`,
    `Clean ${cat} item with clear photos and accurate description.`,
    cat,
    template?.conditionScale?.[1] || 'good',
    '100',
    '150',
    '5',
    '72',
    'https://example.com/photo1.jpg|https://example.com/photo2.jpg',
    `${cat.toLowerCase()},featured`,
    ...exampleAttrValues,
  ];

  return [
    headers.map(escapeCsvCell).join(','),
    exampleRow.map(escapeCsvCell).join(','),
  ].join('\n');
}

function summarizeRowStatuses(rows) {
  const stats = {
    total: rows.length,
    valid: 0,
    invalid: 0,
    warnings: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
  };
  for (const r of rows) {
    if (r.status === 'valid') stats.valid += 1;
    if (r.status === 'invalid') stats.invalid += 1;
    if (r.status === 'created' || r.status === 'held_for_review') stats.created += 1;
    if (r.status === 'updated') stats.updated += 1;
    if (r.status === 'duplicate_skipped') stats.skipped += 1;
    if (r.status === 'failed') stats.failed += 1;
    if (Array.isArray(r.warnings) && r.warnings.length > 0) stats.warnings += 1;
  }
  return stats;
}

async function validateSingleRow(row, mapping, priceRules) {
  const mapped = applyColumnMapping(row.raw, mapping);
  const externalId = String(mapped.externalId || `ROW-${row.rowNumber}`).trim();
  mapped.externalId = externalId;

  try {
    const { normalized, warnings } = await normalizeAndValidateItem(mapped, { priceRules });
    return {
      externalId: normalized.externalId,
      normalized,
      errors: [],
      warnings,
      status: 'valid',
    };
  } catch (err) {
    const errors = [];
    if (err.name === 'ZodError' && Array.isArray(err.issues)) {
      for (const issue of err.issues) {
        errors.push({
          code: 'VALIDATION_ERROR',
          field: issue.path.join('.') || 'row',
          message: issue.message,
        });
      }
    } else {
      errors.push({
        code: err.code || 'VALIDATION_ERROR',
        field: 'row',
        message: err.message || 'Invalid row',
      });
    }
    return {
      externalId,
      normalized: null,
      errors,
      warnings: [],
      status: 'invalid',
    };
  }
}

async function validateImportBatch(batchId, sellerId, { mapping, priceRules } = {}) {
  const batch = await ImportBatch.findOne({ _id: batchId, sellerId });
  if (!batch) {
    throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');
  }

  if (mapping) batch.mapping = mapping;
  if (priceRules) batch.options.priceRules = priceRules;
  batch.status = 'validating';
  await batch.save();

  const rows = await ImportRow.find({ batchId: batch._id }).sort({ rowNumber: 1 });
  for (const row of rows) {
    const res = await validateSingleRow(row, batch.mapping || {}, batch.options?.priceRules || {});
    row.externalId = res.externalId;
    row.normalized = res.normalized;
    row.errors = res.errors;
    row.warnings = res.warnings;
    row.status = res.status;
    await row.save();
  }

  batch.stats = summarizeRowStatuses(rows);
  batch.status = 'validated';
  await batch.save();

  return batch;
}

async function createImportBatch({
  seller,
  createdBy,
  source = 'csv',
  buffer = null,
  rows: rawRowsInput = null,
  mapping: userMapping = null,
  options = {},
  idempotencyKey = null,
}) {
  if (idempotencyKey) {
    const existing = await ImportBatch.findOne({ sellerId: seller._id, idempotencyKey }).lean();
    if (existing) {
      return { batch: existing, idempotentReplay: true };
    }
  }

  const settings = await getAutomationSettings();
  const maxHard = settings?.automation?.maxBatchRowsHard || 500;

  let headers = [];
  let parsedRows = [];
  let fileHash = '';

  if (buffer) {
    fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
    const text = buffer.toString('utf8');
    if (source === 'json') {
      ({ headers, rows: parsedRows } = parseJsonRecords(text, { maxRows: maxHard }));
    } else {
      ({ headers, rows: parsedRows } = parseCsvRecords(text, { maxRows: maxHard }));
    }
  } else if (Array.isArray(rawRowsInput)) {
    if (rawRowsInput.length > maxHard) {
      throw ApiError.badRequest(`Import exceeds hard limit of ${maxHard} rows`, undefined, 'ROW_LIMIT_EXCEEDED');
    }
    parsedRows = rawRowsInput;
    const hSet = new Set();
    parsedRows.forEach((r) => Object.keys(r || {}).forEach((k) => hSet.add(k)));
    headers = Array.from(hSet);
  } else {
    throw ApiError.badRequest('Either a file or JSON rows array is required', undefined, 'MISSING_IMPORT_DATA');
  }

  if (parsedRows.length === 0) {
    throw ApiError.badRequest('Import contains zero rows', undefined, 'EMPTY_IMPORT');
  }

  checkAutomationEligibility({
    seller,
    entryPoint: 'import',
    mode: options.mode || 'draft',
    rowCount: parsedRows.length,
    settings,
  });

  const detected = detectColumnMapping(headers);
  const finalMapping = { ...detected.mapping, ...(userMapping || {}) };

  const batch = await ImportBatch.create({
    sellerId: seller._id,
    createdBy: createdBy || seller._id,
    source,
    status: 'uploaded',
    fileHash,
    mapping: finalMapping,
    options: {
      mode: options.mode || 'draft',
      schedule: options.schedule || {},
      priceRules: options.priceRules || {},
      aiEnrich: Boolean(options.aiEnrich),
      duplicatePolicy: options.duplicatePolicy || 'update',
    },
    stats: { total: parsedRows.length },
    idempotencyKey: idempotencyKey || undefined,
  });

  await ImportRow.insertMany(
    parsedRows.map((raw, idx) => ({
      batchId: batch._id,
      sellerId: seller._id,
      rowNumber: idx + 1,
      raw,
      status: 'pending',
    }))
  );

  const validated = await validateImportBatch(batch._id, seller._id);
  return {
    batch: validated,
    headers,
    mappingConfidence: detected.confidence,
    idempotentReplay: false,
  };
}

async function updateImportRow(batchId, rowId, sellerId, rawUpdates) {
  const batch = await ImportBatch.findOne({ _id: batchId, sellerId });
  if (!batch) throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');

  const row = await ImportRow.findOne({ _id: rowId, batchId: batch._id, sellerId });
  if (!row) throw ApiError.notFound('Import row not found', 'ROW_NOT_FOUND');

  row.raw = { ...(row.raw || {}), ...(rawUpdates || {}) };
  const res = await validateSingleRow(row, batch.mapping || {}, batch.options?.priceRules || {});
  row.externalId = res.externalId;
  row.normalized = res.normalized;
  row.errors = res.errors;
  row.warnings = res.warnings;
  row.status = res.status;
  await row.save();

  const allRows = await ImportRow.find({ batchId: batch._id }).select('status warnings').lean();
  batch.stats = summarizeRowStatuses(allRows);
  await batch.save();

  return { row, stats: batch.stats };
}

async function processImportBatch(batchId, seller, { io = null, chunkSize = 25, req = null } = {}) {
  const batch = await ImportBatch.findOne({ _id: batchId, sellerId: seller._id });
  if (!batch) throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');
  if (['processing', 'completed', 'rolled_back'].includes(batch.status)) {
    throw ApiError.conflict(`Batch is already ${batch.status}`, 'INVALID_BATCH_STATUS');
  }

  const validRows = await ImportRow.find({ batchId: batch._id, status: 'valid' }).sort({ rowNumber: 1 });
  const settings = await getAutomationSettings();
  const tierCfg = checkAutomationEligibility({
    seller,
    entryPoint: 'import',
    mode: batch.options?.mode || 'draft',
    rowCount: validRows.length,
    settings,
  });

  if (validRows.length > 0) {
    await reserveDailyQuota(seller._id.toString(), validRows.length, tierCfg.dailyRowsQuota);
  }

  batch.status = 'processing';
  await batch.save();

  let failedInRun = 0;
  for (let i = 0; i < validRows.length; i += chunkSize) {
    const chunk = validRows.slice(i, i + chunkSize);
    for (const row of chunk) {
      try {
        const res = await ingestListing({
          seller,
          rawItem: row.normalized,
          entryPoint: 'import',
          mode: batch.options?.mode || 'draft',
          duplicatePolicy: batch.options?.duplicatePolicy || 'update',
          priceRules: batch.options?.priceRules || {},
          aiEnrich: Boolean(batch.options?.aiEnrich),
          importBatchId: batch._id,
          idempotencyKey: batch.idempotencyKey || batch._id.toString(),
          skipEligibility: true,
        });

        row.auctionId = res.auction?._id || null;
        if (res.action === 'skipped') {
          row.status = 'duplicate_skipped';
        } else if (res.action === 'updated') {
          row.status = 'updated';
        } else if (res.held) {
          row.status = 'held_for_review';
        } else {
          row.status = 'created';
        }
        await row.save();
      } catch (err) {
        failedInRun += 1;
        row.status = 'failed';
        row.errors = [
          {
            code: err.code || 'INGEST_FAILED',
            field: 'row',
            message: err.message || 'Failed to ingest row',
          },
        ];
        await row.save();
      }
    }

    if (io) {
      io.to(`user:${seller._id.toString()}`).emit('automation:batch:progress', {
        batchId: batch._id.toString(),
        processed: Math.min(validRows.length, i + chunk.length),
        total: validRows.length,
      });
    }
  }

  if (failedInRun > 0) {
    await releaseDailyQuota(seller._id.toString(), failedInRun);
  }

  const allRows = await ImportRow.find({ batchId: batch._id }).select('status warnings').lean();
  batch.stats = summarizeRowStatuses(allRows);
  batch.completedAt = new Date();
  if (batch.stats.created + batch.stats.updated === 0 && batch.stats.failed + batch.stats.invalid > 0) {
    batch.status = 'failed';
  } else if (batch.stats.failed + batch.stats.invalid > 0) {
    batch.status = 'partially_completed';
  } else {
    batch.status = 'completed';
  }
  await batch.save();

  await AuditLog.create({
    actorId: seller._id,
    actorRole: seller.role || 'user',
    action: 'automation.batch_completed',
    targetType: 'import_batch',
    targetId: batch._id.toString(),
    after: batch.stats,
    ip: req?.ip || '',
    userAgent: req?.get?.('user-agent') || '',
  });

  return batch;
}

async function rollbackImportBatch(batchId, sellerId, { req = null } = {}) {
  const batch = await ImportBatch.findOne({ _id: batchId, sellerId });
  if (!batch) throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');
  if (batch.status === 'rolled_back') {
    throw ApiError.conflict('Batch is already rolled back', 'ALREADY_ROLLED_BACK');
  }
  if (!batch.completedAt) {
    throw ApiError.badRequest('Batch has not completed yet', undefined, 'BATCH_NOT_COMPLETED');
  }

  const settings = await getAutomationSettings();
  const windowHours = settings?.automation?.rollbackWindowHours ?? 24;
  const ageMs = Date.now() - new Date(batch.completedAt).getTime();
  if (ageMs > windowHours * 60 * 60 * 1000) {
    throw ApiError.badRequest(
      `Rollback window (${windowHours}h) has expired`,
      undefined,
      'ROLLBACK_WINDOW_EXPIRED'
    );
  }

  const auctions = await Auction.find({ importBatchId: batch._id, sellerId });
  let rolledBackCount = 0;
  let skippedWithBids = 0;

  for (const a of auctions) {
    if (a.status === 'live' && (a.bidCount || 0) > 0) {
      skippedWithBids += 1;
      continue;
    }
    a.status = 'cancelled';
    a.voidedByCancel = true;
    await a.save();
    rolledBackCount += 1;
  }

  await ImportRow.updateMany(
    { batchId: batch._id, status: { $in: ['created', 'updated', 'held_for_review'] } },
    { $set: { status: 'rolled_back' } }
  );

  batch.status = 'rolled_back';
  batch.rolledBackAt = new Date();
  await batch.save();

  await AuditLog.create({
    actorId: sellerId,
    actorRole: 'user',
    action: 'automation.batch_rolled_back',
    targetType: 'import_batch',
    targetId: batch._id.toString(),
    after: { rolledBackCount, skippedWithBids },
    ip: req?.ip || '',
    userAgent: req?.get?.('user-agent') || '',
  });

  return { batch, rolledBackCount, skippedWithBids };
}

async function exportBatchErrorsCsv(batchId, sellerId) {
  const batch = await ImportBatch.findOne({ _id: batchId, sellerId }).lean();
  if (!batch) throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');

  const rows = await ImportRow.find({
    batchId: batch._id,
    status: { $in: ['invalid', 'failed'] },
  })
    .sort({ rowNumber: 1 })
    .lean();

  const header = ['rowNumber', 'externalId', 'status', 'errors', 'warnings'];
  const lines = [header.map(escapeCsvCell).join(',')];

  for (const r of rows) {
    const errText = (r.errors || []).map((e) => `${e.field}: ${e.message}`).join('; ');
    const warnText = (r.warnings || []).map((w) => `${w.field}: ${w.message}`).join('; ');
    lines.push(
      [r.rowNumber, r.externalId || '', r.status, errText, warnText].map(escapeCsvCell).join(',')
    );
  }

  return lines.join('\n');
}

module.exports = {
  generateCategoryCsvTemplate,
  createImportBatch,
  validateImportBatch,
  updateImportRow,
  processImportBatch,
  rollbackImportBatch,
  exportBatchErrorsCsv,
};
