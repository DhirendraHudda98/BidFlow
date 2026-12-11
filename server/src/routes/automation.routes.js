const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const controller = require('../controllers/automationImport.controller');
const scheduleController = require('../controllers/automationSchedule.controller');
const apiKeyController = require('../controllers/automationApiKeys.controller');
const { API_KEY_SCOPES } = require('../models/ApiKey');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const idParam = {
  params: z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid batch ID'),
  }),
};

const rowParam = {
  params: z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid batch ID'),
    rowId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid row ID'),
  }),
};

router.get('/status', authenticate, controller.getAutomationStatus);

router.use(authenticate, requirePermission('automation:import'));

router.get('/templates/:category/csv', controller.downloadCategoryTemplate);
router.post('/imports', upload.single('file'), controller.uploadImport);
router.get('/imports', controller.listImports);
router.get('/imports/:id', validate(idParam), controller.getImportDetail);
router.get('/imports/:id/rows', validate(idParam), controller.listImportRows);
router.patch('/imports/:id/rows/:rowId', validate(rowParam), controller.patchImportRow);
router.post('/imports/:id/validate', validate(idParam), controller.revalidateImport);
router.post('/imports/:id/process', validate(idParam), controller.runImportProcess);
router.post('/imports/:id/rollback', validate(idParam), controller.rollbackImport);
router.get('/imports/:id/errors.csv', validate(idParam), controller.downloadErrorsCsv);

const createScheduleSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(100),
      active: z.boolean().optional(),
      timezone: z.string().trim().min(1).max(60).optional(),
      strategy: z.enum(['per_day', 'fixed_times', 'weekly']).optional(),
      timesOfDay: z.array(z.string().regex(/^\d{2}:\d{2}$/)).min(1).max(10).optional(),
      daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
      perRun: z.number().int().min(1).max(50).optional(),
      queueOrder: z.enum(['fifo', 'random', 'by_priority']).optional(),
      durationHours: z.number().int().min(1).max(720).optional(),
      endSpreadMinutes: z.number().int().min(0).max(240).optional(),
    })
    .strict(),
};

const enqueueSchema = {
  params: idParam.params,
  body: z.object({ auctionIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).min(1).max(100) }).strict(),
};

router.get('/schedules', requirePermission('automation:schedule'), scheduleController.listSchedules);
router.post('/schedules', requirePermission('automation:schedule'), validate(createScheduleSchema), scheduleController.createSchedule);
router.patch('/schedules/:id', requirePermission('automation:schedule'), validate(idParam), scheduleController.updateSchedule);
router.get('/schedules/:id/queue', requirePermission('automation:schedule'), validate(idParam), scheduleController.listScheduleQueue);
router.post('/schedules/:id/enqueue', requirePermission('automation:schedule'), validate(enqueueSchema), scheduleController.enqueueDrafts);
router.post('/schedules/:id/reorder', requirePermission('automation:schedule'), validate(enqueueSchema), scheduleController.reorderQueue);
router.get('/schedules/:id/preview', requirePermission('automation:schedule'), validate(idParam), scheduleController.previewSchedule);
router.post('/schedules/:id/run-now', requirePermission('automation:schedule'), validate(idParam), scheduleController.triggerScheduleNow);

const createKeySchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(80),
      scopes: z.array(z.enum(API_KEY_SCOPES)).min(1),
      ipAllowlist: z.array(z.string().trim().max(45)).optional().default([]),
      rateLimitPerMin: z.number().int().min(1).max(600).optional().default(60),
      expiresAt: z.string().nullable().optional(),
    })
    .strict(),
};

router.get('/keys', requirePermission('automation:api'), apiKeyController.listApiKeys);
router.post('/keys', requirePermission('automation:api'), validate(createKeySchema), apiKeyController.createApiKey);
router.delete('/keys/:id', requirePermission('automation:api'), validate(idParam), apiKeyController.revokeApiKey);

router.get('/webhooks', requirePermission('automation:api'), apiKeyController.listWebhooks);
router.post('/webhooks', requirePermission('automation:api'), apiKeyController.createWebhook);
router.delete('/webhooks/:id', requirePermission('automation:api'), validate(idParam), apiKeyController.deleteWebhook);
router.post('/webhooks/:id/test', requirePermission('automation:api'), validate(idParam), apiKeyController.testWebhook);
router.get('/webhooks/:id/deliveries', requirePermission('automation:api'), validate(idParam), apiKeyController.listDeliveries);

module.exports = router;
