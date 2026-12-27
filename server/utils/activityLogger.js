const TeamActivity = require('../models/TeamActivity');
const { normalizeRole } = require('./permissionService');

/**
 * Records a non-sensitive company-scoped audit/activity log entry.
 * Failures are swallowed cleanly so observability never breaks business transactions.
 */
async function recordCompanyActivity({
  companyId,
  actorUser = null,
  actorMembership = null,
  actorRole = '',
  membership = null,
  targetUser = null,
  targetEmail = '',
  targetName = '',
  action,
  resourceType = '',
  resourceId = '',
  requestId = '',
  details = {},
  reason = '',
}) {
  if (!companyId || !action) return null;
  try {
    const resolvedRole =
      normalizeRole(actorRole || actorMembership?.role || actorUser?.role) || '';
    return await TeamActivity.create({
      company: companyId,
      actor: actorUser?._id || null,
      actorName: actorUser?.name || '',
      actorEmail: actorUser?.email || '',
      actorRole: resolvedRole,
      resourceType: String(resourceType || '').trim(),
      resourceId: resourceId ? String(resourceId) : '',
      requestId: String(requestId || '').trim(),
      targetMembership: membership?._id || null,
      targetUser: targetUser?._id || membership?.userId?._id || membership?.userId || null,
      targetEmail: targetEmail || targetUser?.email || membership?.userId?.email || '',
      targetName: targetName || targetUser?.name || membership?.userId?.name || '',
      action,
      details,
      reason: String(reason || '').trim(),
    });
  } catch {
    return null;
  }
}

module.exports = { recordCompanyActivity };
