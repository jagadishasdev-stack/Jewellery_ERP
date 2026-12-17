/**
 * Per-customer wholesale pricing agreements — negotiated wastage% per brand and
 * rate per gemstone for a given customer (a "customer" here can be a retail
 * store this tenant supplies wholesale, see tbl_customer_master.Is_Wholesale).
 * Added for the GDSTagPlus Android app's Quotation module, which previously
 * read/wrote this against the old Kumudu PHP backend
 * (getbrandpricing/add_pricelist/getstoneratelist/add_stonerate/brand_validate).
 * See migration 20261103000000_add_dealer_pricing_and_stock_sessions.js.
 */
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const db = require('../db/tenantDb').tenantDb;
const { sendSuccess, sendError, sendValidationError } = require('../utils/response');
const { authenticate, requirePermission } = require('../middleware/auth');

// ─── GET /api/dealer-pricing/brand-pricing/:customerId ────────────────────────
router.get('/brand-pricing/:customerId', authenticate, async (req, res) => {
  try {
    const data = await db('tbl_customer_brand_pricing as cbp')
      .join('tbl_brand_master as b', 'cbp.Brand_ID', 'b.Brand_ID')
      .where({ 'cbp.Tenant_ID': req.user.tenantId, 'cbp.Customer_ID': req.params.customerId })
      .select('cbp.*', 'b.Brand_Name', 'b.Brand_Code')
      .orderBy('b.Brand_Name');
    return sendSuccess(res, data);
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch brand pricing.');
  }
});

// ─── POST /api/dealer-pricing/brand-pricing ────────────────────────────────────
router.post('/brand-pricing', authenticate, requirePermission('sales'), [
  body('Customer_ID').isInt().withMessage('Customer_ID required'),
  body('Brand_ID').isInt().withMessage('Brand_ID required'),
  body('Wastage_Percentage').isFloat({ min: 0 }).withMessage('Wastage_Percentage required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  try {
    const brand = await db('tbl_brand_master')
      .where({ Brand_ID: req.body.Brand_ID, Tenant_ID: req.user.tenantId }).first();
    if (!brand) return sendError(res, 404, 'Brand not found.');
    const wastage = parseFloat(req.body.Wastage_Percentage);
    if (wastage < parseFloat(brand.Min_Wastage_Percentage) || wastage > parseFloat(brand.Max_Wastage_Percentage)) {
      return sendError(res, 422, `Wastage% must be between ${brand.Min_Wastage_Percentage} and ${brand.Max_Wastage_Percentage} for ${brand.Brand_Name}.`);
    }

    const [row] = await db('tbl_customer_brand_pricing')
      .insert({
        Tenant_ID: req.user.tenantId,
        Customer_ID: req.body.Customer_ID,
        Brand_ID: req.body.Brand_ID,
        Wastage_Percentage: wastage,
        Created_By: req.user.username,
      })
      .onConflict(['Tenant_ID', 'Customer_ID', 'Brand_ID'])
      .merge({ Wastage_Percentage: wastage })
      .returning('*');
    return sendSuccess(res, row, 'Brand pricing saved.', 201);
  } catch (err) {
    console.error('Brand pricing save error:', err.message);
    return sendError(res, 500, 'Failed to save brand pricing.');
  }
});

// ─── POST /api/dealer-pricing/validate-brand ───────────────────────────────────
// Checks a proposed wastage% against the brand's allowed band, without saving it
// (old PHP backend's brand_validate — used while the quotation operator is
// typing, before they confirm and it gets saved via brand-pricing above).
router.post('/validate-brand', authenticate, [
  body('Brand_ID').isInt().withMessage('Brand_ID required'),
  body('Wastage_Percentage').isFloat({ min: 0 }).withMessage('Wastage_Percentage required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  try {
    const brand = await db('tbl_brand_master')
      .where({ Brand_ID: req.body.Brand_ID, Tenant_ID: req.user.tenantId }).first();
    if (!brand) return sendError(res, 404, 'Brand not found.');
    const wastage = parseFloat(req.body.Wastage_Percentage);
    const isValid = wastage >= parseFloat(brand.Min_Wastage_Percentage) && wastage <= parseFloat(brand.Max_Wastage_Percentage);
    return sendSuccess(res, {
      isValid,
      brandName: brand.Brand_Name,
      minWastage: brand.Min_Wastage_Percentage,
      maxWastage: brand.Max_Wastage_Percentage,
    });
  } catch (err) {
    return sendError(res, 500, 'Brand validation failed.');
  }
});

// ─── GET /api/dealer-pricing/stone-rate/:customerId ────────────────────────────
router.get('/stone-rate/:customerId', authenticate, async (req, res) => {
  try {
    const data = await db('tbl_customer_stone_rate as csr')
      .join('tbl_gemstone_master as g', 'csr.Stone_ID', 'g.Stone_ID')
      .where({ 'csr.Tenant_ID': req.user.tenantId, 'csr.Customer_ID': req.params.customerId })
      .select('csr.*', 'g.Stone_Name', 'g.Stone_Code')
      .orderBy('g.Stone_Name');
    return sendSuccess(res, data);
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch stone rates.');
  }
});

// ─── GET /api/dealer-pricing/all-stones ────────────────────────────────────────
// Plain gemstone master list (old PHP backend's getallstone) — master.js's own
// /gemstones route is admin-oriented (requires module access); this is the
// simple read-only list the quotation screen's stone picker needs.
router.get('/all-stones', authenticate, async (req, res) => {
  try {
    const data = await db('tbl_gemstone_master').where({ Is_Active: true }).orderBy('Stone_Name');
    return sendSuccess(res, data);
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch stones.');
  }
});

// ─── POST /api/dealer-pricing/stone-rate ───────────────────────────────────────
router.post('/stone-rate', authenticate, requirePermission('sales'), [
  body('Customer_ID').isInt().withMessage('Customer_ID required'),
  body('Stone_ID').isInt().withMessage('Stone_ID required'),
  body('Rate').isFloat({ min: 0 }).withMessage('Rate required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  try {
    const [row] = await db('tbl_customer_stone_rate')
      .insert({
        Tenant_ID: req.user.tenantId,
        Customer_ID: req.body.Customer_ID,
        Stone_ID: req.body.Stone_ID,
        Rate: req.body.Rate,
        Stone_Percentage: req.body.Stone_Percentage || 0,
        Created_By: req.user.username,
      })
      .onConflict(['Tenant_ID', 'Customer_ID', 'Stone_ID'])
      .merge({ Rate: req.body.Rate, Stone_Percentage: req.body.Stone_Percentage || 0 })
      .returning('*');
    return sendSuccess(res, row, 'Stone rate saved.', 201);
  } catch (err) {
    console.error('Stone rate save error:', err.message);
    return sendError(res, 500, 'Failed to save stone rate.');
  }
});

// ─── GET /api/dealer-pricing/beads-detail/:ornamentId/:customerId ─────────────
// Stone/bead value breakdown for one ornament under a specific customer's
// negotiated stone rate (old PHP backend's getbeedsdetails). Falls back to the
// gemstone master's tenant-wide Price_Per_Carat when the customer has no
// override on file.
router.get('/beads-detail/:ornamentId/:customerId', authenticate, async (req, res) => {
  try {
    const ornament = await db('tbl_ornament_master as o')
      .leftJoin('tbl_gemstone_master as g', 'o.Stone_ID', 'g.Stone_ID')
      .where({ 'o.Ornament_ID': req.params.ornamentId, 'o.Tenant_ID': req.user.tenantId })
      .select('o.Ornament_ID', 'o.Article_Number', 'o.RFID_Tag', 'o.Stone_ID', 'o.Number_Of_Stones',
        'o.Total_Stone_Carat', 'g.Stone_Name', 'g.Price_Per_Carat as Default_Rate')
      .first();
    if (!ornament) return sendError(res, 404, 'Ornament not found.');

    let rate = ornament.Default_Rate || 0;
    let stonePercentage = 0;
    if (ornament.Stone_ID) {
      const custRate = await db('tbl_customer_stone_rate')
        .where({ Tenant_ID: req.user.tenantId, Customer_ID: req.params.customerId, Stone_ID: ornament.Stone_ID })
        .first();
      if (custRate) {
        rate = custRate.Rate;
        stonePercentage = custRate.Stone_Percentage;
      }
    }

    const carat = parseFloat(ornament.Total_Stone_Carat || 0);
    const beadsValue = Math.round((carat * parseFloat(rate) * (1 - stonePercentage / 100) + Number.EPSILON) * 100) / 100;

    return sendSuccess(res, {
      ornamentId: ornament.Ornament_ID,
      articleNumber: ornament.Article_Number,
      rfidTag: ornament.RFID_Tag,
      stoneName: ornament.Stone_Name,
      numberOfStones: ornament.Number_Of_Stones,
      totalCarat: carat,
      ratePerCarat: rate,
      stonePercentage,
      beadsValue,
    });
  } catch (err) {
    console.error('Beads detail error:', err.message);
    return sendError(res, 500, 'Failed to compute beads detail.');
  }
});

// ─── POST /api/dealer-pricing/customer-ledger ──────────────────────────────────
// Records a batch of gold-weight/cash transactions for a customer, tied to a
// stocktake session (old PHP backend's save_bindata). Each row in `rows` is one
// quotation line item collected from the customer in this run.
router.post('/customer-ledger', authenticate, requirePermission('sales'), [
  body('customerId').isInt().withMessage('customerId required'),
  body('rows').isArray({ min: 1 }).withMessage('rows[] required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());
  try {
    const customer = await db('tbl_customer_master')
      .where({ Customer_ID: req.body.customerId, Tenant_ID: req.user.tenantId }).first();
    if (!customer) return sendError(res, 404, 'Customer not found.');

    const rows = req.body.rows.map((r) => ({
      Tenant_ID: req.user.tenantId,
      Customer_ID: req.body.customerId,
      Session_ID: req.body.sessionId || null,
      Txn_Type: r.type || null,
      Gross_Weight: r.gross || 0,
      Dust: r.dust || 0,
      Net_Weight: r.net || 0,
      Purity_Percentage: r.purity || 0,
      Touch_Percentage: r.touch || 0,
      Fine_Weight: r.fineWt || 0,
      Rate: r.rate || 0,
      Amount: r.amount || 0,
      Worker: req.user.username,
      Created_By: req.user.username,
    }));
    const inserted = await db('tbl_customer_metal_ledger').insert(rows).returning('*');
    return sendSuccess(res, inserted, 'Collection saved.', 201);
  } catch (err) {
    console.error('Customer ledger save error:', err.message);
    return sendError(res, 500, 'Failed to save collection.');
  }
});

// ─── GET /api/dealer-pricing/customer-ledger/:customerId ──────────────────────
router.get('/customer-ledger/:customerId', authenticate, async (req, res) => {
  try {
    const customer = await db('tbl_customer_master')
      .where({ Customer_ID: req.params.customerId, Tenant_ID: req.user.tenantId }).first();
    if (!customer) return sendError(res, 404, 'Customer not found.');
    const rows = await db('tbl_customer_metal_ledger')
      .where({ Tenant_ID: req.user.tenantId, Customer_ID: req.params.customerId })
      .orderBy('Created_Date', 'desc');
    return sendSuccess(res, {
      customerName: customer.Customer_Name,
      customerCode: customer.Customer_Code,
      statement: rows,
    });
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch customer statement.');
  }
});

// ─── GET /api/dealer-pricing/customer-balance/:customerId ─────────────────────
router.get('/customer-balance/:customerId', authenticate, async (req, res) => {
  try {
    const [totals] = await db('tbl_customer_metal_ledger')
      .where({ Tenant_ID: req.user.tenantId, Customer_ID: req.params.customerId })
      .sum({ closingWt: 'Fine_Weight', closingAmt: 'Amount' });
    return sendSuccess(res, {
      closingWt: parseFloat(totals.closingWt || 0),
      closingAmt: parseFloat(totals.closingAmt || 0),
    });
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch customer balance.');
  }
});

module.exports = router;
