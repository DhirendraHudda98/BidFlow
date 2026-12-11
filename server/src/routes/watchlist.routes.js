const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const watchlistController = require('../controllers/watchlist.controller');

const router = express.Router();

const auctionIdParam = {
  params: z.object({
    auctionId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid auctionId format'),
  }),
};

const listQuery = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  }),
};

router.get('/', authenticate, validate(listQuery), watchlistController.list);
router.post('/:auctionId', authenticate, validate(auctionIdParam), watchlistController.add);
router.delete('/:auctionId', authenticate, validate(auctionIdParam), watchlistController.remove);

module.exports = router;
