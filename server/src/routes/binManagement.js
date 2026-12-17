/**
 * Bin Management Routes — Master Bin Module
 * 4 bins: Purchase | Sales Return | Order | Pure Gold
 * Every entry auto-generates a Voucher ID.
 */
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const db = require('../db/tenantDb').tenantDb;
const { sendSuccess, sendError, sendValidationError } = require('../utils/response');
const { authenticate } = require('../middleware/auth');
const { auditLog } = require('../utils/auditLogger');
const { modeVal } = require('../utils/dataModeFilter');
const { inferMetalTypeFromPurityText, isValidMetalType, getMetalTypes } = require('../utils/metalTypes');
const { nextNumber } = require('../utils/numberFormat');
const { postJournal } = require('../utils/accountingEngine');
const { resolveLedgerForPayment } = require('../utils/paymentLedgerMap');
const { resolveStockLedger } = require('../utils/stockLedgerMap');
const { appendMetalLedgerEntry } = require('../utils/metalLedger');
const { resolveBranchForInsert } = require('../utils/branchAccess');
const dayjs = require('dayjs');

// Reused across every route below that accepts an optional Metal_Type —
// validates against the live tbl_metal_type_master list (see
// routes/master.js's /metal-types) rather than a hardcoded array, so a
// custom metal type an admin adds is valid here immediately.
const optionalMetalTypeValidator = body('Metal_Type').optional().custom(async (value) => {
  if (!(await isValidMetalType(value))) throw new Error(`Metal_Type must be one of: ${(await getMetalTypes()).join(', ')}`);
  return true;
});

// ── Voucher ID Generator ────────────────────────────────────────────────────────
const PREFIXES = {
  PURCHASE:     'PUR',
  SALES_RETURN: 'SRB',
  ORDER:        'ORD',
  PURE_GOLD:    'PGB',
};

async function genVoucherId(tenantId, type) {
  const prefix = PREFIXES[type] || 'BIN';
  // Bin vouchers never included the tenant code in the visible number
  // (unlike INV-/PUR-/etc elsewhere) — pass '' as tenantCode to keep that
  // exact pre-existing shape (PREFIX-YYYYMMDD-SEQ) when Short_Number_Format
  // is off; on, it collapses to the shared PREFIX-SEQ like everything else.
  return nextNumber({
    tenantId, table: 'tbl_voucher_master', column: 'Voucher_ID',
    prefix, tenantCode: '', padWidth: 5,
  });
}

async function registerVoucher(trx, tenantId, voucherId, type, refId, refTable, description, createdBy) {
  await trx('tbl_voucher_master').insert({
    Voucher_ID:       voucherId,
    Tenant_ID:        tenantId,
    Voucher_Type:     type,
    Reference_ID:     refId,
    Reference_Table:  refTable,
    Status:           'Active',
    Description:      description,
    Created_By:       createdBy,
  });
}

// ════════════════════════════════════════════════════════════════════════════
// VOUCHER SEARCH — universal search by Voucher ID
// ════════════════════════════════════════════════════════════════════════════
router.get('/voucher/:id', authenticate, async (req, res) => {
  try {
    const voucher = await db('tbl_voucher_master')
      .where({ Voucher_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .first();
    if (!voucher) return sendError(res, 404, 'Voucher not found.');

    let detail = null;

    if (voucher.Voucher_Type === 'SALE') {
      // Return complete sale with line items, payments, ornament details
      const sale = await db('tbl_sales_header as s')
        .leftJoin('tbl_customer_master as c', 's.Customer_ID', 'c.Customer_ID')
        .where('s.Sale_ID', voucher.Reference_ID)
        .select('s.*', 'c.Email as Customer_Email', 'c.Mobile_1 as Customer_Mobile_CRM')
        .first();

      const items = sale ? await db('tbl_sales_details as sd')
        .leftJoin('tbl_ornament_master as o', 'sd.Ornament_ID', 'o.Ornament_ID')
        .leftJoin('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
        .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
        .where('sd.Sale_ID', voucher.Reference_ID)
        .select('sd.*', 't.Type_Name', 'p.Purity_Code',
          'o.Gross_Weight as Ornament_Gross_Weight', 'o.HUID_Number',
          'o.Hallmark_Certificate_No', 'o.Bin_Voucher_ID')
        : [];

      const payments = sale ? await db('tbl_sales_payments')
        .where('Sale_ID', voucher.Reference_ID) : [];

      detail = { sale, items, payments };

    } else if (voucher.Reference_Table && voucher.Reference_ID) {
      const pkMap = {
        tbl_bin_purchase:     'Bin_ID',
        tbl_bin_sales_return: 'Return_ID',
        tbl_bin_orders:       'Order_ID',
        tbl_bin_pure_gold:    'Gold_ID',
      };
      const pk = pkMap[voucher.Reference_Table];
      if (pk) detail = await db(voucher.Reference_Table).where(pk, voucher.Reference_ID).first();
    }

    // Check if any ornament was created from this voucher
    const ornament = await db('tbl_ornament_master')
      .where({ Tenant_ID: req.user.tenantId, Bin_Voucher_ID: req.params.id })
      .first().catch(() => null);

    return sendSuccess(res, { voucher, detail, ornament });
  } catch (err) {
    console.error('Voucher search error:', err.message);
    return sendError(res, 500, 'Voucher search failed.');
  }
});

// ════════════════════════════════════════════════════════════════════════════
// PURCHASE BIN
// ════════════════════════════════════════════════════════════════════════════
router.get('/purchase', authenticate, async (req, res) => {
  const { status, page = 1, limit = 50, search } = req.query;
  try {
    let qb = db('tbl_bin_purchase')
      .where({ Tenant_ID: req.user.tenantId, Data_Mode: modeVal(req) });
    if (status)  qb = qb.where('Status', status);
    if (search)  qb = qb.where(function() {
      this.where('Voucher_ID','ilike',`%${search}%`)
        .orWhere('Supplier_Name','ilike',`%${search}%`)
        .orWhere('Item_Category','ilike',`%${search}%`);
    });
    const [{ count }] = await qb.clone().count('Bin_ID as count');
    const data = await qb.orderBy('Created_Date','desc').limit(parseInt(limit)).offset((parseInt(page)-1)*parseInt(limit));
    return sendSuccess(res, { items: data, total: parseInt(count) });
  } catch (err) { return sendError(res, 500, 'Failed to fetch purchase bin.'); }
});

router.post('/purchase', authenticate, [
  body('Supplier_Name').trim().notEmpty().withMessage('Supplier name required'),
  body('Purchase_Date').isISO8601().withMessage('Purchase date required'),
  body('Gross_Weight').isFloat({ min: 0.001 }).withMessage('Gross weight required'),
  body('Purchase_Amount').isFloat({ min: 1 }).withMessage('Purchase amount required'),
  optionalMetalTypeValidator,
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  const trx = await db.transaction();
  try {
    const tid      = req.user.tenantId;
    const voucherId = await genVoucherId(tid, 'PURCHASE');
    // Captured explicitly at entry now instead of only being guessed from
    // Purity text later at move-to-stock time — an explicit value wins,
    // otherwise inferred from the Purity typed in on this same form.
    const metalType = req.body.Metal_Type || inferMetalTypeFromPurityText(req.body.Purity);
    const [bin] = await trx('tbl_bin_purchase').insert({
      ...req.body, Tenant_ID: tid, Voucher_ID: voucherId, Metal_Type: metalType,
      Status: 'Pending', Data_Mode: modeVal(req),
      Created_By: req.user.username,
    }).returning('*');
    await registerVoucher(trx, tid, voucherId, 'PURCHASE', bin.Bin_ID, 'tbl_bin_purchase',
      `Purchase from ${req.body.Supplier_Name} — ${req.body.Gross_Weight}g`, req.user.username);
    await trx.commit();
    return sendSuccess(res, bin, `Purchase bin entry created. Voucher: ${voucherId}`, 201);
  } catch (err) { await trx.rollback(); console.error(err); return sendError(res, 500, 'Failed.'); }
});

router.put('/purchase/:id', authenticate, async (req, res) => {
  try {
    const [bin] = await db('tbl_bin_purchase')
      .where({ Bin_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update({ ...req.body, Modified_Date: new Date() }).returning('*');
    if (!bin) return sendError(res, 404, 'Not found.');
    return sendSuccess(res, bin, 'Updated.');
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

// ── Approve purchase bin entry ────────────────────────────────────────────────
router.post('/purchase/:id/approve', authenticate, async (req, res) => {
  try {
    const [bin] = await db('tbl_bin_purchase')
      .where({ Bin_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update({ Status: 'Approved', Approved_By: req.user.username, Approved_At: new Date(), Modified_Date: new Date() })
      .returning('*');
    if (!bin) return sendError(res, 404, 'Not found.');
    return sendSuccess(res, bin, 'Approved.');
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

// ── Move purchase bin → stock (creates ornament record) ───────────────────────
router.post('/purchase/:id/move-to-stock', authenticate, async (req, res) => {
  const trx = await db.transaction();
  try {
    const tid = req.user.tenantId;
    const bin = await trx('tbl_bin_purchase').where({ Bin_ID: req.params.id, Tenant_ID: tid }).first();
    if (!bin) { await trx.rollback(); return sendError(res, 404, 'Bin entry not found.'); }
    if (bin.Status === 'Moved_To_Stock') { await trx.rollback(); return sendError(res, 400, 'Already moved to stock.'); }

    // Auto-generate article number
    const last = await trx('tbl_ornament_master').where('Tenant_ID', tid).orderBy('Ornament_ID','desc').first();
    const seq  = last ? parseInt((last.Article_Number || '0').replace(/\D/g, '').slice(-5) || '0') + 1 : 1;
    const articleNumber = req.body.Article_Number || `ART-${tid.replace('_','')}-${String(seq).padStart(5,'0')}`;

    const goldRate = parseFloat(req.body.Gold_Rate || bin.Purchase_Rate || 0);
    const netWt    = parseFloat(bin.Net_Weight || bin.Gross_Weight || 0);
    const taxable  = netWt * goldRate + parseFloat(bin.Making_Charge || 0);
    const gst      = taxable * 0.03;
    const total    = taxable + gst;

    // tbl_bin_purchase now captures Metal_Type at entry time (see POST
    // /purchase above) — that real value wins. An explicit override on
    // THIS request wins over that, and bin entries logged before that
    // column existed fall back to inferring from the free-text Purity.
    const metalType = req.body.Metal_Type || bin.Metal_Type || inferMetalTypeFromPurityText(bin.Purity);

    const [ornament] = await trx('tbl_ornament_master').insert({
      Tenant_ID:                tid,
      Article_Number:           articleNumber,
      Metal_Type:               metalType,
      Gross_Weight:             bin.Gross_Weight,
      Net_Gold_Weight:          bin.Net_Weight || bin.Gross_Weight,
      Stone_Weight:             bin.Stone_Weight || 0,
      Current_Gold_Rate:        goldRate,
      Base_Making_Charge_Per_Gram: parseFloat(req.body.Making_Charge_Per_Gram || 0),
      Final_Making_Charge_Total:parseFloat(bin.Making_Charge || 0),
      Purchase_Cost:            bin.Purchase_Amount,
      Taxable_Value:            taxable,
      GST_Amount:               gst,
      Total_Price:              total,
      Supplier_ID:              bin.Supplier_ID || null,
      Is_Active:                true,
      Is_Stock_Available:       true,
      Bin_Source:               'PURCHASE_BIN',
      Bin_Voucher_ID:           bin.Voucher_ID,
      Data_Mode:                bin.Data_Mode,
      Created_By:               req.user.username,
    }).returning('*');

    // Update bin entry
    await trx('tbl_bin_purchase').where('Bin_ID', req.params.id).update({
      Status: 'Moved_To_Stock', Ornament_ID: ornament.Ornament_ID,
      Article_Number: articleNumber, Modified_Date: new Date(),
    });

    // Update voucher
    await trx('tbl_voucher_master').where('Voucher_ID', bin.Voucher_ID)
      .update({ Status: 'Converted', Description: `Moved to stock as ${articleNumber}` });

    await trx.commit();
    await auditLog({ tenantId: tid, userId: req.user.userId, tableName: 'tbl_ornament_master',
      recordId: ornament.Ornament_ID, actionType: 'INSERT',
      description: `Bin purchase ${bin.Voucher_ID} moved to stock as ${articleNumber}`, req });

    return sendSuccess(res, { ornament, articleNumber, voucherId: bin.Voucher_ID },
      `Item moved to stock. Article: ${articleNumber}`);
  } catch (err) { await trx.rollback(); console.error(err); return sendError(res, 500, `Failed: ${err.message}`); }
});

// ════════════════════════════════════════════════════════════════════════════
// SALES RETURN BIN
// ════════════════════════════════════════════════════════════════════════════

// ── GET /bin/sales-return/lookup/:invoiceNumber ───────────────────────────────
// Resolves a real invoice to its still-returnable items, so logging a
// return can pull the customer/item/amount from the actual sale instead of
// staff re-typing everything by hand with no link back to it at all — the
// previous gap that made Refund_Mode/Refund_Amount and any real revenue
// reversal impossible to post correctly. The free-text/no-lookup path
// below still works unchanged for a genuinely untraceable walk-in return.
router.get('/sales-return/lookup/:invoiceNumber', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const sale = await db('tbl_sales_header')
      .where({ Tenant_ID: tenantId, Invoice_Number: req.params.invoiceNumber }).first();
    if (!sale) return sendError(res, 404, 'No sale found with that invoice number.');

    const items = await db('tbl_sales_details as sd')
      .join('tbl_ornament_master as o', 'sd.Ornament_ID', 'o.Ornament_ID')
      .leftJoin('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
      .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
      .leftJoin('tbl_bin_sales_return as r', function () {
        this.on('r.Original_Sale_ID', 'sd.Sale_ID').andOn('r.Original_Ornament_ID', 'sd.Ornament_ID');
      })
      .where('sd.Sale_ID', sale.Sale_ID)
      .whereNull('r.Return_ID')
      .select(
        'o.Ornament_ID', 'o.Article_Number', 't.Type_Name', 'p.Purity_Code', 'o.Metal_Type',
        'sd.Gross_Weight', 'sd.Net_Gold_Weight', 'sd.Taxable_Value', 'sd.GST_Amount',
        'sd.Total_Line_Price', 'sd.Gold_Rate_Per_Gram',
      );

    return sendSuccess(res, {
      Sale_ID: sale.Sale_ID, Invoice_Number: sale.Invoice_Number, Sale_Date: sale.Sale_Date,
      Customer_Name: sale.Customer_Name, Customer_Mobile: sale.Customer_Mobile,
      items,
    });
  } catch (err) {
    console.error('[BinManagement] Sales return lookup failed:', err.message);
    return sendError(res, 500, 'Failed to look up invoice.');
  }
});

router.get('/sales-return', authenticate, async (req, res) => {
  const { status, page = 1, limit = 50, search } = req.query;
  try {
    let qb = db('tbl_bin_sales_return').where({ Tenant_ID: req.user.tenantId, Data_Mode: modeVal(req) });
    if (status) qb = qb.where('Status', status);
    if (search) qb = qb.where(function() {
      this.where('Voucher_ID','ilike',`%${search}%`)
        .orWhere('Customer_Name','ilike',`%${search}%`)
        .orWhere('Original_Invoice_Number','ilike',`%${search}%`);
    });
    const [{ count }] = await qb.clone().count('Return_ID as count');
    const data = await qb.orderBy('Created_Date','desc').limit(parseInt(limit)).offset((parseInt(page)-1)*parseInt(limit));
    return sendSuccess(res, { items: data, total: parseInt(count) });
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

router.post('/sales-return', authenticate, [
  body('Customer_Name').trim().notEmpty().withMessage('Customer name required'),
  body('Return_Date').isISO8601().withMessage('Return date required'),
  body('Gross_Weight').isFloat({ min: 0.001 }).withMessage('Weight required'),
  optionalMetalTypeValidator,
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  const trx = await db.transaction();
  try {
    const tid = req.user.tenantId;
    const voucherId = await genVoucherId(tid, 'SALES_RETURN');
    const metalType = req.body.Metal_Type || inferMetalTypeFromPurityText(req.body.Purity);

    // Resolved server-side, never trusted from the client — same reasoning
    // as repair.js's Original_Sale_ID resolution. A return logged without
    // picking a real invoice item (the free-text fallback below still
    // works) simply has no Sale_ID/Ornament_ID to resolve, which is fine.
    //
    // Two traceable shapes: the live UI always knows the exact item
    // (Original_Ornament_ID set), so the real line's Taxable_Value/GST is
    // used. A historical import sometimes only has the SALE and the
    // return's own total/tax (no specific line survives in the source
    // data) — Original_Sale_ID is still worth recording for audit even
    // then, using the caller's own GST_Amount figure since there's no
    // sales_details row to derive it from.
    let originalSaleId = null, taxableValue = 0, gstAmount = 0;
    if (req.body.Original_Invoice_Number) {
      const sale = await trx('tbl_sales_header').where({ Tenant_ID: tid, Invoice_Number: req.body.Original_Invoice_Number }).first();
      if (sale) {
        originalSaleId = sale.Sale_ID;
        if (req.body.Original_Ornament_ID) {
          const detail = await trx('tbl_sales_details').where({ Sale_ID: sale.Sale_ID, Ornament_ID: req.body.Original_Ornament_ID }).first();
          if (detail) {
            gstAmount = parseFloat(detail.GST_Amount || 0);
            const totalLinePrice = parseFloat(detail.Total_Line_Price || 0);
            taxableValue = parseFloat(detail.Taxable_Value || 0) || Math.round((totalLinePrice - gstAmount) * 100) / 100;
          }
        } else if (req.body.GST_Amount != null) {
          gstAmount = parseFloat(req.body.GST_Amount || 0);
          taxableValue = Math.round((parseFloat(req.body.Refund_Amount || 0) - gstAmount) * 100) / 100;
        }
      }
    }

    // GST_Amount isn't a real column on this table — it only exists in the
    // request body to feed the GST-split resolution above (for the
    // traced-by-sale-but-not-by-line-item shape); spreading it into the
    // insert like every other field would 500 on a column that was never
    // part of this schema.
    const { GST_Amount: _unusedGstAmount, ...entryBody } = req.body;
    const [entry] = await trx('tbl_bin_sales_return').insert({
      ...entryBody, Tenant_ID: tid, Voucher_ID: voucherId, Metal_Type: metalType,
      Original_Sale_ID: originalSaleId,
      // Was never resolved anywhere in this file (Purchase/Orders/Pure-Gold
      // bins have the identical gap) — every entry landed with Branch_ID
      // NULL regardless of which branch was actually active, so a
      // branch-scoped Trial Balance/report could never see it.
      Branch_ID: resolveBranchForInsert(req, req.body.Branch_ID),
      Status: 'Received', Data_Mode: modeVal(req), Created_By: req.user.username,
    }).returning('*');
    await registerVoucher(trx, tid, voucherId, 'SALES_RETURN', entry.Return_ID, 'tbl_bin_sales_return',
      `Return from ${req.body.Customer_Name} — Inv: ${req.body.Original_Invoice_Number || 'N/A'}`, req.user.username);
    await trx.commit();

    // The refund is real cash/bank/credit money moving the moment it's
    // handed back — this whole bin previously had zero postJournal calls
    // (see the Order Bin's identical fix above), so a refund never showed
    // up on Cash Book/Bank Book/Trial Balance at all, and Refund_Mode/
    // Refund_Amount sat on the table completely unused. When the return is
    // traceable to a real sale line, the exact taxable/GST split is
    // reversed; otherwise the whole refund is booked straight against
    // Sales Return (no GST split possible without knowing the original
    // sale) — still visible on the books rather than invisible.
    const refundAmount = parseFloat(req.body.Refund_Amount || 0);
    if (refundAmount > 0) {
      const refundLedger = await resolveLedgerForPayment(db, tid, req.body.Refund_Mode === 'Credit Note' ? 'Advance' : (req.body.Refund_Mode || 'Cash'));
      const lines = [];
      if (originalSaleId && taxableValue > 0) {
        if (gstAmount >= 0.01) lines.push({ account: 'Output GST Reversal Account', group: 'Liabilities', sub: 'Tax Payable', type: 'Dr', amount: gstAmount, narration: `GST reversed | ${voucherId}` });
        // A manually-overridden Refund_Amount that doesn't match the traced
        // taxable+GST (partial refund, goodwill adjustment, etc.) still has
        // to balance — fold the difference straight into the Sales Return
        // Dr line rather than silently drop the journal for not balancing.
        const salesReturnAmount = Math.round((refundAmount - gstAmount) * 100) / 100;
        lines.push({ account: 'Sales Return Account', group: 'Income', sub: 'Direct Income', type: 'Dr', amount: salesReturnAmount, narration: `Return | ${voucherId}` });
      } else {
        lines.push({ account: 'Sales Return Account', group: 'Income', sub: 'Direct Income', type: 'Dr', amount: refundAmount, narration: `Return (untraced) | ${voucherId}` });
      }
      lines.push({ account: refundLedger.account, group: refundLedger.group, sub: refundLedger.sub, type: 'Cr', amount: refundAmount, narration: `Refund | ${voucherId}` });
      await postJournal({
        tenantId: tid, sourceType: 'BIN_SALES_RETURN', sourceId: entry.Return_ID, reference: voucherId, branchId: entry.Branch_ID,
        narration: `Sales return refund — ${voucherId}${entry.Customer_Name ? ' — ' + entry.Customer_Name : ''}`, createdBy: req.user.username, dataMode: modeVal(req),
        lines,
      }).catch((err) => console.error('[BinManagement] Sales return refund journal failed (return still logged fine):', err.message));
    }

    return sendSuccess(res, entry, `Sales return logged. Voucher: ${voucherId}`, 201);
  } catch (err) { await trx.rollback(); console.error('[BinManagement] Sales return create failed:', err.message); return sendError(res, 500, 'Failed.'); }
});

router.put('/sales-return/:id', authenticate, async (req, res) => {
  try {
    const [e] = await db('tbl_bin_sales_return')
      .where({ Return_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update({ ...req.body, Modified_Date: new Date() }).returning('*');
    if (!e) return sendError(res, 404, 'Not found.');
    return sendSuccess(res, e, 'Updated.');
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

// ── Sales return → move back to stock ────────────────────────────────────────
router.post('/sales-return/:id/move-to-stock', authenticate, async (req, res) => {
  const trx = await db.transaction();
  try {
    const tid  = req.user.tenantId;
    const entry = await trx('tbl_bin_sales_return').where({ Return_ID: req.params.id, Tenant_ID: tid }).first();
    if (!entry) { await trx.rollback(); return sendError(res, 404, 'Not found.'); }
    if (entry.Status === 'Moved_To_Stock') { await trx.rollback(); return sendError(res, 400, 'Already moved to stock.'); }

    const last = await trx('tbl_ornament_master').where('Tenant_ID', tid).orderBy('Ornament_ID','desc').first();
    const seq  = last ? parseInt((last.Article_Number || '0').replace(/\D/g, '').slice(-5) || '0') + 1 : 1;
    const articleNumber = req.body.Article_Number || `RET-${tid.replace('_','')}-${String(seq).padStart(5,'0')}`;

    const goldRate = parseFloat(req.body.Gold_Rate || 0);
    const netWt    = parseFloat(entry.Net_Weight || entry.Gross_Weight || 0);
    // Prefer the ORIGINAL item's own known cost basis when this return is
    // traceable to a real sold ornament — a freshly-recomputed valuation
    // off today's gold rate (the fallback, for a genuinely untraceable
    // return) is a guess; what the business actually paid for this exact
    // piece when it first entered stock is not.
    let total;
    if (entry.Original_Ornament_ID) {
      const originalOrnament = await trx('tbl_ornament_master').where({ Ornament_ID: entry.Original_Ornament_ID, Tenant_ID: tid }).first();
      total = originalOrnament ? parseFloat(originalOrnament.Purchase_Cost || 0) : 0;
    }
    if (!total) total = netWt * goldRate * 1.03;

    // tbl_bin_sales_return now captures Metal_Type at entry time (see
    // POST /sales-return above); an explicit override on this request
    // wins over that, and pre-migration entries fall back to Purity text.
    const metalType = req.body.Metal_Type || entry.Metal_Type || inferMetalTypeFromPurityText(entry.Purity);

    const [ornament] = await trx('tbl_ornament_master').insert({
      Tenant_ID:          tid,
      Article_Number:     articleNumber,
      Metal_Type:         metalType,
      Gross_Weight:       entry.Gross_Weight,
      Net_Gold_Weight:    entry.Net_Weight || entry.Gross_Weight,
      Current_Gold_Rate:  goldRate,
      // Missing entirely before this fix — Base_Making_Charge_Per_Gram is
      // NOT NULL on tbl_ornament_master, so this endpoint 500'd on every
      // single sales-return-to-stock conversion, completely independent
      // of the Metal_Type work above. Found incidentally while testing it.
      Base_Making_Charge_Per_Gram: parseFloat(req.body.Making_Charge_Per_Gram || 0),
      Purchase_Cost:      total,
      Taxable_Value:      netWt * goldRate,
      GST_Amount:         netWt * goldRate * 0.03,
      Total_Price:        total,
      Is_Active:          true,
      Is_Returned:        true,
      Is_Stock_Available: true,
      Bin_Source:         'SALES_RETURN_BIN',
      Bin_Voucher_ID:     entry.Voucher_ID,
      Data_Mode:          entry.Data_Mode,
      Created_By:         req.user.username,
    }).returning('*');

    await trx('tbl_bin_sales_return').where('Return_ID', req.params.id).update({
      Status: 'Moved_To_Stock', New_Ornament_ID: ornament.Ornament_ID,
      New_Article_Number: articleNumber, Modified_Date: new Date(),
    });
    await trx('tbl_voucher_master').where('Voucher_ID', entry.Voucher_ID)
      .update({ Status: 'Converted' });
    await trx.commit();

    // The piece is a real asset back on the shelf the moment it's re-tagged
    // — Dr its own metal's stock account for what it's actually worth, Cr
    // Cost of Goods Sold (reversing the expense booked when it first sold,
    // same shape as sales.js's own COGS posting, in reverse). Previously
    // this bin never touched the ledger at all (see the matching fix on
    // POST /sales-return above).
    if (total >= 0.01) {
      const stockLedger = resolveStockLedger(metalType);
      await postJournal({
        tenantId: tid, sourceType: 'BIN_SALES_RETURN', sourceId: entry.Return_ID, reference: entry.Voucher_ID, branchId: entry.Branch_ID,
        narration: `Sales return re-stocked — ${entry.Voucher_ID} as ${articleNumber}`, createdBy: req.user.username, dataMode: entry.Data_Mode,
        lines: [
          { account: stockLedger.account, group: stockLedger.group, sub: stockLedger.sub, type: 'Dr', amount: total, narration: `Returned to stock | ${entry.Voucher_ID}` },
          { account: 'Cost of Goods Sold Account', group: 'Expenses', sub: 'Direct Expense', type: 'Cr', amount: total, narration: `COGS reversed | ${entry.Voucher_ID}` },
        ],
      }).catch((err) => console.error('[BinManagement] Sales return re-stock journal failed (re-stock still recorded fine):', err.message));
    }

    return sendSuccess(res, { ornament, articleNumber },
      `Return item re-stocked as ${articleNumber}`);
  } catch (err) { await trx.rollback(); return sendError(res, 500, `Failed: ${err.message}`); }
});

// ════════════════════════════════════════════════════════════════════════════
// ORDERS BIN
// ════════════════════════════════════════════════════════════════════════════
router.get('/orders', authenticate, async (req, res) => {
  const { status, order_type, page = 1, limit = 50, search } = req.query;
  try {
    let qb = db('tbl_bin_orders').where({ Tenant_ID: req.user.tenantId, Data_Mode: modeVal(req) });
    if (status)     qb = qb.where('Status', status);
    if (order_type) qb = qb.where('Order_Type', order_type);
    if (search)     qb = qb.where(function() {
      this.where('Voucher_ID','ilike',`%${search}%`)
        .orWhere('Party_Name','ilike',`%${search}%`)
        .orWhere('Item_Description','ilike',`%${search}%`);
    });
    const [{ count }] = await qb.clone().count('Order_ID as count');
    const data = await qb.orderBy('Created_Date','desc').limit(parseInt(limit)).offset((parseInt(page)-1)*parseInt(limit));
    return sendSuccess(res, { items: data, total: parseInt(count) });
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

router.post('/orders', authenticate, [
  body('Party_Name').trim().notEmpty().withMessage('Party name required'),
  body('Order_Date').isISO8601().withMessage('Order date required'),
  body('Order_Type').isIn(['Customer','Karigar','Supplier']).withMessage('Order type required'),
  optionalMetalTypeValidator,
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  const trx = await db.transaction();
  try {
    const tid = req.user.tenantId;
    const voucherId = await genVoucherId(tid, 'ORDER');
    const metalType = req.body.Metal_Type || inferMetalTypeFromPurityText(req.body.Purity);
    const [order] = await trx('tbl_bin_orders').insert({
      ...req.body, Tenant_ID: tid, Voucher_ID: voucherId, Metal_Type: metalType,
      Status: 'Pending', Data_Mode: modeVal(req), Created_By: req.user.username,
    }).returning('*');
    await registerVoucher(trx, tid, voucherId, 'ORDER', order.Order_ID, 'tbl_bin_orders',
      `${req.body.Order_Type} order — ${req.body.Party_Name}`, req.user.username);
    await trx.commit();

    // An advance collected at booking is real cash/bank money that has to
    // reach the ledger — this whole file previously had zero postJournal
    // calls, so every advance collected through any of the four bins was
    // silently invisible to Trial Balance/Cash Book (found via audit; the
    // other three bins — Purchase/Sales-Return/Pure-Gold — still need the
    // same fix as a tracked follow-up). Posted AFTER commit, same pattern
    // as sales.js/purchase.js, so a ledger hiccup never rolls back an
    // already-created order.
    const advance = parseFloat(order.Advance_Amount || 0);
    if (advance > 0) {
      const ledger = await resolveLedgerForPayment(db, tid, order.Payment_Mode || 'Cash');
      await postJournal({
        tenantId: tid, sourceType: 'BIN_ORDER', sourceId: order.Order_ID, reference: voucherId, branchId: order.Branch_ID,
        narration: `Advance for ${order.Order_Type} order ${voucherId} — ${order.Party_Name}`, createdBy: req.user.username, dataMode: modeVal(req),
        lines: [
          { account: ledger.account, group: ledger.group, sub: ledger.sub, type: 'Dr', amount: advance, narration: `Order advance | ${voucherId}` },
          { account: 'Customer Advance Account', group: 'Liabilities', sub: 'Advance', type: 'Cr', amount: advance, narration: `Order advance | ${voucherId}` },
        ],
      }).catch((err) => console.error('[BinManagement] Order advance journal failed (order still created fine):', err.message));
    }

    return sendSuccess(res, order, `Order created. Voucher: ${voucherId}`, 201);
  } catch (err) { await trx.rollback(); return sendError(res, 500, 'Failed.'); }
});

router.put('/orders/:id', authenticate, async (req, res) => {
  try {
    const [o] = await db('tbl_bin_orders')
      .where({ Order_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update({ ...req.body, Modified_Date: new Date() }).returning('*');
    if (!o) return sendError(res, 404, 'Not found.');
    return sendSuccess(res, o, 'Order updated.');
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

router.post('/orders/:id/status', authenticate, async (req, res) => {
  const { status, remarks } = req.body;
  const VALID = ['Pending','In_Progress','Manufacturing','Ready','Delivered','Cancelled'];
  if (!VALID.includes(status)) return sendError(res, 400, `Status must be one of: ${VALID.join(', ')}`);
  try {
    const order = await db('tbl_bin_orders').where({ Order_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    if (!order) return sendError(res, 404, 'Not found.');
    // Cancelling an order that collected an advance must go through
    // /orders/:id/cancel instead — that route reverses the Customer
    // Advance Account liability with a real refund voucher. Plain status
    // changes never touched the ledger at all, so cancelling here would
    // silently leave that liability on the books forever with no refund
    // ever recorded. Zero-advance orders have nothing to reverse, so they
    // can still cancel through this plain route.
    if (status === 'Cancelled' && parseFloat(order.Advance_Amount || 0) > 0 && order.Status !== 'Cancelled') {
      return sendError(res, 400, 'This order has an advance on it — use "Cancel & Refund" instead so the refund is recorded.');
    }
    const [o] = await db('tbl_bin_orders')
      .where({ Order_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update({ Status: status, Remarks: remarks || null, Modified_Date: new Date() }).returning('*');
    return sendSuccess(res, o, `Order status updated to ${status}.`);
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

// ── Cancel an order WITH an advance refund — the actual "Order Return"
// gap: previously, cancelling any order (even one with a real advance
// collected) just flipped Status to 'Cancelled' above with zero ledger
// impact, leaving the Customer Advance Account liability sitting on the
// books forever. Mirrors Sales Return / Purchase Return's own shape:
// Dr the liability (reversing it), Cr the refund ledger for what actually
// goes back out, and Cr a fee-income account for anything kept back.
router.post('/orders/:id/cancel', authenticate, [
  body('Refund_Mode').notEmpty().withMessage('Refund mode is required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  const tid = req.user.tenantId;
  try {
    const order = await db('tbl_bin_orders').where({ Order_ID: req.params.id, Tenant_ID: tid }).first();
    if (!order) return sendError(res, 404, 'Order not found.');
    if (order.Status === 'Cancelled') return sendError(res, 400, 'Order is already cancelled.');
    if (order.Status === 'Delivered') return sendError(res, 400, 'A delivered order cannot be cancelled.');

    const advance = parseFloat(order.Advance_Amount || 0);
    const cancellationFee = Math.min(parseFloat(req.body.Cancellation_Fee || 0), advance);
    const refundAmount = req.body.Refund_Amount != null
      ? Math.min(parseFloat(req.body.Refund_Amount), advance - cancellationFee)
      : advance - cancellationFee;

    const [updated] = await db('tbl_bin_orders').where({ Order_ID: req.params.id })
      .update({
        Status: 'Cancelled',
        Remarks: req.body.Remarks || order.Remarks,
        Modified_Date: new Date(),
      }).returning('*');

    await auditLog({ tenantId: tid, userId: req.user.userId, tableName: 'tbl_bin_orders', recordId: updated.Order_ID, actionType: 'CANCEL', oldData: order, newData: updated, req });

    if (advance >= 0.01) {
      const refundLedger = await resolveLedgerForPayment(db, tid, req.body.Refund_Mode);
      const lines = [
        { account: 'Customer Advance Account', group: 'Liabilities', sub: 'Advance', type: 'Dr', amount: advance, narration: `Order cancelled | ${order.Voucher_ID}` },
      ];
      if (refundAmount >= 0.01) {
        lines.push({ account: refundLedger.account, group: refundLedger.group, sub: refundLedger.sub, type: 'Cr', amount: refundAmount, narration: `Advance refunded | ${order.Voucher_ID}` });
      }
      if (cancellationFee >= 0.01) {
        lines.push({ account: 'Order Cancellation Fee Income Account', group: 'Income', sub: 'Direct Income', type: 'Cr', amount: cancellationFee, narration: `Cancellation fee retained | ${order.Voucher_ID}` });
      }
      await postJournal({
        tenantId: tid, sourceType: 'BIN_ORDER_CANCEL', sourceId: updated.Order_ID, reference: order.Voucher_ID, branchId: order.Branch_ID,
        narration: `Order cancelled & refunded — ${order.Voucher_ID} (${order.Party_Name})`, createdBy: req.user.username, dataMode: order.Data_Mode,
        lines,
      }).catch((err) => console.error('[BinManagement] Order cancellation refund journal failed (cancellation still recorded fine):', err.message));
    }

    return sendSuccess(res, { ...updated, Refund_Amount: refundAmount, Cancellation_Fee: cancellationFee },
      advance >= 0.01 ? `Order cancelled. ₹${refundAmount.toFixed(2)} refunded.` : 'Order cancelled.');
  } catch (err) { console.error('[BinManagement] Order cancel failed:', err.message); return sendError(res, 500, 'Failed to cancel order.'); }
});

// ── Ready Order Purchase — link a real Purchase to this order, then only
// allow "Ready" once that purchase's items have actually arrived. This is
// deliberately additive on top of /orders/:id/status above (which still
// works exactly as before, ungated, for orders that never need
// procurement at all) — it does not replace or restrict that route.
router.post('/orders/:id/link-purchase', authenticate, [body('Purchase_ID').isInt()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  try {
    const order = await db('tbl_bin_orders').where({ Order_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    if (!order) return sendError(res, 404, 'Order not found.');
    const purchase = await db('tbl_purchase_header').where({ Purchase_ID: req.body.Purchase_ID, Tenant_ID: req.user.tenantId }).first();
    if (!purchase) return sendError(res, 404, 'Purchase not found.');
    const [updated] = await db('tbl_bin_orders').where({ Order_ID: req.params.id })
      .update({ Related_Purchase_ID: req.body.Purchase_ID, Modified_Date: new Date() }).returning('*');
    return sendSuccess(res, updated, 'Linked to purchase.');
  } catch (err) { return sendError(res, 500, 'Failed to link purchase.'); }
});

router.post('/orders/:id/mark-ready', authenticate, async (req, res) => {
  try {
    const order = await db('tbl_bin_orders').where({ Order_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    if (!order) return sendError(res, 404, 'Order not found.');
    if (order.Related_Purchase_ID) {
      const purchase = await db('tbl_purchase_header').where({ Purchase_ID: order.Related_Purchase_ID }).first();
      if (!purchase || purchase.Status !== 'Received') {
        return sendError(res, 400, 'The linked purchase has not been received yet — cannot mark this order Ready.');
      }
    }
    if (!req.body.QC_Passed) return sendError(res, 400, 'Quality check must be confirmed before marking Ready.');
    const [updated] = await db('tbl_bin_orders').where({ Order_ID: req.params.id })
      .update({ Status: 'Ready', QC_Passed: true, Modified_Date: new Date() }).returning('*');
    return sendSuccess(res, updated, 'Order marked Ready.');
  } catch (err) { return sendError(res, 500, 'Failed to mark order ready.'); }
});

// ════════════════════════════════════════════════════════════════════════════
// PURE GOLD BIN
// ════════════════════════════════════════════════════════════════════════════
router.get('/pure-gold', authenticate, async (req, res) => {
  const { status, page = 1, limit = 50, search } = req.query;
  try {
    let qb = db('tbl_bin_pure_gold').where({ Tenant_ID: req.user.tenantId, Data_Mode: modeVal(req) });
    if (status) qb = qb.where('Status', status);
    if (search) qb = qb.where(function() {
      this.where('Voucher_ID','ilike',`%${search}%`)
        .orWhere('Supplier_Name','ilike',`%${search}%`)
        .orWhere('Piece_Number','ilike',`%${search}%`);
    });
    const [{ count }] = await qb.clone().count('Gold_ID as count');
    const data = await qb.orderBy('Created_Date','desc').limit(parseInt(limit)).offset((parseInt(page)-1)*parseInt(limit));

    // Holdings summary
    const [summary] = await db('tbl_bin_pure_gold')
      .where({ Tenant_ID: req.user.tenantId, Status: 'Holding', Data_Mode: modeVal(req) })
      .select(db.raw('COUNT(*) as count'), db.raw('SUM("Gross_Weight") as total_weight'), db.raw('SUM("Purchase_Amount") as total_value'));

    return sendSuccess(res, { items: data, total: parseInt(count), summary });
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

router.post('/pure-gold', authenticate, [
  body('Supplier_Name').trim().notEmpty().withMessage('Supplier required'),
  body('Purchase_Date').isISO8601().withMessage('Date required'),
  body('Gross_Weight').isFloat({ min: 0.001 }).withMessage('Weight required'),
  // Net_Weight is NOT NULL on tbl_bin_pure_gold — the Add-entry form
  // already marks it required, but the API itself never enforced this,
  // so a direct/API caller skipping it got a raw 500 instead of a clean
  // validation error. Found while testing the Metal_Type default above.
  body('Net_Weight').isFloat({ min: 0.001 }).withMessage('Net weight required'),
  body('Purchase_Amount').isFloat({ min: 1 }).withMessage('Amount required'),
  // This bin is "Pure Gold" by definition, so it defaults to Gold rather
  // than requiring every entry to pick it — but the column still exists
  // (see METAL_TYPES) so an unusual pure-silver/platinum holding can be
  // recorded accurately instead of being forced into Gold.
  optionalMetalTypeValidator,
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  const trx = await db.transaction();
  try {
    const tid = req.user.tenantId;
    const voucherId = await genVoucherId(tid, 'PURE_GOLD');
    const [gold] = await trx('tbl_bin_pure_gold').insert({
      ...req.body, Tenant_ID: tid, Voucher_ID: voucherId, Metal_Type: req.body.Metal_Type || 'Gold',
      Status: 'Holding', Data_Mode: modeVal(req), Created_By: req.user.username,
    }).returning('*');
    await registerVoucher(trx, tid, voucherId, 'PURE_GOLD', gold.Gold_ID, 'tbl_bin_pure_gold',
      `${req.body.Gold_Type || 'Gold'} — ${req.body.Gross_Weight}g from ${req.body.Supplier_Name}`, req.user.username);
    // Metal Transaction ledger — this bin entry coming in is a real
    // Addition to the tenant's running metal balance, not just a status
    // flag anymore. Same transaction, so it can never happen without the
    // bin row itself succeeding.
    await appendMetalLedgerEntry({
      trx, tenantId: tid, metalType: gold.Metal_Type, transactionType: 'Addition',
      weightChange: gold.Net_Weight, referenceType: 'PURE_GOLD_BIN', referenceId: gold.Gold_ID,
      notes: `Purchased from ${req.body.Supplier_Name}`, createdBy: req.user.username,
    });
    await trx.commit();
    return sendSuccess(res, gold, `Pure gold entry created. Voucher: ${voucherId}`, 201);
  } catch (err) { await trx.rollback(); return sendError(res, 500, 'Failed.'); }
});

router.put('/pure-gold/:id', authenticate, async (req, res) => {
  try {
    const [g] = await db('tbl_bin_pure_gold')
      .where({ Gold_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update({ ...req.body, Modified_Date: new Date() }).returning('*');
    if (!g) return sendError(res, 404, 'Not found.');
    return sendSuccess(res, g, 'Updated.');
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

router.post('/pure-gold/:id/dispose', authenticate, async (req, res) => {
  const { method, remarks } = req.body; // Manufacturing | Direct_Sale | Transfer
  const trx = await db.transaction();
  try {
    const existing = await trx('tbl_bin_pure_gold').where({ Gold_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    if (!existing) { await trx.rollback(); return sendError(res, 404, 'Not found.'); }
    const [g] = await trx('tbl_bin_pure_gold')
      .where({ Gold_ID: req.params.id, Tenant_ID: req.user.tenantId })
      .update({ Status: method === 'Direct_Sale' ? 'Sold' : method === 'Manufacturing' ? 'For_Manufacturing' : 'Transferred',
        Disposed_By: method, Disposed_At: new Date(), Remarks: remarks || null, Modified_Date: new Date() })
      .returning('*');
    // Metal Transaction ledger — the gold leaving this bin (however it's
    // disposed) is a real Issue against the running balance.
    await appendMetalLedgerEntry({
      trx, tenantId: req.user.tenantId, metalType: g.Metal_Type, transactionType: 'Issue',
      weightChange: -Math.abs(g.Net_Weight), referenceType: 'PURE_GOLD_BIN', referenceId: g.Gold_ID,
      notes: `Disposed via ${method}${remarks ? ` — ${remarks}` : ''}`, createdBy: req.user.username,
    });
    await trx.commit();
    return sendSuccess(res, g, `Gold entry marked as ${g.Status}.`);
  } catch (err) { await trx.rollback(); return sendError(res, 500, 'Failed.'); }
});

// ── Dashboard summary across all bins ────────────────────────────────────────
router.get('/dashboard', authenticate, async (req, res) => {
  try {
    const tid = req.user.tenantId;
    const dm  = modeVal(req);
    const [pur] = await db('tbl_bin_purchase').where({ Tenant_ID: tid, Data_Mode: dm }).select(
      db.raw('COUNT(*) as total'),
      db.raw('COUNT(CASE WHEN "Status"=\'Pending\' THEN 1 END) as pending'),
      db.raw('COUNT(CASE WHEN "Status"=\'Approved\' THEN 1 END) as approved'),
      db.raw('COUNT(CASE WHEN "Status"=\'Moved_To_Stock\' THEN 1 END) as stocked'),
    );
    const [srb] = await db('tbl_bin_sales_return').where({ Tenant_ID: tid, Data_Mode: dm }).select(
      db.raw('COUNT(*) as total'),
      db.raw('COUNT(CASE WHEN "Status"=\'Received\' THEN 1 END) as pending'),
      db.raw('COUNT(CASE WHEN "Status"=\'Moved_To_Stock\' THEN 1 END) as stocked'),
    );
    const [ord] = await db('tbl_bin_orders').where({ Tenant_ID: tid, Data_Mode: dm }).select(
      db.raw('COUNT(*) as total'),
      db.raw('COUNT(CASE WHEN "Status"=\'Pending\' THEN 1 END) as pending'),
      db.raw('COUNT(CASE WHEN "Status"=\'Ready\' THEN 1 END) as ready'),
      db.raw('COUNT(CASE WHEN "Status"=\'Delivered\' THEN 1 END) as delivered'),
    );
    const [pg] = await db('tbl_bin_pure_gold').where({ Tenant_ID: tid, Data_Mode: dm }).select(
      db.raw('COUNT(*) as total'),
      db.raw('COALESCE(SUM(CASE WHEN "Status"=\'Holding\' THEN "Gross_Weight" ELSE 0 END),0) as holding_weight'),
      db.raw('COALESCE(SUM(CASE WHEN "Status"=\'Holding\' THEN "Purchase_Amount" ELSE 0 END),0) as holding_value'),
    );
    return sendSuccess(res, { purchase: pur, sales_return: srb, orders: ord, pure_gold: pg });
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

module.exports = router;
