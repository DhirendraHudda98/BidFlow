function isActiveUser(user) {
  return Boolean(user && (user.accountStatus || 'active') === 'active');
}

function isStaff(user) {
  return isActiveUser(user) && (user.role === 'moderator' || user.role === 'admin');
}

function isAdmin(user) {
  return isActiveUser(user) && user.role === 'admin';
}

function sameId(a, b) {
  if (!a || !b) return false;
  return String(a) === String(b);
}

const PERMISSIONS = {
  'auction:view': () => true,

  'bid:place': (user, auction) => {
    if (!isActiveUser(user) || !user.emailVerified) return false;
    if (auction && auction.sellerId) {
      const sellerId = auction.sellerId._id || auction.sellerId;
      const userId = user._id || user.id;
      if (sameId(sellerId, userId)) return false;
    }
    return true;
  },

  'watchlist:manage': (user) => isActiveUser(user),
  'notification:read': (user) => isActiveUser(user),

  'listing:draft': (user) =>
    isActiveUser(user) &&
    user.accountType === 'seller' &&
    user.sellerStatus !== 'suspended',

  'listing:publish': (user) =>
    isActiveUser(user) &&
    user.accountType === 'seller' &&
    user.sellerStatus === 'approved' &&
    Boolean(user.emailVerified),

  'seller:apply': (user) => {
    if (!isActiveUser(user) || user.accountType !== 'seller' || !user.emailVerified) {
      return false;
    }
    if (user.sellerStatus === 'unverified') return true;
    if (user.sellerStatus === 'rejected') {
      if (!user.sellerCooldownUntil) return true;
      return new Date(user.sellerCooldownUntil).getTime() <= Date.now();
    }
    return false;
  },

  'seller:review': (user) => isStaff(user),

  // Moderators may apply temporary suspensions (<=7 days); permanent suspension/revoke is admin-only
  'seller:suspend': (user, opts) => {
    if (!isStaff(user)) return false;
    if (isAdmin(user)) return true;
    if (opts && opts.permanent) return false;
    if (opts && typeof opts.days === 'number' && opts.days > 7) return false;
    return true;
  },

  'seller:revoke': (user) => isAdmin(user),
  'listing:moderate': (user) => isStaff(user),
  'user:ban': (user) => isAdmin(user),
  'role:assign': (user) => isAdmin(user),
  'staff:manage': (user) => isAdmin(user),
  'audit:viewAll': (user) => isAdmin(user),

  'admin:overview': (user) => isStaff(user),
  'report:review': (user) => isStaff(user),
  'fraud:review': (user) => isStaff(user),
  'fraud:configure': (user) => isAdmin(user),
  'auction:hide': (user) => isStaff(user),
  'auction:extend': (user) => isAdmin(user),
  'auction:forceCancel': (user) => isAdmin(user),
  'user:view': (user) => isStaff(user),
  'user:note': (user) => isStaff(user),
  'category:manage': (user) => isAdmin(user),
  'content:manage': (user) => isAdmin(user),
  'announcement:send': (user) => isAdmin(user),
  'system:view': (user) => isAdmin(user),
  'system:control': (user) => isAdmin(user),
  'export:run': (user) => isAdmin(user),
  'audit:viewOwn': (user) => isStaff(user),

  'settings:preferences': (user) => isActiveUser(user),
  'settings:privacy': (user) => isActiveUser(user),
  'settings:notifications': (user) => isActiveUser(user),
  'settings:bidding': (user) => isActiveUser(user),
  'settings:security': (user) => isActiveUser(user),
  'settings:data': (user) => isActiveUser(user),
  'settings:seller': (user) => isActiveUser(user) && user.accountType === 'seller',
  'settings:staff': (user) => isStaff(user),
  'settings:platform': (user) => isAdmin(user),

  'ai:useListingAssist': (user) =>
    isActiveUser(user) && user.accountType === 'seller' && user.sellerStatus !== 'suspended',
  'ai:viewUsage': (user) => isStaff(user),
  'ai:configure': (user) => isAdmin(user),

  'automation:import': (user) =>
    isActiveUser(user) &&
    user.accountType === 'seller' &&
    user.sellerStatus === 'approved' &&
    Boolean(user.emailVerified) &&
    ((user.automationTier || 0) >= 1 || Boolean(user.isHouseAccount)),
  'automation:schedule': (user) =>
    isActiveUser(user) &&
    user.accountType === 'seller' &&
    user.sellerStatus === 'approved' &&
    Boolean(user.emailVerified) &&
    ((user.automationTier || 0) >= 1 || Boolean(user.isHouseAccount)),
  'automation:api': (user) =>
    isActiveUser(user) &&
    user.accountType === 'seller' &&
    user.sellerStatus === 'approved' &&
    Boolean(user.emailVerified) &&
    ((user.automationTier || 0) >= 2 || Boolean(user.isHouseAccount)),
  'automation:review': (user) => isStaff(user),
  'automation:configure': (user) => isAdmin(user),
  'house:manage': (user) => isStaff(user),
};

function can(user, permission, resource = undefined) {
  const predicate = PERMISSIONS[permission];
  if (!predicate) return false;
  if (permission !== 'auction:view' && !isActiveUser(user)) return false;
  if (Array.isArray(user?.permissionDenies) && user.permissionDenies.includes(permission)) {
    return false;
  }
  if (
    isStaff(user) &&
    Array.isArray(user?.permissionGrants) &&
    user.permissionGrants.includes(permission)
  ) {
    return true;
  }
  return Boolean(predicate(user, resource));
}

function listPermissionsFor(user) {
  const result = {};
  for (const key of Object.keys(PERMISSIONS)) {
    result[key] = can(user, key);
  }
  return result;
}

module.exports = { PERMISSIONS, can, listPermissionsFor };
