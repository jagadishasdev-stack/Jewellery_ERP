/**
 * Resumable stocktake sessions + the tags scanned under them — the ERP had no
 * equivalent of the old Kumudu PHP backend's "subtable"/event_id concept
 * (eventid, CreateSubtable, CreateSubtable_Resume, scanhistory). GDSTagPlus's
 * Resume Scan and Scan History screens need this to work at all; without it
 * they were pointed at a dead host (see MainRepository.kt / RfidRepository.kt
 * getEventId/fetchTagList comments on the Android side).
 * See migration 20261103000000_add_dealer_pricing_and_stock_sessions.js.
 */
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const db = require('../db/tenantDb').tenantDb;
const { sendSuccess, sendError, sendValidationError } = require('../utils/response');
const { authenticate } = require('../middleware/auth');

// ─── POST /api/stock-count/sessions ────────────────────────────────────────────
// Starts a new stocktake session. Returns Session_ID, which the app keeps using
// as its "event id" for the rest of this scan run (save tags, resume, history).
router.post('/sessions', authenticate, async (req, res) => {
  try {
    const [row] = await db('tbl_stock_count_session')
      .insert({
        Tenant_ID: req.user.tenantId,
        Branch_ID: req.branchId && req.branchId !== 'ALL' ? req.branchId : null,
        Saved_Screen: req.body.savedScreen || null,
        Filter_Criteria: JSON.stringify(req.body.filterCriteria || {}),
        Available_Pcs: req.body.availablePcs || 0,
        Box_Weight: req.body.boxWeight || 0,
        Hallmark_Amount: req.body.hallmarkAmount || 0,
        Notes: req.body.notes || null,
        Status: 'Active',
        Created_By: req.user.username,
      })
      .returning('*');
    return sendSuccess(res, row, 'Session created.', 201);
  } catch (err) {
    console.error('Stock count session create error:', err.message);
    return sendError(res, 500, 'Failed to create session.');
  }
});

// ─── PUT /api/stock-count/sessions/:id ─────────────────────────────────────────
// Updates an existing session (old backend's CreateSubtable_Resume) — e.g.
// changing Available_Pcs/Box_Weight/Notes as the count progresses, or marking
// it Completed when the operator finishes.
router.put('/sessions/:id', authenticate, async (req, res) => {
  try {
    const update = { Updated_Date: db.fn.now() };
    if (req.body.availablePcs !== undefined) update.Available_Pcs = req.body.availablePcs;
    if (req.body.boxWeight !== undefined) update.Box_Weight = req.body.boxWeight;
    if (req.body.hallmarkAmount !== undefined) update.Hallmark_Amount = req.body.hallmarkAmount;
    if (req.body.notes !== undefined) update.Notes = req.body.notes;
    if (req.body.status !== undefined) update.Status = req.body.status;

    const [updated] = await db('tbl_stock_count_session')
      .where({ Session_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update(update)
      .returning('*');
    if (!updated) return sendError(res, 404, 'Session not found.');
    return sendSuccess(res, updated);
  } catch (err) {
    return sendError(res, 500, 'Failed to update session.');
  }
});

// ─── GET /api/stock-count/sessions ─────────────────────────────────────────────
// Scan History list (old backend's `?action=scanhistory`).
router.get('/sessions', authenticate, async (req, res) => {
  try {
    const sessions = await db('tbl_stock_count_session')
      .where({ Tenant_ID: req.user.tenantId })
      .orderBy('Created_Date', 'desc')
      .limit(200);
    const withCounts = await Promise.all(sessions.map(async (s) => {
      const [{ count }] = await db('tbl_stock_count_session_tag')
        .where({ Session_ID: s.Session_ID }).count('Session_Tag_ID as count');
      return { ...s, Row_Count: parseInt(count) };
    }));
    return sendSuccess(res, withCounts);
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch scan history.');
  }
});

// ─── GET /api/stock-count/sessions/:id/tags ────────────────────────────────────
// Tags already saved under a session (old backend's getRFIDEventData / resume).
router.get('/sessions/:id/tags', authenticate, async (req, res) => {
  try {
    const session = await db('tbl_stock_count_session')
      .where({ Session_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    if (!session) return sendError(res, 404, 'Session not found.');
    const tags = await db('tbl_stock_count_session_tag')
      .where({ Session_ID: req.params.id })
      .orderBy('Scanned_Date');
    return sendSuccess(res, { session, tags });
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch session tags.');
  }
});

// ─── POST /api/stock-count/sessions/:id/tags ───────────────────────────────────
// Saves scanned tags against a session (old backend's SaveDataDB). Idempotent
// per tag — re-saving the same tag twice for the same session is a no-op.
router.post('/sessions/:id/tags', authenticate, [
  body('tags').isArray({ min: 1 }).withMessage('tags[] required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  try {
    const session = await db('tbl_stock_count_session')
      .where({ Session_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    if (!session) return sendError(res, 404, 'Session not found.');

    const existing = await db('tbl_stock_count_session_tag')
      .where({ Session_ID: req.params.id }).whereIn('RFID_Tag', req.body.tags).pluck('RFID_Tag');
    const newTags = req.body.tags.filter((t) => !existing.includes(t));
    if (newTags.length > 0) {
      await db('tbl_stock_count_session_tag').insert(
        newTags.map((tag) => ({ Session_ID: req.params.id, RFID_Tag: tag })),
      );
    }
    return sendSuccess(res, { saved: newTags.length, alreadySaved: existing.length }, 'Tags saved.', 201);
  } catch (err) {
    console.error('Session tags save error:', err.message);
    return sendError(res, 500, 'Failed to save tags.');
  }
});

module.exports = router;
