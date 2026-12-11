const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, optionalAuth } = require('../middleware/auth');
const { sellerApplyLimiter } = require('../middleware/rateLimit');
const auctionController = require('../controllers/auction.controller');
const authController = require('../controllers/auth.controller');
const sellerController = require('../controllers/seller.controller');
const settingsController = require('../controllers/settings.controller');
const securityController = require('../controllers/security.controller');
const dataAccountController = require('../controllers/dataAccount.controller');
const { MAX_FILE_SIZE } = require('../services/document.service');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

const paginationQuery = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  }),
};

const sellerProfileSchema = {
  body: z
    .object({
      displayName: z.string().trim().min(2).max(80),
      bio: z.string().trim().max(600).optional().default(''),
      phone: z.string().trim().min(5).max(30),
      country: z.string().trim().min(2).max(60),
      businessType: z.enum(['individual', 'business']).default('individual'),
      businessName: z.string().trim().max(120).optional().default(''),
      taxId: z.string().trim().max(60).optional().default(''),
      payoutPlaceholder: z.string().trim().max(120).optional().default(''),
    })
    .strict(),
};

const docUploadSchema = {
  body: z
    .object({
      type: z.enum(['id_front', 'id_back', 'selfie', 'address_proof', 'business_doc']),
    })
    .strict(),
};

const idParam = {
  params: z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid document ID'),
  }),
};

router.get('/auctions', authenticate, validate(paginationQuery), auctionController.getMyAuctions);
router.get('/bids', authenticate, validate(paginationQuery), auctionController.getMyBids);
router.post('/become-seller', authenticate, authController.becomeSeller);

router.get('/seller-profile', authenticate, sellerController.getSellerProfile);
router.put(
  '/seller-profile',
  authenticate,
  validate(sellerProfileSchema),
  sellerController.updateSellerProfile
);

router.get('/seller-application', authenticate, sellerController.getSellerApplication);
router.post(
  '/seller-application',
  authenticate,
  sellerApplyLimiter,
  sellerController.submitApplication
);
router.post(
  '/seller-application/withdraw',
  authenticate,
  sellerController.withdrawApplication
);
router.post(
  '/seller-application/documents',
  authenticate,
  upload.single('file'),
  validate(docUploadSchema),
  sellerController.uploadDocument
);
router.delete(
  '/seller-application/documents/:id',
  authenticate,
  validate(idParam),
  sellerController.deleteDocument
);

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

const profilePatchSchema = {
  body: z
    .object({
      name: z.string().trim().min(2).max(60).optional(),
      bio: z.string().trim().max(280).optional(),
      location: z.string().trim().max(80).optional(),
      avatarUrl: z.string().trim().max(500).optional(),
    })
    .strict(),
};

const reauthSchema = {
  body: z
    .object({
      password: z.string().min(1).max(128).optional(),
      totpCode: z.string().trim().min(6).max(16).optional(),
    })
    .strict()
    .refine((d) => Boolean(d.password || d.totpCode), {
      message: 'Password or 2FA code is required',
    }),
};

const passwordChangeSchema = {
  body: z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(8).max(128),
    })
    .strict(),
};

const emailChangeRequestSchema = {
  body: z
    .object({
      newEmail: z.string().trim().email().max(120),
      currentPassword: z.string().min(1).max(128).optional(),
      totpCode: z.string().trim().min(6).max(16).optional(),
    })
    .strict(),
};

const tokenBodySchema = {
  body: z
    .object({
      token: z.string().trim().min(16).max(256),
    })
    .strict(),
};

const emptyOrReauthSchema = {
  body: z
    .object({
      currentPassword: z.string().min(1).max(128).optional(),
      totpCode: z.string().trim().min(6).max(16).optional(),
    })
    .strict(),
};

const enable2FASchema = {
  body: z
    .object({
      totpCode: z.string().trim().min(6).max(16),
    })
    .strict(),
};

const disable2FASchema = {
  body: z
    .object({
      totpCode: z.string().trim().min(6).max(16),
      currentPassword: z.string().min(1).max(128).optional(),
    })
    .strict(),
};

router.get('/settings', authenticate, settingsController.getSettings);
router.patch('/settings/:section', authenticate, settingsController.patchSection);

router.patch('/profile', authenticate, validate(profilePatchSchema), securityController.updateProfile);
router.post('/avatar', authenticate, avatarUpload.single('avatar'), securityController.uploadAvatar);
router.get('/avatars/:filename', securityController.serveAvatar);

router.post('/reauth', authenticate, validate(reauthSchema), securityController.reauth);
router.post('/password', authenticate, validate(passwordChangeSchema), securityController.changePassword);

router.post('/email/change', authenticate, validate(emailChangeRequestSchema), securityController.requestEmailChange);
router.post('/email/confirm', optionalAuth, validate(tokenBodySchema), securityController.confirmEmailChange);
router.post('/email/cancel', optionalAuth, validate(tokenBodySchema), securityController.cancelEmailChange);

router.get('/sessions', authenticate, securityController.listSessions);
router.delete('/sessions/:id', authenticate, validate(idParam), securityController.revokeSession);
router.post('/sessions/revoke-others', authenticate, validate(emptyOrReauthSchema), securityController.revokeOtherSessions);

const deleteAccountSchema = {
  body: z
    .object({
      confirm: z.string().trim(),
      currentPassword: z.string().min(1).max(128).optional(),
      totpCode: z.string().trim().min(6).max(16).optional(),
    })
    .strict(),
};

router.post('/2fa/setup', authenticate, validate(emptyOrReauthSchema), securityController.setup2FA);
router.post('/2fa/enable', authenticate, validate(enable2FASchema), securityController.enable2FA);
router.post('/2fa/disable', authenticate, validate(disable2FASchema), securityController.disable2FA);

router.post('/data-export', authenticate, dataAccountController.exportMyData);
router.post('/account/delete', authenticate, validate(deleteAccountSchema), dataAccountController.scheduleAccountDeletion);
router.post('/account/cancel-deletion', authenticate, dataAccountController.cancelAccountDeletion);

module.exports = router;
