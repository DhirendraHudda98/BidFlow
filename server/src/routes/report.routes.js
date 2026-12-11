const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const reportController = require('../controllers/report.controller');
const { REPORT_REASONS } = require('../models/Report');

const router = express.Router();

const createReportSchema = {
  body: z
    .object({
      targetType: z.enum(['auction', 'user', 'bid']),
      targetId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid targetId'),
      reason: z.enum(REPORT_REASONS),
      description: z.string().trim().max(1000).optional(),
    })
    .strict(),
};

router.post('/', authenticate, validate(createReportSchema), reportController.createReport);

module.exports = router;
