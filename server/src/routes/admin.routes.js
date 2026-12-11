const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const { staffLimiter } = require('../middleware/rateLimit');
const {
  enforceAdminIpAllowlist,
  enforceStaffSession,
  requireReauth,
  requireReason,
} = require('../middleware/adminSecurity');
const adminController = require('../controllers/admin.controller');
const adminFoundationController = require('../controllers/adminFoundation.controller');
const adminOverviewController = require('../controllers/adminOverview.controller');
const adminAuctionsController = require('../controllers/adminAuctions.controller');
const adminUsersController = require('../controllers/adminUsers.controller');
const adminReportsController = require('../controllers/adminReports.controller');
const adminRiskController = require('../controllers/adminRisk.controller');
const adminStaffController = require('../controllers/adminStaff.controller');
const adminContentController = require('../controllers/adminContent.controller');
const adminAnnouncementsController = require('../controllers/adminAnnouncements.controller');
const adminSystemController = require('../controllers/adminSystem.controller');
const adminAuditController = require('../controllers/adminAudit.controller');
const adminExportsController = require('../controllers/adminExports.controller');
const platformSettingsController = require('../controllers/platformSettings.controller');
const adminAiController = require('../controllers/adminAi.controller');
const adminAutomationController = require('../controllers/adminAutomation.controller');

const router = express.Router();

const auditQuery = {
  query: z.object({
    action: z.string().trim().max(80).optional(),
    targetType: z.string().trim().max(60).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(25),
  }),
};

const idParam = {
  params: z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format'),
  }),
};

const banSchema = {
  params: idParam.params,
  body: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
};

const inviteStaffSchema = {
  body: z
    .object({
      email: z.string().trim().email().toLowerCase(),
      name: z.string().trim().min(2).max(80).optional(),
      role: z.enum(['moderator', 'admin']),
    })
    .strict(),
};

const roleSchema = {
  params: idParam.params,
  body: z.object({ role: z.enum(['user', 'moderator', 'admin']) }).strict(),
};

router.use(
  enforceAdminIpAllowlist,
  staffLimiter,
  authenticate,
  enforceStaffSession,
  requirePermission('admin:overview')
);

router.get('/me', adminFoundationController.getAdminMe);
router.get('/overview', adminOverviewController.getOverview);
router.get('/trends', adminOverviewController.getTrends);
router.post('/stats/rebuild', requirePermission('system:control'), adminOverviewController.rebuildStats);

router.get('/approvals', requirePermission('staff:manage'), adminFoundationController.listApprovals);
router.post(
  '/approvals',
  requirePermission('staff:manage'),
  requireReauth,
  requireReason(3),
  adminFoundationController.createApproval
);
router.post(
  '/approvals/:id/decide',
  validate(idParam),
  requirePermission('staff:manage'),
  requireReauth,
  adminFoundationController.decideApproval
);

router.get('/auctions', requirePermission('auction:hide'), adminAuctionsController.listAdminAuctions);
router.post('/auctions/bulk', requirePermission('auction:hide'), requireReason(3), adminAuctionsController.bulkModerateAdminAuctions);
router.get('/auctions/:id', validate(idParam), requirePermission('auction:hide'), adminAuctionsController.getAdminAuctionDetail);
router.post('/auctions/:id/moderate', validate(idParam), requirePermission('auction:hide'), requireReason(3), adminAuctionsController.moderateAdminAuction);
router.post('/auctions/:id/extend', validate(idParam), requirePermission('auction:extend'), requireReason(3), adminAuctionsController.extendAdminAuction);
router.post('/auctions/:id/force-cancel', validate(idParam), requirePermission('auction:forceCancel'), requireReauth, requireReason(3), adminAuctionsController.forceCancelAdminAuction);
router.post('/auctions/:id/feature', validate(idParam), requirePermission('content:manage'), adminAuctionsController.toggleFeatureAdminAuction);
router.patch('/auctions/:id/cancel', requirePermission('auction:forceCancel'), validate(idParam), adminController.cancelAuction);

router.get('/users', requirePermission('user:view'), adminUsersController.listAdminUsers);
router.get('/users/:id', validate(idParam), requirePermission('user:view'), adminUsersController.getAdminUserDetail);
router.post('/users/:id/notes', validate(idParam), requirePermission('user:note'), adminUsersController.addUserNote);
router.delete('/users/:id/notes/:noteId', requirePermission('staff:manage'), adminUsersController.deleteUserNote);
router.post('/users/:id/ban-secure', validate(idParam), requirePermission('user:ban'), requireReauth, requireReason(3), adminUsersController.banUserSecure);
router.post('/users/:id/unban-secure', validate(idParam), requirePermission('user:ban'), requireReauth, requireReason(3), adminUsersController.unbanUserSecure);
router.post('/users/:id/force-password-reset', validate(idParam), requirePermission('user:ban'), requireReauth, requireReason(3), adminUsersController.forcePasswordReset);
router.post('/users/:id/ban', requirePermission('user:ban'), validate(banSchema), adminController.banUser);
router.post('/users/:id/unban', requirePermission('user:ban'), validate(idParam), adminController.unbanUser);
router.patch('/users/:id/role', requirePermission('role:assign'), validate(roleSchema), adminController.assignRole);

router.get('/staff', requirePermission('staff:manage'), adminController.listStaff);
router.post('/staff', requirePermission('staff:manage'), validate(inviteStaffSchema), adminController.inviteStaff);
router.get('/staff/overview', requirePermission('staff:manage'), adminStaffController.getStaffOverview);
router.post('/staff/invites', requirePermission('staff:manage'), requireReauth, adminStaffController.createStaffInvite);
router.delete('/staff/invites/:id', validate(idParam), requirePermission('staff:manage'), adminStaffController.revokeStaffInvite);
router.patch('/staff/:id/permissions', validate(idParam), requirePermission('staff:manage'), requireReauth, adminStaffController.updateStaffPermissions);
router.post('/staff/:id/deactivate', validate(idParam), requirePermission('staff:manage'), requireReauth, requireReason(3), adminStaffController.deactivateStaff);

router.get('/categories', requirePermission('category:manage'), adminContentController.listCategories);
router.post('/categories', requirePermission('category:manage'), adminContentController.createCategory);
router.post('/categories/reorder', requirePermission('category:manage'), adminContentController.reorderCategories);
router.patch('/categories/:id', validate(idParam), requirePermission('category:manage'), adminContentController.updateCategory);
router.delete('/categories/:id', validate(idParam), requirePermission('category:manage'), adminContentController.deleteCategory);

router.get('/banners', requirePermission('content:manage'), adminContentController.listBanners);
router.post('/banners', requirePermission('content:manage'), adminContentController.createBanner);
router.patch('/banners/:id', validate(idParam), requirePermission('content:manage'), adminContentController.updateBanner);
router.delete('/banners/:id', validate(idParam), requirePermission('content:manage'), adminContentController.deleteBanner);

router.get('/announcements', requirePermission('announcement:send'), adminAnnouncementsController.listAnnouncements);
router.post('/announcements', requirePermission('announcement:send'), adminAnnouncementsController.createAnnouncement);
router.post('/announcements/:id/cancel', validate(idParam), requirePermission('announcement:send'), adminAnnouncementsController.cancelAnnouncement);

router.get('/reports', requirePermission('report:review'), adminReportsController.listAdminReports);
router.get('/reports/:id', validate(idParam), requirePermission('report:review'), adminReportsController.getAdminReportDetail);
router.post('/reports/:id/claim', validate(idParam), requirePermission('report:review'), adminReportsController.claimReport);
router.post('/reports/:id/resolve', validate(idParam), requirePermission('report:review'), requireReason(3), adminReportsController.resolveReport);

router.get('/risk', requirePermission('fraud:review'), adminRiskController.listRiskFlags);
router.get('/risk/rules', requirePermission('fraud:configure'), adminRiskController.getRiskRules);
router.patch('/risk/rules', requirePermission('fraud:configure'), requireReauth, adminRiskController.updateRiskRules);
router.post('/risk/backtest', requirePermission('fraud:configure'), adminRiskController.backtestRiskRules);
router.get('/risk/:id', validate(idParam), requirePermission('fraud:review'), adminRiskController.getRiskFlagDetail);
router.post('/risk/:id/review', validate(idParam), requirePermission('fraud:review'), requireReason(3), adminRiskController.reviewRiskFlag);
router.get('/audit', requirePermission('audit:viewOwn'), adminAuditController.listAuditLogs);
router.get('/audit-log', requirePermission('audit:viewOwn'), validate(auditQuery), adminController.getAuditLog);

router.get('/system/health', requirePermission('system:view'), adminSystemController.getSystemHealth);
router.post('/system/queues/:action', requirePermission('system:control'), requireReauth, adminSystemController.controlQueue);
router.post('/system/consistency', requirePermission('system:view'), adminSystemController.runConsistencyChecks);
router.post('/system/consistency/fix', requirePermission('system:control'), requireReauth, requireReason(3), adminSystemController.fixConsistencyFinding);

router.get('/exports', requirePermission('export:run'), adminExportsController.listExports);
router.post('/exports', requirePermission('export:run'), adminExportsController.createExport);
router.get('/exports/:id/download', validate(idParam), requirePermission('export:run'), adminExportsController.downloadExport);
router.get('/stats', requirePermission('admin:overview'), adminController.getStats);

router.get(
  '/platform-settings',
  requirePermission('settings:platform'),
  platformSettingsController.getPlatformSettings
);
router.patch(
  '/platform-settings',
  requirePermission('settings:platform'),
  platformSettingsController.updatePlatformSettings
);

const aiSettingsSchema = {
  body: z
    .object({
      enabled: z.boolean().optional(),
      dailyQuotaApproved: z.number().int().min(0).max(1000).optional(),
      dailyQuotaUnverified: z.number().int().min(0).max(500).optional(),
      maxImagesPerJob: z.number().int().min(1).max(12).optional(),
      maxImageMB: z.number().int().min(1).max(20).optional(),
      monthlyBudgetMicros: z.number().int().min(0).optional(),
      requireStaffReviewForHighRiskBrands: z.boolean().optional(),
      showAiBadgeToBuyers: z.boolean().optional(),
      killSwitchReason: z.string().trim().max(300).optional(),
      reason: z.string().trim().max(300).optional(),
    })
    .strict(),
};

const aiKillSwitchSchema = {
  body: z
    .object({
      enabled: z.boolean(),
      reason: z.string().trim().max(300).optional(),
    })
    .strict(),
};

router.post('/ai/settings', requirePermission('ai:configure'), validate(aiSettingsSchema), adminAiController.updateAiSettings);
router.post('/ai/kill-switch', requirePermission('ai:configure'), validate(aiKillSwitchSchema), adminAiController.toggleKillSwitch);

const sellerTierSchema = {
  params: idParam.params,
  body: z.object({ tier: z.number().int().min(0).max(2), reason: z.string().trim().min(3).max(300) }).strict(),
};
const sellerPauseSchema = {
  params: idParam.params,
  body: z
    .object({
      paused: z.boolean(),
      hours: z.number().int().min(1).max(720).optional().default(24),
      reason: z.string().trim().max(300).optional().default(''),
    })
    .strict(),
};
const autoKillSchema = {
  body: z.object({ killSwitch: z.boolean(), reason: z.string().trim().max(300).optional().default('') }).strict(),
};
router.post('/automation/sellers/:id/tier', requirePermission('automation:configure'), validate(sellerTierSchema), adminAutomationController.updateSellerTier);
router.post('/automation/sellers/:id/pause', requirePermission('automation:configure'), validate(sellerPauseSchema), adminAutomationController.pauseSellerAutomation);
router.post('/automation/kill-switch', requirePermission('automation:configure'), validate(autoKillSchema), adminAutomationController.toggleAutomationKillSwitch);
router.post('/automation/house/account', requirePermission('house:manage'), adminAutomationController.ensureHouseAccount);
router.post('/automation/house/import', requirePermission('house:manage'), adminAutomationController.importHouseLots);

module.exports = router;
