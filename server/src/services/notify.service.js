const nodemailer = require('nodemailer');
const env = require('../config/env');
const Notification = require('../models/Notification');
const User = require('../models/User');
const UserSettings = require('../models/UserSettings');
const { LOCKED_NOTIFICATION_EVENTS, mergeSettingsWithDefaults } = require('../config/defaultSettings');
const logger = require('../utils/logger');

let transporter = null;
const OUTBID_EMAIL_COOLDOWN_MS = 15 * 60 * 1000;
const outbidEmailCooldowns = new Map();

function canSendOutbidEmail(userId, auctionId, now = Date.now()) {
  const key = `${userId}:${auctionId}`;
  const lastSentAt = outbidEmailCooldowns.get(key) || 0;
  if (now - lastSentAt < OUTBID_EMAIL_COOLDOWN_MS) {
    return false;
  }
  outbidEmailCooldowns.set(key, now);
  if (outbidEmailCooldowns.size > 5000) {
    for (const [k, ts] of outbidEmailCooldowns) {
      if (now - ts >= OUTBID_EMAIL_COOLDOWN_MS) outbidEmailCooldowns.delete(k);
    }
  }
  return true;
}

function getTransporter() {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS || env.NODE_ENV === 'test') {
    return null;
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT || 587,
      secure: env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return transporter;
}

async function sendEmail({ to, subject, text }) {
  const tx = getTransporter();
  if (!tx || !to) {
    return false;
  }
  try {
    await tx.sendMail({
      from: env.SMTP_USER,
      to,
      subject,
      text,
    });
    return true;
  } catch (err) {
    logger.warn({ err: err.message, to, subject }, 'Failed to send email');
    return false;
  }
}

function parseHHMM(str) {
  const [h, m] = String(str || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isWithinQuietHours(quietHours, now = new Date()) {
  if (!quietHours?.enabled) return false;
  let hhmm = '12:00';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: quietHours.timezone || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const hour = parts.find((p) => p.type === 'hour')?.value || '00';
    const minute = parts.find((p) => p.type === 'minute')?.value || '00';
    hhmm = `${hour}:${minute}`;
  } catch {
    hhmm = now.toISOString().slice(11, 16);
  }

  const cur = parseHHMM(hhmm);
  const start = parseHHMM(quietHours.start);
  const end = parseHHMM(quietHours.end);
  if (start === end) return false;
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

async function getNotificationDelivery(userId, eventType, now = new Date()) {
  if (LOCKED_NOTIFICATION_EVENTS.includes(eventType)) {
    return { inApp: true, email: true };
  }
  const doc = await UserSettings.findOne({ userId }).lean();
  const merged = mergeSettingsWithDefaults({}, doc);
  const channels = merged.notifications.events[eventType] || { inApp: true, email: false };
  const quiet = isWithinQuietHours(merged.notifications.quietHours, now);
  return {
    inApp: Boolean(channels.inApp),
    email: Boolean(channels.email) && !quiet,
  };
}

async function notifyOutbid({ userId, auctionId, title, newPrice }) {
  const delivery = await getNotificationDelivery(userId, 'outbid');
  if (delivery.inApp) {
    await Notification.create({
      userId,
      type: 'outbid',
      auctionId,
      message: `You were outbid on "${title}". Current bid is $${Number(newPrice).toFixed(2)}.`,
    });
  }

  if (delivery.email && canSendOutbidEmail(userId, auctionId)) {
    const user = await User.findById(userId).select('email name');
    if (user?.email) {
      await sendEmail({
        to: user.email,
        subject: `Outbid alert: ${title}`,
        text: `Hi ${user.name},\n\nYou have been outbid on "${title}". The current price is now $${Number(
          newPrice
        ).toFixed(2)}.\n\nVisit BidFlow to place a higher bid.`,
      });
    }
  }
}

async function sendAuctionClosedEmails({ auction, winnerUser, sellerUser, reserveMet }) {
  if (winnerUser?.email && reserveMet) {
    await sendEmail({
      to: winnerUser.email,
      subject: `You won "${auction.title}"!`,
      text: `Congratulations ${winnerUser.name}!\n\nYou won "${auction.title}" for $${auction.currentPrice.toFixed(
        2
      )}.`,
    });
  }

  // Only email the seller for important auction outcomes (item sold)
  const sold = Boolean(winnerUser && reserveMet);
  if (sold && sellerUser?.email) {
    const sellerDelivery = sellerUser._id
      ? await getNotificationDelivery(sellerUser._id, 'auction_ended_my_listing')
      : { email: true };
    if (sellerDelivery.email) {
      await sendEmail({
        to: sellerUser.email,
        subject: `Your auction "${auction.title}" sold!`,
        text: `Hi ${sellerUser.name},\n\nYour auction "${auction.title}" sold for $${auction.currentPrice.toFixed(
          2
        )}.`,
      });
    }
  }
}

async function sendVerificationEmail({ user, token }) {
  if (!user?.email) return false;
  const verifyUrl = `${env.CLIENT_URL}/verify-email?token=${encodeURIComponent(token)}`;
  return sendEmail({
    to: user.email,
    subject: 'Verify your BidFlow email address',
    text: `Hi ${user.name},\n\nPlease verify your email address by opening this link (valid for 24 hours):\n${verifyUrl}\n\nIf you did not create a BidFlow account, you can ignore this email.`,
  });
}

async function sendApplicationReceivedEmail({ user }) {
  if (!user?.email) return false;
  return sendEmail({
    to: user.email,
    subject: 'BidFlow Seller Verification Application Received',
    text: `Hi ${user.name},\n\nWe received your seller verification application. Our moderation team typically reviews applications within 24 hours.\n\nYou can continue creating draft listings in the meantime.`,
  });
}

async function sendSellerDecisionEmail({ user, decision, reason }) {
  if (!user?.email) return false;
  const subjects = {
    approved: 'Your BidFlow Seller Account is Approved!',
    rejected: 'Update on your BidFlow Seller Application',
    needs_info: 'Action Required: More Info Needed for Your Seller Application',
  };
  const bodies = {
    approved: `Hi ${user.name},\n\nGreat news! Your seller verification has been approved. You can now publish live auctions on BidFlow.`,
    rejected: `Hi ${user.name},\n\nYour seller application was not approved.\nReason: ${
      reason || 'Verification requirements not met.'
    }\n\nYou may reapply after the 7-day cooldown period.`,
    needs_info: `Hi ${user.name},\n\nOur moderation team needs additional information to complete your verification:\n${
      reason || 'Please check your onboarding page for details.'
    }`,
  };
  return sendEmail({
    to: user.email,
    subject: subjects[decision] || 'BidFlow Seller Verification Update',
    text: bodies[decision] || '',
  });
}

async function sendSecurityEmail({ user, subject, message }) {
  if (!user?.email) return false;
  return sendEmail({
    to: user.email,
    subject: `BidFlow Security Alert: ${subject}`,
    text: `Hi ${user.name},\n\n${message}\n\nIf you did not make this change, secure your account immediately by resetting your password and revoking active sessions.`,
  });
}

async function sendEmailChangeConfirmEmail({ user, newEmail, token }) {
  if (!newEmail) return false;
  const url = `${env.CLIENT_URL}/settings/security?confirmEmail=${encodeURIComponent(token)}`;
  return sendEmail({
    to: newEmail,
    subject: 'Confirm your new BidFlow email address',
    text: `Hi ${user.name},\n\nConfirm your new email address by opening this link (valid for 1 hour):\n${url}\n\nIf you did not request this change, you can ignore this email.`,
  });
}

async function sendEmailChangeNoticeEmail({ user, newEmail, cancelToken }) {
  if (!user?.email) return false;
  const cancelUrl = `${env.CLIENT_URL}/settings/security?cancelEmail=${encodeURIComponent(cancelToken)}`;
  return sendEmail({
    to: user.email,
    subject: 'BidFlow Security Alert: Email change requested',
    text: `Hi ${user.name},\n\nA request was made to change your BidFlow email address to ${newEmail}.\n\nIf you did NOT request this change, click the link below immediately to cancel it and lock your sessions:\n${cancelUrl}`,
  });
}

module.exports = {
  sendEmail,
  isWithinQuietHours,
  getNotificationDelivery,
  notifyOutbid,
  sendAuctionClosedEmails,
  sendVerificationEmail,
  sendApplicationReceivedEmail,
  sendSellerDecisionEmail,
  sendSecurityEmail,
  sendEmailChangeConfirmEmail,
  sendEmailChangeNoticeEmail,
};
