/**
 * Family Group Savings — customer-portal-facing routes (see portal/
 * PortalFamilyPage.jsx on the client). Real auth throughout (`authenticate`,
 * unlike savingsAppCore.js's deliberately-public legacy-compatibility
 * routes) — this is new surface with no old frontend forcing a weaker
 * trust model, so every route verifies the caller's own JWT mobile/memberId
 * actually owns or belongs to the group it's acting on.
 *
 * A "contribution" is a normal scheme installment collection
 * (recordSchemeCollection() — the same utility the counter and the
 * individual Pay Installment flow already use), tagged afterwards with
 * which family member paid it. No separate ledger, no new money-movement
 * code — see the migration's own header comment for why.
 */
const router = require('express').Router();
const crypto = require('crypto');
const db = require('../db/tenantDb').tenantDb;
const { authenticate } = require('../middleware/auth');
const { sendSuccess, sendError } = require('../utils/response');
const { recordSchemeCollection } = require('../utils/schemeCollection');

const genInviteCode = () => crypto.randomBytes(4).toString('hex').toUpperCase(); // e.g. "A1B2C3D4"

// ─── POST /api/family/create — start a family group around my own scheme ──────
router.post('/create', authenticate, async (req, res) => {
  const { groupName } = req.body;
  const tenantId = req.user.tenantId;
  const memberId = req.user.memberId;
  if (!memberId) return sendError(res, 400, 'Only a scheme member can start a family group for their own scheme.');
  if (!groupName?.trim()) return sendError(res, 400, 'groupName is required.');

  try {
    const member = await db('tbl_scheme_members').where({ Member_ID: memberId, Tenant_ID: tenantId }).first();
    if (!member) return sendError(res, 404, 'Scheme membership not found.');
    if (member.Status !== 'Active') return sendError(res, 400, 'Only an Active scheme can start a family group.');

    const existing = await db('tbl_family_groups').where({ Member_ID: memberId, Tenant_ID: tenantId, Status: 'Active' }).first();
    if (existing) return sendError(res, 409, 'This scheme already has an active family group.');

    let inviteCode;
    for (let i = 0; i < 5; i++) {
      inviteCode = genInviteCode();
      const clash = await db('tbl_family_groups').where({ Invite_Code: inviteCode }).first();
      if (!clash) break;
    }

    const [group] = await db('tbl_family_groups').insert({
      Tenant_ID: tenantId, Member_ID: memberId, Group_Name: groupName.trim(),
      Invite_Code: inviteCode, Created_By_Mobile: req.user.mobile,
    }).returning('*');

    await db('tbl_family_members').insert({
      Group_ID: group.Group_ID, Tenant_ID: tenantId, Mobile: req.user.mobile,
      Member_Name: req.user.fullName || member.Member_Name, Role: 'Owner',
    });

    return sendSuccess(res, group, 'Family group created.', 201);
  } catch (err) {
    console.error('Family create error:', err.message);
    return sendError(res, 500, 'Failed to create family group.');
  }
});

// ─── GET /api/family/mine — groups I belong to (owner or contributor) ─────────
router.get('/mine', authenticate, async (req, res) => {
  // This route is customer-portal-only (see file header) — req.user.mobile
  // only exists on a mobileAuth.js-issued JWT, never a staff login token.
  // Without this guard, a staff token's missing `mobile` reached the query
  // below as `undefined`, which knex refuses to bind at all ("Undefined
  // binding(s) detected... [Mobile]"), crashing the whole route with a
  // confusing 500 instead of a clean "this isn't for you."
  if (!req.user.mobile) return sendError(res, 403, 'Customer portal access only.');
  try {
    const groups = await db('tbl_family_members as fm')
      .join('tbl_family_groups as g', 'g.Group_ID', 'fm.Group_ID')
      .where({ 'fm.Tenant_ID': req.user.tenantId, 'fm.Mobile': req.user.mobile, 'fm.Status': 'Active' })
      .select('g.Group_ID', 'g.Group_Name', 'g.Invite_Code', 'g.Status', 'g.Member_ID', 'fm.Role');
    return sendSuccess(res, groups);
  } catch (err) {
    return sendError(res, 500, 'Failed to load family groups.');
  }
});

// ─── GET /api/family/:groupId — members + each one's contribution total ───────
router.get('/:groupId', authenticate, async (req, res) => {
  // Same customer-portal-only guard as GET /mine above.
  if (!req.user.mobile) return sendError(res, 403, 'Customer portal access only.');
  try {
    const membership = await db('tbl_family_members')
      .where({ Group_ID: req.params.groupId, Tenant_ID: req.user.tenantId, Mobile: req.user.mobile, Status: 'Active' })
      .first();
    if (!membership) return sendError(res, 403, 'You are not a member of this family group.');

    const group = await db('tbl_family_groups')
      .join('tbl_scheme_members as m', 'm.Member_ID', 'tbl_family_groups.Member_ID')
      .join('tbl_scheme_master as s', function () { this.on('s.Scheme_ID', '=', 'm.Scheme_ID').andOn('s.Tenant_ID', '=', 'm.Tenant_ID'); })
      .where('tbl_family_groups.Group_ID', req.params.groupId)
      .select('tbl_family_groups.*', 'm.Member_Number', 'm.Installment_Amount', 'm.Total_Amount_Paid', 'm.Status as Scheme_Status', 's.Scheme_Name')
      .first();

    const members = await db('tbl_family_members')
      .where({ Group_ID: req.params.groupId, Status: 'Active' })
      .select('Family_Member_ID', 'Mobile', 'Member_Name', 'Role', 'Joined_Date');

    const contributions = await db('tbl_scheme_transactions')
      .whereNotNull('Contributed_By_Family_Member_ID')
      .whereIn('Contributed_By_Family_Member_ID', members.map((m) => m.Family_Member_ID))
      .select('Contributed_By_Family_Member_ID')
      .sum('Net_Amount as total')
      .groupBy('Contributed_By_Family_Member_ID');

    const totalsByMember = Object.fromEntries(contributions.map((c) => [c.Contributed_By_Family_Member_ID, parseFloat(c.total)]));
    const membersWithTotals = members.map((m) => ({ ...m, Total_Contributed: totalsByMember[m.Family_Member_ID] || 0 }));

    return sendSuccess(res, { group, members: membersWithTotals });
  } catch (err) {
    console.error('Family detail error:', err.message);
    return sendError(res, 500, 'Failed to load family group.');
  }
});

// ─── POST /api/family/join — join an existing group by invite code ────────────
router.post('/join', authenticate, async (req, res) => {
  const { inviteCode } = req.body;
  if (!inviteCode?.trim()) return sendError(res, 400, 'inviteCode is required.');
  // Same customer-portal-only guard as the GET routes above — without it,
  // a staff token's missing `mobile` crashes the query below the same way.
  if (!req.user.mobile) return sendError(res, 403, 'Customer portal access only.');

  try {
    const group = await db('tbl_family_groups').where({ Invite_Code: inviteCode.trim().toUpperCase(), Tenant_ID: req.user.tenantId, Status: 'Active' }).first();
    if (!group) return sendError(res, 404, 'Invalid or expired invite code.');

    const existing = await db('tbl_family_members').where({ Group_ID: group.Group_ID, Mobile: req.user.mobile }).first();
    if (existing) {
      if (existing.Status !== 'Active') await db('tbl_family_members').where('Family_Member_ID', existing.Family_Member_ID).update({ Status: 'Active' });
      return sendSuccess(res, group, 'Already a member of this family group.');
    }

    await db('tbl_family_members').insert({
      Group_ID: group.Group_ID, Tenant_ID: req.user.tenantId, Mobile: req.user.mobile,
      Member_Name: req.user.fullName || null, Role: 'Contributor',
    });

    return sendSuccess(res, group, 'Joined family group.');
  } catch (err) {
    console.error('Family join error:', err.message);
    return sendError(res, 500, 'Failed to join family group.');
  }
});

// ─── POST /api/family/:groupId/contribute — record my contribution ────────────
// Called right after the SAME Razorpay verify-payment flow the individual
// Pay Installment screen already uses (see portalApi.js) — this route only
// records the collection and tags who paid, it never talks to Razorpay
// itself.
router.post('/:groupId/contribute', authenticate, async (req, res) => {
  const { amount, paymentReference } = req.body;
  const tenantId = req.user.tenantId;
  const parsedAmount = parseFloat(amount);
  if (!parsedAmount || parsedAmount <= 0) return sendError(res, 400, 'A positive amount is required.');
  if (!req.user.mobile) return sendError(res, 403, 'Customer portal access only.');

  try {
    const membership = await db('tbl_family_members')
      .where({ Group_ID: req.params.groupId, Tenant_ID: tenantId, Mobile: req.user.mobile, Status: 'Active' })
      .first();
    if (!membership) return sendError(res, 403, 'You are not a member of this family group.');

    const group = await db('tbl_family_groups').where({ Group_ID: req.params.groupId, Tenant_ID: tenantId, Status: 'Active' }).first();
    if (!group) return sendError(res, 404, 'Family group not found.');

    const collection = await recordSchemeCollection({
      tenantId, memberId: group.Member_ID, amount: parsedAmount,
      paymentMode: 'UPI', paymentReference, collectionSource: 'App',
      createdBy: `family:${req.user.mobile}`,
    });

    if (collection.txn?.Txn_ID) {
      await db('tbl_scheme_transactions').where('Txn_ID', collection.txn.Txn_ID)
        .update({ Contributed_By_Family_Member_ID: membership.Family_Member_ID });
    }

    return sendSuccess(res, {
      receiptNumber: collection.receiptNumber, isComplete: collection.isComplete,
    }, 'Contribution recorded.');
  } catch (err) {
    console.error('Family contribute error:', err.message);
    const statusCode = err.statusCode || 500;
    return sendError(res, statusCode, err.message || 'Failed to record contribution.');
  }
});

module.exports = router;
