const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { listTemplates, getTemplateByCategory } = require('../services/categoryTemplate.service');

const router = express.Router();

router.get(
  '/templates',
  asyncHandler(async (_req, res) => {
    const items = await listTemplates();
    res.status(200).json({ items });
  })
);

router.get(
  '/:id/template',
  asyncHandler(async (req, res) => {
    const template = await getTemplateByCategory(req.params.id);
    res.status(200).json({ template });
  })
);

module.exports = router;
