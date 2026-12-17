/**
 * SMS Campaigns — bulk send to a chosen audience, through one of the
 * tenant's own DLT-registered templates (never raw free text — see the
 * migration's own comment for why). The transactional sendSms() utility
 * already existed (OTP, due reminders, one recipient per call); this is
 * the "pick an audience, send to everyone, see who it reached" layer that
 * was missing on top of it.
 *
 * Campaign bookkeeping (tbl_sms_campaigns) and the delivery log/templates/
 * gateway config all live in the control-plane DB, same as smsService.js
 * itself — audience RESOLUTION below is the only part that queries the
 * tenant's own DB (tenantDb, which may be a dedicated per-tenant database).
 */
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const tenantDb = require('../db/tenantDb').tenantDb;
const ctrlDb = require('../db/knex');
const { sendSuccess, sendError, sendValidationError } = require('../utils/response');
const { authenticate, requirePermission } = require('../middleware/auth');
const { sendSms } = require('../utils/smsService');
const { modeVal } = require('../utils/dataModeFilter');

const AUDIENCE_TYPES = ['all_customers', 'outstanding_dues', 'birthday_month', 'anniversary_month', 'scheme_group'];

/** Resolves an audience to {Customer_ID|Member_ID, Name, Mobile} rows — the one piece that reads the tenant's own DB. */
async function resolveAudience(tenantId, dataMode, audienceType, params = {}) {
  switch (audienceType) {
    case 'all_customers':
      return tenantDb('tbl_customer_master')
        .where({ Tenant_ID: tenantId, Data_Mode: dataMode, Is_Active: true, Is_Blocklisted: false })
        .whereNotNull('Mobile_1').where('Mobile_1', '<>', '')
        .select('Customer_ID', 'Customer_Name as Name', 'Mobile_1 as Mobile');

    case 'outstanding_dues':
      return tenantDb('tbl_sales_header')
        .where({ Tenant_ID: tenantId, Data_Mode: dataMode })
        .whereIn('Payment_Status', ['Partial', 'Pending']).whereNotNull('Customer_ID').whereNotNull('Customer_Mobile')
        .groupByRaw('"Customer_ID", "Customer_Name", "Customer_Mobile"')
        .havingRaw('SUM("Balance_Amount") > 0')
        .select('Customer_ID', 'Customer_Name as Name', 'Customer_Mobile as Mobile');

    case 'birthday_month':
      return tenantDb('tbl_customer_master')
        .where({ Tenant_ID: tenantId, Data_Mode: dataMode, Is_Active: true, Is_Blocklisted: false })
        .whereNotNull('Mobile_1').whereNotNull('Date_Of_Birth')
        .whereRaw('EXTRACT(MONTH FROM "Date_Of_Birth") = EXTRACT(MONTH FROM CURRENT_DATE)')
        .select('Customer_ID', 'Customer_Name as Name', 'Mobile_1 as Mobile');

    case 'anniversary_month':
      return tenantDb('tbl_customer_master')
        .where({ Tenant_ID: tenantId, Data_Mode: dataMode, Is_Active: true, Is_Blocklisted: false })
        .whereNotNull('Mobile_1').whereNotNull('Anniversary_Date')
        .whereRaw('EXTRACT(MONTH FROM "Anniversary_Date") = EXTRACT(MONTH FROM CURRENT_DATE)')
        .select('Customer_ID', 'Customer_Name as Name', 'Mobile_1 as Mobile');

    case 'scheme_group':
      if (!params.groupId) throw new Error('groupId is required for a scheme_group audience.');
      return tenantDb('tbl_scheme_members')
        .where({ Tenant_ID: tenantId, Group_ID: params.groupId, Status: 'Active' })
        .whereNotNull('Mobile')
        .select('Member_ID', 'Member_Name as Name', 'Mobile');

    default:
      throw new Error(`Unknown audience type: ${audienceType}`);
  }
}

// ─── GET /api/sms-campaigns/templates ─────────────────────────────────────────
// A read-only, tenant-accessible view of which templates exist to pick
// from — /api/sms-config/templates (smsConfig.js) deliberately stays
// Super-Admin-only for actually CREATING/EDITING a DLT-registered
// template (compliance-sensitive), but any staff member composing a
// campaign needs to see what's already available to send through.
router.get('/templates', authenticate, async (req, res) => {
  try {
    const rows = await ctrlDb('tbl_sms_templates')
      .where({ Is_Active: true })
      .where((qb) => qb.where('Tenant_ID', req.user.tenantId).orWhereNull('Tenant_ID'))
      .select('Purpose', 'Template_Text', 'Tenant_ID')
      .orderByRaw('"Tenant_ID" IS NULL'); // tenant's own first, then global fallbacks
    // One row per Purpose — a tenant-specific template shadows the global
    // one of the same Purpose (mirrors sendSms's own fallback order).
    const byPurpose = new Map();
    for (const r of rows) if (!byPurpose.has(r.Purpose)) byPurpose.set(r.Purpose, { Purpose: r.Purpose, Template_Text: r.Template_Text, isOwnConfig: r.Tenant_ID === req.user.tenantId });
    return sendSuccess(res, Array.from(byPurpose.values()));
  } catch (err) { return sendError(res, 500, 'Failed to fetch templates.'); }
});

// ─── GET /api/sms-campaigns/audience-preview ──────────────────────────────────
router.get('/audience-preview', authenticate, async (req, res) => {
  const { audienceType, groupId } = req.query;
  if (!AUDIENCE_TYPES.includes(audienceType)) return sendError(res, 400, `audienceType must be one of: ${AUDIENCE_TYPES.join(', ')}`);
  try {
    const recipients = await resolveAudience(req.user.tenantId, modeVal(req), audienceType, { groupId });
    return sendSuccess(res, { total: recipients.length, sample: recipients.slice(0, 10) });
  } catch (err) {
    return sendError(res, 400, err.message || 'Failed to preview audience.');
  }
});

// ─── GET /api/sms-campaigns ────────────────────────────────────────────────────
router.get('/', authenticate, async (req, res) => {
  try {
    const rows = await ctrlDb('tbl_sms_campaigns').where({ Tenant_ID: req.user.tenantId }).orderBy('Created_Date', 'desc').limit(100);
    return sendSuccess(res, rows);
  } catch (err) { return sendError(res, 500, 'Failed to fetch campaigns.'); }
});

// ─── GET /api/sms-campaigns/:id ────────────────────────────────────────────────
router.get('/:id', authenticate, async (req, res) => {
  try {
    const campaign = await ctrlDb('tbl_sms_campaigns').where({ Campaign_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    if (!campaign) return sendError(res, 404, 'Campaign not found.');
    const log = await ctrlDb('tbl_sms_log').where({ Campaign_ID: req.params.id }).orderBy('Log_ID', 'asc');
    return sendSuccess(res, { campaign, log });
  } catch (err) { return sendError(res, 500, 'Failed to fetch campaign.'); }
});

// ─── POST /api/sms-campaigns — create & send ──────────────────────────────────
// Gated behind tenant_management, same as Lucky Draw's /draw/conduct — a
// bulk broadcast to potentially thousands of customers (real SMS cost per
// message) is the same class of action as conducting a draw, not routine
// day-to-day billing.
router.post('/', authenticate, requirePermission('tenant_management'), [
  body('Name').trim().notEmpty().withMessage('Campaign name is required'),
  body('Purpose').trim().notEmpty().withMessage('An SMS template must be selected'),
  body('Audience_Type').isIn(AUDIENCE_TYPES).withMessage('Invalid audience type'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());

  const tid = req.user.tenantId;
  const { Name, Purpose, Audience_Type, Audience_Params, Variables } = req.body;

  try {
    const template = await ctrlDb('tbl_sms_templates')
      .where({ Purpose, Is_Active: true })
      .where((qb) => qb.where('Tenant_ID', tid).orWhereNull('Tenant_ID'))
      .orderByRaw('"Tenant_ID" IS NULL') // prefer the tenant's own template over the global fallback, if somehow both exist
      .first();
    if (!template) return sendError(res, 400, `No active SMS template found for "${Purpose}" — register one first.`);

    const recipients = await resolveAudience(tid, modeVal(req), Audience_Type, Audience_Params || {});
    if (recipients.length === 0) return sendError(res, 400, 'No one in this audience has a usable mobile number — nothing to send.');

    const [campaign] = await ctrlDb('tbl_sms_campaigns').insert({
      Tenant_ID: tid, Name, Purpose, Audience_Type,
      Audience_Params: JSON.stringify(Audience_Params || {}),
      Variables: JSON.stringify(Variables || {}),
      Total_Recipients: recipients.length,
      Status: 'Sending',
      Created_By: req.user.username,
    }).returning('*');

    // Respond immediately with the recipient count — the actual sends run
    // after the response, same "don't block the request on slow I/O"
    // pattern used for ledger postings elsewhere in this codebase. The
    // campaign row's Status/Sent_Count/Failed_Count is how the frontend
    // tracks progress (poll GET /:id), not this response.
    res.json({ success: true, data: campaign, message: `Sending to ${recipients.length} recipients...` });

    let sentCount = 0, failedCount = 0;
    for (const recipient of recipients) {
      const result = await sendSms({ tenantId: tid, mobile: recipient.Mobile, purpose: Purpose, variables: Variables || {}, campaignId: campaign.Campaign_ID });
      if (result.success) sentCount++; else failedCount++;
    }

    await ctrlDb('tbl_sms_campaigns').where({ Campaign_ID: campaign.Campaign_ID }).update({
      Sent_Count: sentCount, Failed_Count: failedCount,
      Status: failedCount === recipients.length ? 'Failed' : 'Completed',
      Completed_Date: ctrlDb.fn.now(),
    });
  } catch (err) {
    console.error('[SMSCampaigns] Send failed:', err.message);
    if (!res.headersSent) return sendError(res, 500, err.message || 'Failed to send campaign.');
  }
});

module.exports = router;
