const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { IMAGES_DIR, processAndSaveImage } = require('../services/imageAsset.service');

const signUpload = asyncHandler(async (_req, res) => {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw new ApiError(
      503,
      'CLOUDINARY_NOT_CONFIGURED',
      'Cloudinary credentials are not configured on the server'
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = 'bidflow';
  const paramsToSign = `folder=${folder}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
  const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

  res.status(200).json({
    signature,
    timestamp,
    folder,
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
  });
});

const uploadListingImages = asyncHandler(async (req, res) => {
  const files = Array.isArray(req.files) ? req.files : req.file ? [req.file] : [];
  if (files.length === 0) {
    throw ApiError.badRequest('At least one image file is required', undefined, 'MISSING_FILE');
  }
  const assets = [];
  for (const file of files) {
    const asset = await processAndSaveImage({
      buffer: file.buffer,
      userId: req.user._id,
    });
    assets.push(asset);
  }
  res.status(201).json({ assets });
});

const serveListingImage = asyncHandler(async (req, res) => {
  const { filename } = req.params;
  if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) {
    throw ApiError.notFound('Image not found');
  }
  const fullPath = path.join(IMAGES_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    throw ApiError.notFound('Image not found');
  }
  const ext = path.extname(filename).slice(1);
  res.setHeader('Content-Type', ext === 'jpg' ? 'image/jpeg' : `image/${ext}`);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(fullPath).pipe(res);
});

module.exports = {
  signUpload,
  uploadListingImages,
  serveListingImage,
};
