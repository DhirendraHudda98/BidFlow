const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const notificationController = require('../controllers/notification.controller');

const router = express.Router();

const listQuery = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};

const markReadSchema = {
  body: z
    .object({
      notificationIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).optional(),
    })
    .optional(),
};

router.get('/', authenticate, validate(listQuery), notificationController.list);
router.patch('/read', authenticate, validate(markReadSchema), notificationController.markRead);

module.exports = router;
