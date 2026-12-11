const ImportBatch = require('../models/ImportBatch');
const ImportRow = require('../models/ImportRow');
const AutomationUsage = require('../models/AutomationUsage');
const { getAutomationSettings, getTierConfig } = require('../automation/ingestion.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const {
  generateCategoryCsvTemplate,
  createImportBatch,
  validateImportBatch,
  updateImportRow,
  processImportBatch,
  rollbackImportBatch,
  exportBatchErrorsCsv,
} = require('../automation/import.service');

const downloadCategoryTemplate = asyncHandler(async (req, res) => {
  const category = String(req.params.category || 'Other');
  const csv = await generateCategoryCsvTemplate(category);
  const safeName = category.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="bidflow-template-${safeName}.csv"`);
  res.status(200).send(csv);
});

const uploadImport = asyncHandler(async (req, res) => {
  const file = req.file;
  let source = req.body?.source;
  if (!source && file?.originalname) {
    source = file.originalname.toLowerCase().endsWith('.json') ? 'json' : 'csv';
  }
  source = source || (Array.isArray(req.body?.rows) ? 'json' : 'csv');

  let mapping = req.body?.mapping;
  if (typeof mapping === 'string') {
    try {
      mapping = JSON.parse(mapping);
    } catch {
      throw ApiError.badRequest('Invalid mapping JSON', undefined, 'INVALID_MAPPING');
    }
  }

  let options = req.body?.options;
  if (typeof options === 'string') {
    try {
      options = JSON.parse(options);
    } catch {
      throw ApiError.badRequest('Invalid options JSON', undefined, 'INVALID_OPTIONS');
    }
  }

  const result = await createImportBatch({
    seller: req.user,
    createdBy: req.user._id,
    source,
    buffer: file ? file.buffer : null,
    rows: !file ? req.body?.rows : null,
    mapping,
    options: options || {},
    idempotencyKey: req.headers['idempotency-key'] || req.body?.idempotencyKey || null,
  });

  res.status(result.idempotentReplay ? 200 : 201).json(result);
});

const listImports = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const [batches, total] = await Promise.all([
    ImportBatch.find({ sellerId: req.user._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ImportBatch.countDocuments({ sellerId: req.user._id }),
  ]);

  res.status(200).json({ batches, total, page, limit });
});

const getImportDetail = asyncHandler(async (req, res) => {
  const batch = await ImportBatch.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!batch) {
    throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');
  }
  res.status(200).json({ batch });
});

const listImportRows = asyncHandler(async (req, res) => {
  const batch = await ImportBatch.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!batch) {
    throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const filter = { batchId: batch._id };
  if (req.query.status) filter.status = req.query.status;

  const [rows, total] = await Promise.all([
    ImportRow.find(filter)
      .sort({ rowNumber: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ImportRow.countDocuments(filter),
  ]);

  res.status(200).json({ rows, total, page, limit });
});

const patchImportRow = asyncHandler(async (req, res) => {
  const result = await updateImportRow(
    req.params.id,
    req.params.rowId,
    req.user._id,
    req.body?.raw || req.body
  );
  res.status(200).json(result);
});

const revalidateImport = asyncHandler(async (req, res) => {
  const batch = await validateImportBatch(req.params.id, req.user._id, {
    mapping: req.body?.mapping,
    priceRules: req.body?.priceRules,
  });
  res.status(200).json({ batch });
});

const runImportProcess = asyncHandler(async (req, res) => {
  const io = req.app?.get('io') || null;
  const batch = await processImportBatch(req.params.id, req.user, { io, req });
  res.status(200).json({ batch });
});

const rollbackImport = asyncHandler(async (req, res) => {
  const result = await rollbackImportBatch(req.params.id, req.user._id, { req });
  res.status(200).json(result);
});

const downloadErrorsCsv = asyncHandler(async (req, res) => {
  const csv = await exportBatchErrorsCsv(req.params.id, req.user._id);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="import-${req.params.id}-errors.csv"`);
  res.status(200).send(csv);
});

const getAutomationStatus = asyncHandler(async (req, res) => {
  const settings = await getAutomationSettings();
  const tierConfig = getTierConfig(req.user, settings);
  const date = new Date().toISOString().slice(0, 10);
  const usageToday = (await AutomationUsage.findOne({ sellerId: req.user._id, date }).lean()) || {
    rowsSubmitted: 0,
    batchesSubmitted: 0,
    listingsCreated: 0,
    apiCalls: 0,
    aiAnalyses: 0,
    rejections: 0,
  };

  res.status(200).json({
    automationTier: req.user.automationTier || 0,
    isHouseAccount: Boolean(req.user.isHouseAccount),
    sellerStatus: req.user.sellerStatus,
    emailVerified: Boolean(req.user.emailVerified),
    automationPausedUntil: req.user.automationPausedUntil,
    automationPauseReason: req.user.automationPauseReason || '',
    automationStats: req.user.automationStats || {
      approvedAutomatedListings: 0,
      rejectedAutomatedListings: 0,
    },
    tierConfig,
    usageToday,
    settings: {
      enabled: settings?.automation?.enabled !== false,
      killSwitch: Boolean(settings?.automation?.killSwitch),
      killSwitchReason: settings?.automation?.killSwitchReason || '',
      maxBatchRowsHard: settings?.automation?.maxBatchRowsHard || 500,
      maxFileMB: settings?.automation?.maxFileMB || 5,
      allowAiEnrich: settings?.automation?.allowAiEnrich !== false,
    },
  });
});

module.exports = {
  getAutomationStatus,
  downloadCategoryTemplate,
  uploadImport,
  listImports,
  getImportDetail,
  listImportRows,
  patchImportRow,
  revalidateImport,
  runImportProcess,
  rollbackImport,
  downloadErrorsCsv,
};
