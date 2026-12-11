const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const aiController = require('../controllers/ai.controller');

const router = express.Router();

const idParam = {
  params: z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid job ID'),
  }),
};

const analyzeSchema = {
  body: z
    .object({
      imageIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).min(1).max(12),
      hint: z.string().trim().max(200).optional().default(''),
      locale: z.string().trim().min(2).max(10).optional().default('en'),
    })
    .strict(),
};

const regenSchema = {
  params: idParam.params,
  body: z
    .object({
      field: z.enum(['title', 'description', 'tags']),
      tone: z.enum(['concise', 'detailed', 'friendly']).optional().default('concise'),
      currentDraft: z.record(z.string(), z.unknown()).optional(),
    })
    .strict(),
};

router.use(authenticate, requirePermission('ai:useListingAssist'));

router.get('/quota', aiController.getQuota);
router.get('/price-suggestion', aiController.getPriceSuggestion);
router.post('/listing-analysis', validate(analyzeSchema), aiController.startListingAnalysis);
router.get('/jobs/:id', validate(idParam), aiController.getJob);
router.post('/jobs/:id/cancel', validate(idParam), aiController.cancelJob);
router.post(
  '/listing-analysis/:id/regenerate-field',
  validate(regenSchema),
  aiController.regenerateField
);

module.exports = router;
