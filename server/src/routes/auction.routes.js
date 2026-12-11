const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const auctionController = require('../controllers/auction.controller');
const bidController = require('../controllers/bid.controller');

const router = express.Router();

const objectIdParam = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format'),
});

const listSchema = {
  query: z.object({
    status: z.enum(['scheduled', 'live', 'ended', 'cancelled']).optional(),
    category: z.string().trim().max(60).optional(),
    q: z.string().trim().max(120).optional(),
    sort: z.enum(['endingSoon', 'newest', 'priceAsc', 'priceDesc']).default('endingSoon'),
    chip: z.enum(['all', 'ending1h', 'official', 'charity']).optional(),
    maxPrice: z.coerce.number().positive().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  }),
};

const createSchema = {
  body: z.object({
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().min(10).max(5000),
    category: z.string().trim().min(2).max(60),
    images: z.array(z.string().trim().min(1).max(500)).max(8).optional().default([]),
    attributes: z.record(z.string(), z.unknown()).optional().default({}),
    condition: z.string().trim().max(40).optional().default(''),
    tags: z.array(z.string().trim().max(40)).max(15).optional().default([]),
    imageHashes: z.array(z.string().trim().max(64)).max(8).optional().default([]),
    aiAssist: z
      .object({
        jobId: z.string().regex(/^[0-9a-fA-F]{24}$/),
      })
      .strict()
      .optional(),
    sellerAccuracyConfirmed: z.boolean().optional().default(false),
    startPrice: z.number().positive().multipleOf(0.01),
    minIncrement: z.number().positive().multipleOf(0.01).optional().default(1),
    reservePrice: z.number().nonnegative().multipleOf(0.01).nullable().optional(),
    startsAt: z.string().datetime({ offset: true }).or(z.string().min(1)),
    endsAt: z.string().datetime({ offset: true }).or(z.string().min(1)),
    isDraft: z.boolean().optional().default(false),
  }),
};

const updateSchema = {
  params: objectIdParam,
  body: z
    .object({
      title: z.string().trim().min(3).max(140).optional(),
      description: z.string().trim().min(10).max(5000).optional(),
      category: z.string().trim().min(2).max(60).optional(),
      images: z.array(z.string().trim().min(1).max(500)).max(8).optional(),
      attributes: z.record(z.string(), z.unknown()).optional(),
      condition: z.string().trim().max(40).optional(),
      tags: z.array(z.string().trim().max(40)).max(15).optional(),
      startPrice: z.number().positive().multipleOf(0.01).optional(),
      minIncrement: z.number().positive().multipleOf(0.01).optional(),
      reservePrice: z.number().nonnegative().multipleOf(0.01).nullable().optional(),
      startsAt: z.string().min(1).optional(),
      endsAt: z.string().min(1).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided',
    }),
};

const bidsQuerySchema = {
  params: objectIdParam,
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
};

const createBidSchema = {
  params: objectIdParam,
  body: z.object({
    amount: z.number().finite().positive().max(10_000_000),
    maxBid: z.number().finite().positive().max(10_000_000).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  }),
};

router.get('/', validate(listSchema), auctionController.list);
router.get('/:id', validate({ params: objectIdParam }), auctionController.getById);
router.post('/', authenticate, validate(createSchema), auctionController.create);
router.post(
  '/:id/publish',
  authenticate,
  requirePermission('listing:publish'),
  validate({ params: objectIdParam }),
  auctionController.publish
);
router.patch('/:id', authenticate, validate(updateSchema), auctionController.update);
router.delete('/:id', authenticate, validate({ params: objectIdParam }), auctionController.remove);
router.get('/:id/bids', validate(bidsQuerySchema), auctionController.getBids);
router.post('/:id/bids', authenticate, validate(createBidSchema), bidController.createBid);

module.exports = router;
