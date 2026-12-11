const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const auctionService = require('../services/auction.service');
const { can } = require('../auth/permissions');

const list = asyncHandler(async (req, res) => {
  const result = await auctionService.listAuctions(req.query);
  res.status(200).json(result);
});

const getById = asyncHandler(async (req, res) => {
  const result = await auctionService.getAuctionDetail(req.params.id);
  res.status(200).json(result);
});

const create = asyncHandler(async (req, res) => {
  const isDraft = Boolean(req.body.isDraft);
  const needed = isDraft ? 'listing:draft' : 'listing:publish';
  if (!can(req.user, needed)) {
    throw ApiError.forbidden(
      isDraft
        ? 'Only seller accounts can create drafts'
        : 'Verified seller approval and verified email required to publish',
      'PERMISSION_DENIED'
    );
  }
  const auction = await auctionService.createAuction(
    req.user._id,
    req.body,
    req.user.sellerProfile?.displayName || req.user.name
  );
  res.status(201).json({ auction });
});

const publish = asyncHandler(async (req, res) => {
  const auction = await auctionService.publishAuction(req.params.id, req.user._id);
  res.status(200).json({ auction });
});

const update = asyncHandler(async (req, res) => {
  const auction = await auctionService.updateAuction(req.params.id, req.user._id, req.body);
  res.status(200).json({ auction });
});

const remove = asyncHandler(async (req, res) => {
  const auction = await auctionService.cancelAuction(req.params.id, req.user._id, false);
  res.status(200).json({ auction });
});

const getBids = asyncHandler(async (req, res) => {
  const result = await auctionService.getAuctionBids(req.params.id, req.query);
  res.status(200).json(result);
});

const getMyAuctions = asyncHandler(async (req, res) => {
  const result = await auctionService.getMyAuctions(req.user._id, req.query);
  res.status(200).json(result);
});

const getMyBids = asyncHandler(async (req, res) => {
  const result = await auctionService.getMyBids(req.user._id, req.query);
  res.status(200).json(result);
});

module.exports = {
  list,
  getById,
  create,
  publish,
  update,
  remove,
  getBids,
  getMyAuctions,
  getMyBids,
};
