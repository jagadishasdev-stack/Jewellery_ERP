/**
 * Purchase Return — the shop decides to hand a bought item back (usually
 * old gold/silver bought from a walk-in — Madhuri's purchases are
 * essentially 100% this, not bullion-from-registered-suppliers) and
 * recovers the cash originally paid for it.
 *
 * References a specific tbl_purchase_details line (Original_Detail_ID),
 * never an Ornament_ID — these purchases never create one
 * (Create_Inventory: false in the Purchase Hub's old-gold flow); the
 * "stock" they add is pooled value in Gold/Silver Stock Account, not a
 * discrete resalable article, so there's no re-tagging step the way Sales
 * Return has one — this is a single-step reversal.
 */
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const db = require('../db/tenantDb').tenantDb;
const { sendSuccess, sendError, sendValidationError } = require('../utils/response');
const { authenticate, requirePermission } = require('../middleware/auth');
const { nextNumber } = require('../utils/numberFormat');
const { postJournal } = require('../utils/accountingEngine');
const { resolveLedgerForPayment } = require('../utils/paymentLedgerMap');
const { resolveStockLedger } = require('../utils/stockLedgerMap');
const { modeVal } = require('../utils/dataModeFilter');
const { requireValidBranch, withBranch, resolveBranchForInsert } = require('../utils/branchAccess');
const { auditLog } = require('../utils/auditLogger');

const genVoucherId = async (tenantId) => nextNumber({
  tenantId, table: 'tbl_purchase_return', column: 'Voucher_ID',
  prefix: 'PRT', tenantCode: tenantId.replace('_', ''), padWidth: 4,
});

// ── GET /api/purchase-return/lookup/:purchaseNumber ───────────────────────────
// Resolves a purchase bill to its still-returnable line items — same
// shape/intent as repair.js's / sales-return's invoice lookup.
router.get('/lookup/:purchaseNumber', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const purchase = await db('tbl_purchase_header')
      .where({ Tenant_ID: tenantId, Purchase_Number: req.params.purchaseNumber }).first();
    if (!purchase) return sendError(res, 404, 'No purchase found with that number.');

    const items = await db('tbl_purchase_details as pd')
      .leftJoin('tbl_purchase_return as r', function () {
        this.on('r.Original_Detail_ID', 'pd.Detail_ID').andOn('r.Tenant_ID', db.raw('?', [tenantId]));
      })
      .where('pd.Purchase_ID', purchase.Purchase_ID)
      .whereNull('r.Return_ID')
      .select(
        'pd.Detail_ID', 'pd.Item_Description', 'pd.Gross_Weight', 'pd.Purity_Code',
        'pd.Gold_Rate', 'pd.Total_Line_Value',
      );

    return sendSuccess(res, {
      Purchase_ID: purchase.Purchase_ID, Purchase_Number: purchase.Purchase_Number, Purchase_Date: purchase.Purchase_Date,
      Party_Name: purchase.Supplier_Name, Purchase_Type: purchase.Purchase_Type,
      items,
    });
  } catch (err) {
    console.error('[PurchaseReturn] Lookup failed:', err.message);
    return sendError(res, 500, 'Failed to look up purchase.');
  }
});

// ── GET /api/purchase-return ───────────────────────────────────────────────────
router.get('/', authenticate, requireValidBranch, async (req, res) => {
  const { status, page = 1, limit = 30 } = req.query;
  try {
    let qb = db('tbl_purchase_return').where({ Tenant_ID: req.user.tenantId });
    qb = withBranch(qb, req);
    if (status) qb = qb.where('Status', status);
    const [{ count }] = await qb.clone().count('Return_ID as count');
    const data = await qb.orderBy('Return_Date', 'desc').orderBy('Return_ID', 'desc')
      .limit(parseInt(limit)).offset((parseInt(page) - 1) * parseInt(limit));
    return sendSuccess(res, { items: data, total: parseInt(count) });
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch purchase returns.');
  }
});

// ── POST /api/purchase-return ──────────────────────────────────────────────────
router.post('/', authenticate, requirePermission('inventory'), requireValidBranch, [
  body('Original_Purchase_Number').notEmpty().withMessage('Original purchase number required'),
  body('Original_Detail_ID').isInt().withMessage('Which item is being returned is required'),
  body('Return_Reason').notEmpty().withMessage('Return reason required'),
  body('Repayment_Mode').notEmpty().withMessage('Repayment mode required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());

  const tenantId = req.user.tenantId;
  try {
    // Resolved server-side from the purchase number + detail pair — never
    // trust a client-supplied Purchase_ID directly, same reasoning as
    // repair.js's / salesReturn's Original_Sale_ID resolution.
    const purchase = await db('tbl_purchase_header').where({ Tenant_ID: tenantId, Purchase_Number: req.body.Original_Purchase_Number }).first();
    if (!purchase) return sendError(res, 404, 'Original purchase not found.');

    const detail = await db('tbl_purchase_details').where({ Purchase_ID: purchase.Purchase_ID, Detail_ID: req.body.Original_Detail_ID }).first();
    if (!detail) return sendError(res, 404, 'That item was not on this purchase.');

    const alreadyReturned = await db('tbl_purchase_return')
      .where({ Tenant_ID: tenantId, Original_Detail_ID: req.body.Original_Detail_ID }).first();
    if (alreadyReturned) return sendError(res, 400, `This item was already returned on ${alreadyReturned.Voucher_ID}.`);

    const branchId = resolveBranchForInsert(req, purchase.Branch_ID);
    const voucherId = await genVoucherId(tenantId);
    const metalType = req.body.Metal_Type || 'Gold';
    const lineValue = parseFloat(detail.Total_Line_Value || 0);
    const repaymentAmount = req.body.Repayment_Amount != null ? parseFloat(req.body.Repayment_Amount) : lineValue;

    const [returnRow] = await db('tbl_purchase_return').insert({
      Voucher_ID: voucherId, Tenant_ID: tenantId, Branch_ID: branchId,
      Return_Date: req.body.Return_Date || new Date(),
      Original_Purchase_ID: purchase.Purchase_ID, Original_Purchase_Number: purchase.Purchase_Number,
      Original_Detail_ID: detail.Detail_ID,
      Party_Name: purchase.Supplier_Name || 'Walk-in', Party_Mobile: req.body.Party_Mobile || null,
      Item_Description: detail.Item_Description, Metal_Type: metalType, Gross_Weight: detail.Gross_Weight,
      Return_Reason: req.body.Return_Reason, Return_Notes: req.body.Return_Notes || null,
      Repayment_Mode: req.body.Repayment_Mode, Repayment_Amount: repaymentAmount,
      Status: 'Completed', Data_Mode: modeVal(req), Created_By: req.user.username,
    }).returning('*');

    await auditLog({ tenantId, userId: req.user.userId, tableName: 'tbl_purchase_return', recordId: returnRow.Return_ID, actionType: 'INSERT', newData: returnRow, req });

    // Mirrors purchase.js's own accrual, in reverse: the item leaves the
    // pooled stock value it was added to (Cr its own metal's stock
    // account), and the cash we originally paid for it comes back in
    // (Dr the repayment ledger) — same shape as Sales Return's reversal,
    // opposite direction.
    if (repaymentAmount >= 0.01) {
      const stockLedger = resolveStockLedger(metalType);
      const repaymentLedger = await resolveLedgerForPayment(db, tenantId, req.body.Repayment_Mode);
      await postJournal({
        tenantId, sourceType: 'PURCHASE_RETURN', sourceId: returnRow.Return_ID, reference: voucherId, branchId,
        narration: `Purchase return — ${voucherId} against ${purchase.Purchase_Number}`, createdBy: req.user.username, dataMode: modeVal(req),
        lines: [
          { account: repaymentLedger.account, group: repaymentLedger.group, sub: repaymentLedger.sub, type: 'Dr', amount: repaymentAmount, narration: `Repayment recovered | ${voucherId}` },
          { account: stockLedger.account, group: stockLedger.group, sub: stockLedger.sub, type: 'Cr', amount: repaymentAmount, narration: `Returned out of stock | ${voucherId}` },
        ],
      }).catch((e) => console.error('[PurchaseReturn] Ledger post failed (return still recorded fine):', e.message));
    }

    return sendSuccess(res, returnRow, 'Purchase return recorded.', 201);
  } catch (err) {
    console.error('[PurchaseReturn] Create failed:', err.message);
    return sendError(res, 500, 'Failed to record purchase return.');
  }
});

module.exports = router;
