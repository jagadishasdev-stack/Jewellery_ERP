/**
 * Gold Savings App (GSA) integration — Phase 2 of
 * /Users/a1989/.claude/plans/velvet-painting-kernighan.md: "redemption →
 * real ERP sale". GSA's backend calls this (as the same staff account it
 * authenticates every other sales action with — no separate secret) when
 * staff complete a redemption, handing over which real items the customer
 * is taking and the redemption value to apply.
 *
 * This endpoint only maps those items into the exact payload POSPage.jsx
 * already sends, then calls this same server's own POST /api/sales/create
 * over loopback HTTP — it deliberately does not reimplement pricing, GST,
 * stock-locking or accounting-journal logic, all of which already live
 * there and are relied on elsewhere.
 */
const router = require('express').Router();
const axios = require('axios');
const { body, validationResult } = require('express-validator');
const db = require('../db/tenantDb').tenantDb;
const { sendSuccess, sendError, sendValidationError } = require('../utils/response');
const { authenticate, requirePermission } = require('../middleware/auth');
const goldSavingsBridge = require('../services/goldSavingsBridge');

const LINKED_TENANT_ID = 'SA_MASTER';
const SELF_URL = `http://localhost:${process.env.PORT || 5000}/api`;

// ── Phase 4: shared customer ledger ─────────────────────────────────────────
// GET /customer-savings/:mobile — ERP's own customer page calls this (any
// logged-in staff) to show a customer's Gold Savings balance, looked up by
// mobile — the shared identity key between the two systems.
router.get('/customer-savings/:mobile', authenticate, async (req, res) => {
  if (req.user.tenantId !== LINKED_TENANT_ID) return sendSuccess(res, { found: false });
  try {
    const summary = await goldSavingsBridge.getCustomerSavingsSummary(req.user.tenantId, req.params.mobile);
    return sendSuccess(res, summary || { found: false });
  } catch (err) {
    console.error('[GoldSavingsIntegration] customer-savings lookup failed:', err.message);
    return sendSuccess(res, { found: false }); // informational widget — never block the page on GSA being unreachable
  }
});

// GET /customer-summary/:mobile — GSA calls this (as the bridge account,
// same as the redemption-sale call) to show a customer's ERP purchase
// history on its own customer page.
router.get('/customer-summary/:mobile', authenticate, requirePermission('sales'), async (req, res) => {
  if (req.user.tenantId !== LINKED_TENANT_ID) return sendSuccess(res, { found: false });
  try {
    const customer = await db('tbl_customer_master')
      .where({ Tenant_ID: req.user.tenantId })
      .where((qb) => qb.where('Mobile_1', req.params.mobile).orWhere('Mobile_2', req.params.mobile))
      .first();
    if (!customer) return sendSuccess(res, { found: false });
    return sendSuccess(res, {
      found: true,
      customerId: customer.Customer_ID,
      customerName: customer.Customer_Name,
      totalPurchaseValue: customer.Total_Purchase_Value,
      totalPurchaseCount: customer.Total_Purchase_Count,
      lastPurchaseDate: customer.Last_Purchase_Date,
    });
  } catch (err) {
    console.error('[GoldSavingsIntegration] customer-summary lookup failed:', err.message);
    return sendError(res, 500, 'Failed to look up customer.');
  }
});

router.post('/redemption-sale', authenticate, requirePermission('sales'), [
  body('articleNumbers').isArray({ min: 1 }).withMessage('At least one Article_Number required'),
  body('redemptionAmount').isFloat({ min: 0.01 }).withMessage('redemptionAmount required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());

  if (req.user.tenantId !== LINKED_TENANT_ID) {
    return sendError(res, 403, 'The Gold Savings App integration is only enabled for this tenant.');
  }

  const { articleNumbers, redemptionAmount, additionalCashPaid = 0, customerName, customerMobile, redemptionReference, notes } = req.body;

  try {
    const tenantId = req.user.tenantId;
    // Type_Name/Purity_Code aren't columns on tbl_ornament_master itself —
    // same joins ornaments.js's own GET / uses to resolve them for the POS.
    const ornaments = await db('tbl_ornament_master as o')
      .leftJoin('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
      .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
      .whereIn('o.Article_Number', articleNumbers)
      .where('o.Tenant_ID', tenantId)
      .select('o.*', 't.Type_Name', 'p.Purity_Code');

    const byArticle = new Map(ornaments.map((o) => [o.Article_Number, o]));
    for (const num of articleNumbers) {
      const o = byArticle.get(num);
      if (!o) return sendError(res, 404, `Article ${num} not found in this tenant's inventory.`);
      if (o.Is_Sold || !o.Is_Stock_Available) return sendError(res, 400, `${num} is already sold or unavailable.`);
      // Hidden stock is deliberately invisible to the Sales Floor's own
      // search (see ornaments.js) — a GSA customer redeeming a scheme
      // shouldn't be able to walk out with it either.
      if (o.Is_Hidden) return sendError(res, 400, `${num} is hidden stock and can't be used for a redemption.`);
    }

    const items = articleNumbers.map((num) => {
      const o = byArticle.get(num);
      return {
        Ornament_ID: o.Ornament_ID, Article_Number: o.Article_Number, Item_Type_Name: o.Type_Name, Quantity: 1,
        Gross_Weight: o.Gross_Weight, Net_Gold_Weight: o.Net_Gold_Weight, Stone_Weight: o.Stone_Weight || 0,
        Purity_Code: o.Purity_Code, Gold_Rate_Per_Gram: o.Current_Gold_Rate,
        Making_Charge_Applied: o.Final_Making_Charge_Total, Wastage_Amount_Applied: o.Wastage_Amount || 0,
        Discount_Amount_Applied: o.Discount_Amount || 0, Taxable_Value: o.Taxable_Value,
        GST_Percentage_Applied: 3, GST_Amount: o.GST_Amount, Total_Line_Price: o.Total_Price,
      };
    });

    const totalPrice = items.reduce((s, i) => s + parseFloat(i.Total_Line_Price), 0);
    const redemption = parseFloat(redemptionAmount);
    const extraCash = parseFloat(additionalCashPaid || 0);
    if (redemption > totalPrice + 0.01) {
      return sendError(res, 400, `Redemption amount (₹${redemption.toFixed(2)}) exceeds the selected items' total (₹${totalPrice.toFixed(2)}).`);
    }

    const payments = [{ mode: 'Gold Savings Redemption', amount: redemption, reference: redemptionReference || null }];
    if (extraCash > 0) payments.push({ mode: 'Cash', amount: extraCash });

    const salePayload = {
      items,
      // Attributed to the tenant's main branch rather than left Branch_ID
      // NULL — nothing else about this call carries branch context (no
      // X-Branch-ID header), and a floating NULL-branch sale would be
      // invisible to any branch-scoped report.
      Branch_ID: 'SA_MASTER_001',
      Customer_Name: customerName || 'Walk-in Customer',
      Customer_Mobile: customerMobile || null,
      // tbl_sales_header.Payment_Mode is varchar(20) — too short for the
      // full 'Gold Savings Redemption' label, which is what actually
      // matters for accounting (that exact string lives in the payments[]
      // breakdown row below, keyed into paymentLedgerMap.js). This header
      // field is display-only summary text, never read by postJournal.
      Payment_Mode: 'GSA Redemption',
      Amount_Paid: round2(redemption + extraCash),
      payments,
      Sale_Type: 'Retail',
      Invoice_Type: 'Tax Invoice',
      Notes: notes || `Gold Savings App redemption${redemptionReference ? ` ${redemptionReference}` : ''}`,
    };

    const saleRes = await axios.post(`${SELF_URL}/sales/create`, salePayload, {
      headers: { Authorization: req.headers.authorization },
    });
    // POST /sales/create nests the row under `.sale` (see sales.js's own
    // return: { sale, items, payments, voucherId }), not flat.
    const sale = saleRes.data?.data?.sale;
    return sendSuccess(res, { invoiceNumber: sale.Invoice_Number, saleId: sale.Sale_ID, netPayable: sale.Net_Payable_Amount }, 'Sale created from Gold Savings redemption');
  } catch (err) {
    if (err.response) return sendError(res, err.response.status, err.response.data?.message || 'Sale creation failed.');
    console.error('[GoldSavingsIntegration] redemption-sale error:', err.message);
    return sendError(res, 500, 'Failed to create sale for this redemption.');
  }
});

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

module.exports = router;
