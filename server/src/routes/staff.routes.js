const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const staffController = require('../controllers/staff.controller');
const adminAiController = require('../controllers/adminAi.controller');
const adminAutomationController = require('../controllers/adminAutomation.controller');

const router = express.Router();

const idParam = {
  params: z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format'),
  }),
};

const docIdParam = {
  params: z.object({
    docId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid document ID'),
  }),
};

const listQuery = {
  query: z.object({
    status: z.enum(['pending', 'approved', 'rejected', 'needs_info', 'withdrawn']).optional(),
    assignedToMe: z.enum(['true', 'false']).optional(),
    country: z.string().trim().max(60).optional(),
    businessType: z.enum(['individual', 'business']).optional(),
    q: z.string().trim().max(120).optional(),
    sort: z.enum(['oldest', 'newest']).default('oldest'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};

const decisionSchema = {
  params: idParam.params,
  body: z
    .object({
      decision: z.enum(['approved', 'rejected', 'needs_info']),
      reason: z.string().trim().max(1000).optional(),
      requiredDocumentTypes: z
        .array(z.enum(['id_front', 'id_back', 'selfie', 'address_proof', 'business_doc']))
        .optional(),
      version: z.number().int().min(0),
    })
    .strict(),
};

const noteSchema = {
  params: idParam.params,
  body: z
    .object({
      note: z.string().trim().min(1).max(2000),
    })
    .strict(),
};

// Signed stream endpoint verifies short-lived HMAC signature directly
router.get('/documents/:docId/stream', validate(docIdParam), staffController.streamDocument);

router.use(authenticate, requirePermission('seller:review'));

const suspendSchema = {
  params: idParam.params,
  body: z
    .object({
      days: z.number().int().min(1).max(365).optional().default(7),
      permanent: z.boolean().optional().default(false),
      reason: z.string().trim().min(3).max(500),
    })
    .strict(),
};

const reasonOptionalSchema = {
  params: idParam.params,
  body: z.object({ reason: z.string().trim().max(500).optional() }).strict().optional(),
};

const hideSchema = {
  params: idParam.params,
  body: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
};

router.get('/applications', validate(listQuery), staffController.listApplications);
router.get('/applications/:id', validate(idParam), staffController.getApplicationDetail);
router.post('/applications/:id/claim', validate(idParam), staffController.claimApplication);
router.post('/applications/:id/decision', validate(decisionSchema), staffController.decideApplication);
router.post('/applications/:id/notes', validate(noteSchema), staffController.addNote);
router.get('/documents/:docId/signed-url', validate(docIdParam), staffController.getSignedDocumentUrl);

router.post('/sellers/:id/suspend', validate(suspendSchema), staffController.suspendSeller);
router.post('/sellers/:id/reinstate', validate(reasonOptionalSchema), staffController.reinstateSeller);
router.post('/auctions/:id/hide', validate(hideSchema), staffController.hideAuction);
router.post('/auctions/:id/unhide', validate(reasonOptionalSchema), staffController.unhideAuction);

const aiJobsQuery = {
  query: z.object({
    status: z.enum(['queued', 'running', 'succeeded', 'failed', 'blocked', 'cancelled']).optional(),
    userId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    provider: z.string().trim().max(40).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }),
};
router.get('/ai/usage', requirePermission('ai:viewUsage'), adminAiController.getAiUsage);
router.get('/ai/jobs', requirePermission('ai:viewUsage'), validate(aiJobsQuery), adminAiController.listAiJobs);

const decideHeldSchema = {
  body: z
    .object({
      auctionIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).min(1).max(100),
      decision: z.enum(['approve', 'reject']),
      reason: z.string().trim().min(3).max(300),
    })
    .strict(),
};
router.get('/automation/held', requirePermission('automation:review'), adminAutomationController.listHeldAutomation);
router.post('/automation/held/decide', requirePermission('automation:review'), validate(decideHeldSchema), adminAutomationController.decideHeldAutomation);
router.get('/automation/analytics', requirePermission('automation:review'), adminAutomationController.getAutomationAnalytics);

module.exports = router;
