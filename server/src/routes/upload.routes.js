const express = require('express');
const multer = require('multer');
const { authenticate } = require('../middleware/auth');
const uploadController = require('../controllers/upload.controller');
const { MAX_IMAGE_BYTES } = require('../services/imageAsset.service');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 6 },
});

router.post('/sign', authenticate, uploadController.signUpload);
router.post('/images', authenticate, upload.array('images', 6), uploadController.uploadListingImages);
router.get('/images/:filename', uploadController.serveListingImage);

module.exports = router;
