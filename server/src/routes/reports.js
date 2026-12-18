const router = require('express').Router();
const db = require('../db/tenantDb').tenantDb;
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate } = require('../middleware/auth');
const { modeVal, applyStockVisibility, excludeHiddenStockSales } = require('../utils/dataModeFilter');
const { computeClosingReport } = require('../services/closingReportService');
const { getAllowedBranches, requireValidBranch, withBranch } = require('../utils/branchAccess');
const { attachOrnamentStatus } = require('../utils/ornamentStatus');
const { generateClosingReportPDF } = require('../services/pdfService');
const dayjs = require('dayjs');
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ─── GET /api/reports/sales-summary ───────────────────────────────────────────
router.get('/sales-summary', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'fromDate and toDate required.');

  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);

    // Was a manual, unvalidated ?branchId= query param — replaced with the
    // standard X-Branch-ID header + requireValidBranch/withBranch mechanism
    // every other branch-aware report uses (found via audit: the old param
    // had no access check, so a user could pass a branch they weren't
    // actually granted and get its data back).
    let qb = excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId)
      .where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled'), req), req);

    const summary = await qb.select(
      db.raw('COUNT(*) as total_bills'),
      db.raw('SUM("Net_Payable_Amount") as total_revenue'),
      db.raw('SUM("Amount_Paid") as total_collected'),
      db.raw('SUM("Balance_Amount") as total_pending'),
      db.raw('SUM("Discount_Amount") as total_discount'),
      db.raw('SUM("GST_Amount") as total_gst'),
      db.raw('SUM("Total_Gross_Weight") as total_weight'),
      db.raw('SUM("Old_Gold_Exchange_Amount") as total_old_gold')
    ).first();

    const byPaymentMode = await excludeHiddenStockSales(withBranch(db('tbl_sales_payments as sp')
      .join('tbl_sales_header as sh', 'sp.Sale_ID', 'sh.Sale_ID')
      .where('sh.Tenant_ID', tenantId)
      .where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh')
      .groupBy('sp.Payment_Mode')
      .select('sp.Payment_Mode', db.raw('COUNT(DISTINCT "sp"."Sale_ID") as count'), db.raw('SUM("sp"."Amount") as amount'))
      .orderBy('amount', 'desc');

    const bySaleType = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled'), req), req)
      .groupBy('Sale_Type')
      .select('Sale_Type', db.raw('COUNT(*) as count'), db.raw('SUM("Net_Payable_Amount") as amount'));

    const dailyBreakdown = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled'), req), req)
      .groupByRaw(`DATE("Sale_Date")`)
      .select(db.raw(`DATE("Sale_Date") as date`), db.raw('COUNT(*) as bills'), db.raw('SUM("Net_Payable_Amount") as revenue'), db.raw('SUM("GST_Amount") as gst'))
      .orderBy('date');

    return sendSuccess(res, { summary, byPaymentMode, bySaleType, dailyBreakdown });
  } catch (err) {
    console.error('Sales summary error:', err);
    return sendError(res, 500, 'Failed to generate report.');
  }
});

// ─── GET /api/reports/sales-by-metal ───────────────────────────────────────────
// Metal-type segmentation existed only on the STOCK side (inventory-value's
// byMetal) — once something actually sold, there was no way to see "how
// much Gold vs Silver vs Platinum vs Diamond did we sell this month."
// Joins each sale line back to its ornament for Metal_Type; a line with no
// Ornament_ID (a manual/adjustment line) or an ornament since deleted
// falls under 'Unknown' rather than being silently dropped.
router.get('/sales-by-metal', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'fromDate and toDate required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);

    const byMetal = await excludeHiddenStockSales(withBranch(db('tbl_sales_details as sd')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .leftJoin('tbl_ornament_master as o', 'sd.Ornament_ID', 'o.Ornament_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw('DATE("sh"."Sale_Date") BETWEEN ? AND ?', [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh')
      .groupBy(db.raw(`COALESCE("o"."Metal_Type", 'Unknown')`))
      .select(
        db.raw(`COALESCE("o"."Metal_Type", 'Unknown') as "Metal_Type"`),
        db.raw('COUNT(*) as pieces_sold'),
        db.raw('SUM("sd"."Gross_Weight") as total_weight'),
        db.raw('SUM("sd"."Total_Line_Price") as total_revenue')
      )
      .orderBy('total_revenue', 'desc');

    const [overall] = await excludeHiddenStockSales(withBranch(db('tbl_sales_details as sd')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw('DATE("sh"."Sale_Date") BETWEEN ? AND ?', [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh')
      .select(db.raw('COUNT(*) as pieces_sold'), db.raw('SUM("sd"."Gross_Weight") as total_weight'), db.raw('SUM("sd"."Total_Line_Price") as total_revenue'));

    return sendSuccess(res, { fromDate, toDate, overall, byMetal });
  } catch (err) { console.error('Sales-by-metal error:', err.message); return sendError(res, 500, 'Failed to generate sales-by-metal report.'); }
});

// ─── GET /api/reports/inventory-value ─────────────────────────────────────────
// ?metalType=Gold|Silver|Platinum|Diamond gives an ISOLATED report scoped to
// just that metal — overall totals AND the item-type breakdown both narrow
// to it, so a tenant can pull "just my Gold stock" (or Silver/Platinum/
// Diamond) as its own report. byMetal is always returned unfiltered
// (regardless of ?metalType) so the segmented totals across all four are
// visible at a glance even while drilled into one.
router.get('/inventory-value', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { metalType } = req.query;

    // Fine weight (pure-gold-equivalent) sum — previously nowhere in the
    // schema at all. Derived the same way as ornaments.js's per-item
    // Fine_Weight: Net_Gold_Weight × Purity% ; joined here to be summed
    // rather than selected per row.
    const fineWeightExpr = 'SUM("o"."Net_Gold_Weight" * COALESCE("p"."Percentage", 100) / 100) as total_fine_weight';

    let byTypeQb = withBranch(db('tbl_ornament_master as o')
      .join('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
      .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
      .where('o.Tenant_ID', tenantId)
      .where('o.Is_Active', true)
      .where('o.Is_Sold', false), req, 'o.Branch_ID')
      .groupBy('t.Type_Name', 't.Type_Code')
      .select('t.Type_Name', 't.Type_Code', db.raw('COUNT(*) as count'), db.raw('SUM("Gross_Weight") as total_weight'), db.raw('SUM("Total_Price") as total_mrp'), db.raw('SUM("Purchase_Cost") as total_cost'), db.raw(fineWeightExpr))
      .orderBy('total_mrp', 'desc');
    if (metalType) byTypeQb = byTypeQb.where('o.Metal_Type', metalType);
    const byType = await applyStockVisibility(byTypeQb, req, 'o');

    let byMetalQb = withBranch(db('tbl_ornament_master as o')
      .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
      .where('o.Tenant_ID', tenantId).where('o.Is_Active', true).where('o.Is_Sold', false), req, 'o.Branch_ID')
      .groupBy('o.Metal_Type')
      .select('o.Metal_Type', db.raw('COUNT(*) as count'), db.raw('SUM("Gross_Weight") as total_weight'), db.raw('SUM("Total_Price") as total_mrp'), db.raw('SUM("Purchase_Cost") as total_cost'), db.raw(fineWeightExpr))
      .orderBy('total_mrp', 'desc');
    const byMetal = await applyStockVisibility(byMetalQb, req, 'o');

    let overallQb = withBranch(db('tbl_ornament_master as o')
      .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
      .where('o.Tenant_ID', tenantId).where('o.Is_Active', true).where('o.Is_Sold', false), req, 'o.Branch_ID')
      .select(db.raw('COUNT(*) as total_pieces'), db.raw('SUM("Gross_Weight") as total_weight'), db.raw('SUM("Total_Price") as total_mrp'), db.raw('SUM("Purchase_Cost") as total_cost'), db.raw(fineWeightExpr));
    if (metalType) overallQb = overallQb.where('o.Metal_Type', metalType);
    const overall = await applyStockVisibility(overallQb, req, 'o').first();

    return sendSuccess(res, { overall, byType, byMetal });
  } catch (err) {
    return sendError(res, 500, 'Failed to generate inventory report.');
  }
});

// ─── GET /api/reports/karigar-summary ─────────────────────────────────────────
router.get('/karigar-summary', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const summary = await withBranch(db('tbl_issue_to_karigar as i')
      .join('tbl_vendor_master as v', 'i.Karigar_ID', 'v.Vendor_ID')
      .where('i.Tenant_ID', tenantId)
      .where('i.Data_Mode', dm), req, 'i.Branch_ID')
      .groupBy('v.Vendor_Name', 'v.Vendor_Code', 'i.Status')
      .select('v.Vendor_Name', 'v.Vendor_Code', 'i.Status', db.raw('COUNT(*) as issues'), db.raw('SUM("Gold_Weight_Issued") as total_issued'), db.raw('SUM("Returned_Weight") as total_returned'), db.raw('SUM("Gold_Weight_Issued" - "Returned_Weight") as pending_weight'))
      .orderBy('v.Vendor_Name');
    return sendSuccess(res, summary);
  } catch (err) {
    return sendError(res, 500, 'Failed to generate karigar report.');
  }
});

// ─── GET /api/reports/customer-ledger/:id ─────────────────────────────────────
router.get('/customer-ledger/:id', authenticate, requireValidBranch, async (req, res) => {
  try {
    const dm = modeVal(req);
    const sales = await excludeHiddenStockSales(withBranch(db('tbl_sales_header as s')
      .leftJoin('tbl_sales_details as d', 's.Sale_ID', 'd.Sale_ID')
      .where('s.Customer_ID', req.params.id)
      .where('s.Tenant_ID', req.user.tenantId)
      .where('s.Data_Mode', dm), req, 's.Branch_ID'), req, 's')
      .orderBy('s.Sale_Date', 'desc')
      .select('s.Sale_ID', 's.Invoice_Number', 's.Sale_Date', 's.Net_Payable_Amount', 's.Amount_Paid', 's.Balance_Amount', 's.Payment_Mode', 's.Payment_Status', db.raw('COUNT(d."Detail_ID") as item_count'), db.raw('SUM(d."Gross_Weight") as total_weight'))
      .groupBy('s.Sale_ID', 's.Invoice_Number', 's.Sale_Date', 's.Net_Payable_Amount', 's.Amount_Paid', 's.Balance_Amount', 's.Payment_Mode', 's.Payment_Status');
    const totals = {
      total_purchases: sales.length,
      total_value:   sales.reduce((s, r) => s + parseFloat(r.Net_Payable_Amount || 0), 0),
      total_paid:    sales.reduce((s, r) => s + parseFloat(r.Amount_Paid || 0), 0),
      total_pending: sales.reduce((s, r) => s + parseFloat(r.Balance_Amount || 0), 0),
    };
    return sendSuccess(res, { sales, totals });
  } catch (err) {
    return sendError(res, 500, 'Failed to generate customer ledger.');
  }
});

// ─── GET /api/reports/counter-summary ────────────────────────────────────────
router.get('/counter-summary', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const counterStats = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled'), req), req)
      .groupByRaw('"Counter_ID", "Counter_Name", "Operator_Name"')
      .select(
        db.raw('COALESCE("Counter_Name", \'Walk-in\') AS counter'),
        db.raw('COALESCE("Operator_Name", \'Unknown\') AS operator'),
        db.raw('COUNT(*) AS total_bills'),
        db.raw('SUM("Net_Payable_Amount") AS total_revenue'),
        db.raw('SUM("Amount_Paid") AS total_collected'),
        db.raw('SUM("GST_Amount") AS total_gst'),
        db.raw('SUM("Discount_Amount") AS total_discount'),
        db.raw('SUM("Total_Gross_Weight") AS total_weight'),
        db.raw('COUNT(CASE WHEN "Payment_Mode" = \'Cash\' THEN 1 END) AS cash_bills'),
        db.raw('COUNT(CASE WHEN "Payment_Mode" = \'UPI\' THEN 1 END) AS upi_bills'),
        db.raw('COUNT(CASE WHEN "Payment_Mode" = \'Card\' THEN 1 END) AS card_bills')
      ).orderBy('total_revenue', 'desc');
    return sendSuccess(res, { counterStats, fromDate, toDate });
  } catch (err) {
    console.error('Counter summary error:', err);
    return sendError(res, 500, 'Failed to generate counter report.');
  }
});

// Branch filter here is legitimate, not a suppression risk: branches can
// carry their own GST_No (tbl_branch_master), so a per-branch GST summary
// is the correct report for a business with more than one GST
// registration — nothing is excluded from the real sales register, "All
// Branches" still shows the complete tenant-wide figure.
// GSTR-1 needs the CGST/SGST/IGST split (columns already existed on
// tbl_sales_header — added for exactly this — but this route only ever
// returned one blended total_gst), a B2B/B2C split (GST-registered
// customers file differently), and a real per-row tax rate on the HSN
// summary instead of one hardcoded gstRate:3 slapped on every invoice
// regardless of what it was actually billed at (found via audit).
// Deliberately NOT a full GSTR-1 JSON export (B2CL/B2CS threshold
// splitting, place-of-supply codes, the GSTN upload format) — that's a
// real, separate feature; this gets the underlying numbers right first.
router.get('/gst-summary', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const gstData = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled').where('Invoice_Type', 'Tax Invoice'), req), req)
      .select(
        db.raw('SUM("Subtotal_Amount") as taxable_value'), db.raw('SUM("GST_Amount") as total_gst'),
        db.raw('SUM("CGST_Amount") as total_cgst'), db.raw('SUM("SGST_Amount") as total_sgst'), db.raw('SUM("IGST_Amount") as total_igst'),
        db.raw('SUM("Net_Payable_Amount") as total_invoice_value'), db.raw('COUNT(*) as invoice_count')
      )
      .first();

    // B2B vs B2C — a GST-registered customer (real GST_No on file) files
    // under B2B; everyone else is B2C. Two distinct queries rather than a
    // single GROUP BY so each side's own invoice_count/taxable_value stay
    // simple aggregates, not a join fan-out against sales_details below.
    let b2bQb = db('tbl_sales_header as sh')
      .join('tbl_customer_master as c', 'sh.Customer_ID', 'c.Customer_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled').where('sh.Invoice_Type', 'Tax Invoice')
      .whereNotNull('c.GST_No').where('c.GST_No', '!=', '');
    b2bQb = withBranch(b2bQb, req, 'sh.Branch_ID');
    const b2b = await excludeHiddenStockSales(b2bQb, req, 'sh')
      .select(db.raw('SUM("sh"."Subtotal_Amount") as taxable_value'), db.raw('SUM("sh"."GST_Amount") as gst_amount'), db.raw('COUNT(*) as invoice_count'))
      .first();
    let b2cQb = db('tbl_sales_header as sh')
      .leftJoin('tbl_customer_master as c', 'sh.Customer_ID', 'c.Customer_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled').where('sh.Invoice_Type', 'Tax Invoice')
      .where((b) => b.whereNull('c.GST_No').orWhere('c.GST_No', ''));
    b2cQb = withBranch(b2cQb, req, 'sh.Branch_ID');
    const b2c = await excludeHiddenStockSales(b2cQb, req, 'sh')
      .select(db.raw('SUM("sh"."Subtotal_Amount") as taxable_value'), db.raw('SUM("sh"."GST_Amount") as gst_amount'), db.raw('COUNT(*) as invoice_count'))
      .first();

    const hsnSummary = await excludeHiddenStockSales(withBranch(db('tbl_sales_details as sd')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .leftJoin('tbl_item_type_master as t', db.raw(`sd."Item_Type_Name" = t."Type_Name"`))
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh')
      // sd.HSN_Code is the real captured snapshot (added after this route
      // was first built) — preferred over the name-match join, which is
      // now only a fallback for sales rows that predate it.
      .groupByRaw(`COALESCE("sd"."HSN_Code", "t"."HSN_Code", '7113'), "sd"."GST_Percentage_Applied"`)
      .select(db.raw(`COALESCE("sd"."HSN_Code", "t"."HSN_Code", '7113') as hsn_code`), 'sd.GST_Percentage_Applied', db.raw('SUM("sd"."Taxable_Value") as taxable_value'), db.raw('SUM("sd"."GST_Amount") as gst_amount'), db.raw('COUNT(*) as items'), db.raw(`'PCS' as uqc`))
      .catch(() => []);
    return sendSuccess(res, {
      ...gstData,
      b2b: { taxable_value: b2b.taxable_value || 0, gst_amount: b2b.gst_amount || 0, invoice_count: parseInt(b2b.invoice_count) || 0 },
      b2c: { taxable_value: b2c.taxable_value || 0, gst_amount: b2c.gst_amount || 0, invoice_count: parseInt(b2c.invoice_count) || 0 },
      hsnSummary, fromDate, toDate,
    });
  } catch (err) {
    return sendError(res, 500, 'Failed to generate GST report.');
  }
});

// ─── GET /api/reports/gstr1 ─────────────────────────────────────────────────────
// The gst-summary route above deliberately stopped short of this ("that's
// a real, separate feature") — this is that feature: the actual GSTR-1
// return tables (B2B, B2CL, B2CS, HSN summary, document summary), built
// to match the return's own structure closely enough for an accountant
// to file from directly or cross-check against the GST portal/offline
// utility. This is NOT a GSTN-schema JSON upload file — the real portal
// format has extensive validation rules (state codes, POS codes, exact
// field names) this doesn't attempt to replicate; see HelpCenterPage's
// own existing guidance ("the numbers are ready, filing itself is not
// automatic"). Place of Supply is the customer's raw State text, not the
// 2-digit GST state code the portal expects — a real limitation, not an
// oversight, since no state-code mapping table exists in this schema.
const B2CL_THRESHOLD = 250000;
// GSTR-1/3B must always reflect every taxable sale, full stop — this is the
// return an accountant actually files, so it can never be allowed to depend
// on which Data_Mode screen happened to be open when a sale was entered, or
// silently drop hidden-stock revenue the way the Sales Floor's other
// day-to-day reports deliberately do (see dataModeFilter's
// excludeHiddenStockSales — that exclusion is correct for those views, but
// wrong here). `scope=hidden` is a read-only breakdown of just the hidden-stock
// portion of that same complete total, for internal tracking — it is never
// a smaller alternative return, since the default/unscoped call above it is
// what must actually get filed.
router.get('/gstr1', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, scope } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;

    let salesQb = db('tbl_sales_header as sh')
      .leftJoin('tbl_customer_master as c', 'sh.Customer_ID', 'c.Customer_ID')
      .where('sh.Tenant_ID', tenantId)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled').where('sh.Invoice_Type', 'Tax Invoice');
    salesQb = withBranch(salesQb, req, 'sh.Branch_ID');
    if (scope === 'hidden') salesQb = salesQb.where('sh.Contains_Hidden_Stock', true);
    const sales = await salesQb
      .select(
        'sh.Sale_ID', 'sh.Invoice_Number', 'sh.Sale_Date', 'sh.Net_Payable_Amount', 'sh.Subtotal_Amount',
        'sh.GST_Amount', 'sh.CGST_Amount', 'sh.SGST_Amount', 'sh.IGST_Amount', 'sh.Is_Interstate',
        'c.GST_No', 'c.Customer_Name', 'c.State'
      )
      .orderBy('sh.Sale_Date', 'asc');

    const b2b = [], b2cl = [], b2csMap = new Map();
    for (const s of sales) {
      const taxableValue = round2(parseFloat(s.Subtotal_Amount || 0));
      const cgst = round2(parseFloat(s.CGST_Amount || 0));
      const sgst = round2(parseFloat(s.SGST_Amount || 0));
      const igst = round2(parseFloat(s.IGST_Amount || 0));
      const rate = taxableValue > 0 ? round2(((cgst + sgst + igst) / taxableValue) * 100) : 0;
      const placeOfSupply = s.State || 'Unknown';
      const isRegistered = !!(s.GST_No && s.GST_No.trim());

      if (isRegistered) {
        b2b.push({
          gstin: s.GST_No, receiver_name: s.Customer_Name, invoice_number: s.Invoice_Number,
          invoice_date: s.Sale_Date, invoice_value: round2(parseFloat(s.Net_Payable_Amount || 0)),
          place_of_supply: placeOfSupply, reverse_charge: 'N', invoice_type: 'Regular B2B',
          rate, taxable_value: taxableValue, cgst, sgst, igst,
        });
      } else if (s.Is_Interstate && parseFloat(s.Net_Payable_Amount || 0) > B2CL_THRESHOLD) {
        b2cl.push({
          invoice_number: s.Invoice_Number, invoice_date: s.Sale_Date,
          invoice_value: round2(parseFloat(s.Net_Payable_Amount || 0)),
          place_of_supply: placeOfSupply, rate, taxable_value: taxableValue, igst,
        });
      } else {
        const key = `${placeOfSupply}|${rate}`;
        const existing = b2csMap.get(key) || { place_of_supply: placeOfSupply, rate, type: 'OE', taxable_value: 0, cgst: 0, sgst: 0, igst: 0, invoice_count: 0 };
        existing.taxable_value = round2(existing.taxable_value + taxableValue);
        existing.cgst = round2(existing.cgst + cgst);
        existing.sgst = round2(existing.sgst + sgst);
        existing.igst = round2(existing.igst + igst);
        existing.invoice_count += 1;
        b2csMap.set(key, existing);
      }
    }
    const b2cs = Array.from(b2csMap.values()).sort((a, b) => a.place_of_supply.localeCompare(b.place_of_supply));

    // HSN summary — sd.HSN_Code is now a real captured snapshot (taken at
    // sale time from the ornament, itself snapshotted at creation time);
    // the Ornament_ID -> Type_ID -> HSN_Code FK chain is kept only as a
    // fallback for sales rows that predate that column.
    let hsnQb = db('tbl_sales_details as sd')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .leftJoin('tbl_ornament_master as o', 'sd.Ornament_ID', 'o.Ornament_ID')
      .leftJoin('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
      .where('sh.Tenant_ID', tenantId)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled').where('sh.Invoice_Type', 'Tax Invoice');
    hsnQb = withBranch(hsnQb, req, 'sh.Branch_ID');
    if (scope === 'hidden') hsnQb = hsnQb.where('sh.Contains_Hidden_Stock', true);
    const hsnSummary = await hsnQb
      .groupByRaw(`COALESCE("sd"."HSN_Code", "t"."HSN_Code", '7113'), "sd"."GST_Percentage_Applied"`)
      .select(
        db.raw(`COALESCE("sd"."HSN_Code", "t"."HSN_Code", '7113') as hsn_code`), 'sd.GST_Percentage_Applied as rate',
        db.raw(`'NOS' as uqc`), db.raw('COUNT(*) as total_quantity'),
        db.raw('SUM("sd"."Taxable_Value") as taxable_value'), db.raw('SUM("sd"."GST_Amount") as total_gst')
      )
      .catch(() => []);

    // Document summary — Invoice_Number is a formatted string (not a bare
    // sequence), so "from/to" is chronological first/last within the
    // period, not a numeric range.
    const cancelledCount = await (async () => {
      let qb = db('tbl_sales_header').where({ Tenant_ID: tenantId, Payment_Status: 'Cancelled' })
        .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate]);
      qb = withBranch(qb, req);
      if (scope === 'hidden') qb = qb.where('Contains_Hidden_Stock', true);
      const [row] = await qb.count('Sale_ID as c');
      return parseInt(row.c) || 0;
    })();
    const docSummary = {
      nature_of_document: 'Invoice for outward supply',
      from_invoice: sales[0]?.Invoice_Number || null,
      to_invoice: sales[sales.length - 1]?.Invoice_Number || null,
      total_count: sales.length,
      cancelled_count: cancelledCount,
    };

    return sendSuccess(res, { b2b, b2cl, b2cs, hsnSummary, docSummary, fromDate, toDate, scope: scope === 'hidden' ? 'hidden' : 'all' });
  } catch (err) {
    console.error('GSTR-1 report error:', err);
    return sendError(res, 500, 'Failed to generate GSTR-1 report.');
  }
});

// ─── GET /api/reports/gstr3b ────────────────────────────────────────────────────
// Section 3.1 (outward taxable supplies) and section 4 (ITC available) —
// the two sections that actually need real ledger/sales data. Sections
// covering exempt/nil-rated/non-GST supplies and reverse-charge inward
// supplies are always 0 for a standard retail jewellery business model,
// so they're returned as fixed 0 rather than fabricated from data that
// doesn't exist in this schema (there is no exempt-supply concept
// anywhere in sales.js).
//
// Same completeness rule as /gstr1 above: always every taxable sale by
// default (the number that actually gets filed), never gated by Data_Mode
// or hidden-stock status. `scope=hidden` is the read-only hidden-stock-only
// breakdown of that same total.
router.get('/gstr3b', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, scope } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;

    let outwardQb = db('tbl_sales_header')
      .where({ Tenant_ID: tenantId, Invoice_Type: 'Tax Invoice' })
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled');
    outwardQb = withBranch(outwardQb, req);
    if (scope === 'hidden') outwardQb = outwardQb.where('Contains_Hidden_Stock', true);
    const [outward] = await outwardQb
      .select(
        db.raw('SUM("Subtotal_Amount") as taxable_value'), db.raw('SUM("CGST_Amount") as cgst'),
        db.raw('SUM("SGST_Amount") as sgst'), db.raw('SUM("IGST_Amount") as igst')
      );

    // ITC available — same Output-vs-Input netting the Balance Sheet's
    // gstPayable already does (see /financial route above), but ITC here
    // is the Input side alone, for the period only (not cumulative).
    const accounts = await db('tbl_chart_of_accounts').where({ Tenant_ID: tenantId, Is_Active: true });
    const byName = Object.fromEntries(accounts.map((a) => [a.Account_Name, a]));
    const entries = await db('tbl_accounting_entries as e')
      .join('tbl_accounting_journal as j', 'e.Journal_ID', 'j.Journal_ID')
      .where('e.Tenant_ID', tenantId)
      .whereRaw(`DATE("j"."Entry_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .select('e.Account_ID', 'e.Entry_Type', 'e.Amount');
    const itcFor = (accountName) => {
      const id = byName[accountName]?.Account_ID;
      if (!id) return 0;
      return round2(entries.filter((e) => e.Account_ID === id)
        .reduce((s, e) => s + (e.Entry_Type === 'Dr' ? 1 : -1) * parseFloat(e.Amount), 0));
    };
    const itcCgst = itcFor('Input CGST Account');
    const itcSgst = itcFor('Input SGST Account');
    const itcIgst = itcFor('Input IGST Account');

    const outwardCgst = round2(parseFloat(outward.cgst || 0));
    const outwardSgst = round2(parseFloat(outward.sgst || 0));
    const outwardIgst = round2(parseFloat(outward.igst || 0));

    return sendSuccess(res, {
      outward_taxable_supplies: {
        taxable_value: round2(parseFloat(outward.taxable_value || 0)),
        igst: outwardIgst, cgst: outwardCgst, sgst: outwardSgst, cess: 0,
      },
      outward_zero_rated: 0, outward_nil_exempt: 0, inward_reverse_charge: 0,
      itc_available: { igst: itcIgst, cgst: itcCgst, sgst: itcSgst, cess: 0 },
      itc_reversed: 0,
      net_itc: { igst: itcIgst, cgst: itcCgst, sgst: itcSgst },
      tax_payable: {
        igst: round2(Math.max(0, outwardIgst - itcIgst)),
        cgst: round2(Math.max(0, outwardCgst - itcCgst)),
        sgst: round2(Math.max(0, outwardSgst - itcSgst)),
      },
      fromDate, toDate, scope: scope === 'hidden' ? 'hidden' : 'all',
    });
  } catch (err) {
    console.error('GSTR-3B report error:', err);
    return sendError(res, 500, 'Failed to generate GSTR-3B report.');
  }
});

// ─── GET /api/reports/item-wise-sales ─────────────────────────────────────────
router.get('/item-wise-sales', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, classification } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    let qb = withBranch(db('tbl_sales_details as sd')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID');
    // Optional operational filter (Special Stock spec, section 19) — this
    // narrows which rows are SHOWN, nothing more. It joins the ornament's
    // CURRENT Stock_Classification (a display tag that can be changed
    // after the sale), not a snapshot taken at sale time, so it's an
    // operational convenience, not a historical/audit record. Never
    // excludes anything from the underlying sales/accounting data itself —
    // that's a completely separate, unaffected table this filter doesn't touch.
    if (classification) {
      qb = qb.join('tbl_ornament_master as o', 'sd.Ornament_ID', 'o.Ornament_ID')
        .where('o.Stock_Classification', classification);
    }
    const data = await excludeHiddenStockSales(qb, req, 'sh')
      .groupBy('sd.Item_Type_Name')
      .select('sd.Item_Type_Name as Type_Name', db.raw('COUNT(*) as qty_sold'), db.raw('SUM("sd"."Gross_Weight") as total_weight'), db.raw('SUM("sd"."Total_Line_Price") as revenue'), db.raw('SUM("sd"."GST_Amount") as gst'))
      .orderBy('revenue', 'desc');
    return sendSuccess(res, data);
  } catch (err) {
    return sendError(res, 500, 'Failed to generate item-wise sales report.');
  }
});

// ─── GET /api/reports/sales-returns ───────────────────────────────────────────
router.get('/sales-returns', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const data = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .where('Payment_Status', 'Cancelled')
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate]), req), req)
      .orderBy('Sale_Date', 'desc');
    return sendSuccess(res, data);
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

// ─── GET /api/reports/branch-wise-sales ───────────────────────────────────────
// This report's own purpose is comparing branches side by side, so unlike
// most reports here it's meant to keep showing every branch's row when
// "All Branches" is selected — requireValidBranch/withBranch already do
// exactly that (no-op on 'ALL', and a restricted-access user gets 403 on
// 'ALL' before reaching this handler at all, same as everywhere else).
router.get('/branch-wise-sales', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const data = await excludeHiddenStockSales(withBranch(db('tbl_sales_header as s')
      .leftJoin('tbl_branch_master as b', 's.Branch_ID', 'b.Branch_ID')
      .where('s.Tenant_ID', tenantId).where('s.Data_Mode', dm)
      .whereRaw(`DATE("s"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('s.Payment_Status', 'Cancelled'), req, 's.Branch_ID'), req, 's')
      .groupByRaw('"s"."Branch_ID", COALESCE("b"."Branch_Name", \'Main Branch\')')
      .select(db.raw('COALESCE("b"."Branch_Name", \'Main Branch\') as branch_name'), db.raw('COUNT(*) as total_bills'), db.raw('SUM("s"."Net_Payable_Amount") as total_revenue'), db.raw('SUM("s"."GST_Amount") as total_gst'), db.raw('SUM("s"."Amount_Paid") as total_collected'))
      .orderBy('total_revenue', 'desc');
    return sendSuccess(res, data);
  } catch (err) { return sendError(res, 500, 'Failed to generate branch report.'); }
});

// ─── GET /api/reports/item-movement ───────────────────────────────────────────
router.get('/item-movement', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const { metalType } = req.query;
    const thirtyDaysAgo = dayjs().subtract(30, 'day').format('YYYY-MM-DD'); // local (IST) day, not toISOString()'s UTC one

    let unsoldQb = withBranch(db('tbl_ornament_master as o')
      .leftJoin('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
      .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
      .where('o.Tenant_ID', tenantId)
      .where('o.Is_Active', true).where('o.Is_Sold', false), req, 'o.Branch_ID')
      .select('o.Ornament_ID', 'o.Article_Number', 'o.Metal_Type', db.raw('COALESCE("t"."Type_Name", \'Unknown\') as "Type_Name"'), db.raw('COALESCE("p"."Purity_Code", \'-\') as "Purity_Code"'), 'o.Gross_Weight', 'o.Total_Price', db.raw(`ROUND(EXTRACT(EPOCH FROM (NOW() - "o"."Created_Date")) / 86400) as days_in_stock`), db.raw('0 as sold_last_30_days'));
    if (metalType) unsoldQb = unsoldQb.where('o.Metal_Type', metalType);
    const unsold = await applyStockVisibility(unsoldQb, req, 'o');

    const recentSales = await excludeHiddenStockSales(withBranch(db('tbl_sales_details as sd')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") >= ?`, [thirtyDaysAgo])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh')
      .groupBy('sd.Item_Type_Name')
      .select('sd.Item_Type_Name', db.raw('COUNT(*) as sold_count'));

    const salesMap = Object.fromEntries(recentSales.map(r => [r.Item_Type_Name, parseInt(r.sold_count)]));
    const enriched = unsold.map(item => ({ ...item, days_in_stock: Math.round(parseFloat(item.days_in_stock || 0)), sold_last_30_days: salesMap[item.Type_Name] || 0 }));
    return sendSuccess(res, enriched);
  } catch (err) {
    console.error('Item movement error:', err.message);
    return sendError(res, 500, `Failed to generate movement report: ${err.message}`);
  }
});

// ─── GET /api/reports/barcode-report ──────────────────────────────────────────
// Previously missing entirely — barcode generation/reprint existed (Label
// Designer, printBarcodeLabel) but there was no searchable list of every
// tag ever created. This is that list: one row per ornament, its barcode
// (Article_Number), and whether/when it was last actually printed (from
// tbl_print_log, Printer_Role='barcode' — the same log Print History uses).
router.get('/barcode-report', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { search, status, metalType, fromDate, toDate } = req.query;

    // Data_Mode filtering is handled by applyStockVisibility() below, which
    // has its own mode-specific inclusive rules (e.g. Full Inventory also
    // sees Sales Floor stock) — adding a plain .where('Data_Mode', ...) here
    // too would double-filter and silently narrow that back down.
    let qb = withBranch(db('tbl_ornament_master as o')
      .leftJoin('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
      .leftJoin('tbl_design_master as d', 'o.Design_ID', 'd.Design_ID')
      .leftJoin('tbl_purity_master as p', 'o.Purity_ID', 'p.Purity_ID')
      .where('o.Tenant_ID', tenantId), req, 'o.Branch_ID');

    if (search) qb = qb.where('o.Article_Number', 'ilike', `%${search}%`);
    if (metalType) qb = qb.where('o.Metal_Type', metalType);
    if (fromDate) qb = qb.whereRaw('DATE("o"."Created_Date") >= ?', [fromDate]);
    if (toDate) qb = qb.whereRaw('DATE("o"."Created_Date") <= ?', [toDate]);
    if (status === 'sold') qb = qb.where('o.Is_Sold', true);
    else if (status === 'available') qb = qb.where('o.Is_Sold', false).where('o.Is_Stock_Available', true);
    // Is_Reserved was repurposed/renamed to Is_On_Approval when the
    // Approval module was built (see 20260719132658_create_approval_module.js)
    // — there's no separate "reserved for a customer" concept on stock today.
    else if (status === 'on_approval') qb = qb.where('o.Is_On_Approval', true);

    // Not awaited here — applyStockVisibility() is synchronous and returns
    // a chainable builder, but a Knex builder is also "thenable"; awaiting
    // it here would execute the query early (before .select()/.orderBy()
    // are added below) and resolve to rows instead of a builder.
    qb = applyStockVisibility(qb, req, 'o');

    const rows = await qb
      .select(
        'o.Ornament_ID', 'o.Article_Number', 'o.Metal_Type', 'o.Gross_Weight', 'o.Created_Date',
        'o.Is_Sold', 'o.Is_On_Approval', 'o.Is_On_Display', 'o.Is_Stock_Available',
        db.raw('COALESCE("t"."Type_Name", \'Unknown\') as "Type_Name"'),
        db.raw('COALESCE("d"."Design_Name", \'-\') as "Design_Name"'),
        db.raw('COALESCE("p"."Purity_Code", \'-\') as "Purity_Code"'),
      )
      .orderBy('o.Created_Date', 'desc')
      .limit(2000); // a hard page cap, not a silent one — surfaced in the response below

    const articleNumbers = rows.map(r => r.Article_Number);
    const lastPrints = articleNumbers.length
      ? await db('tbl_print_log')
          .where('Tenant_ID', tenantId).where('Printer_Role', 'barcode')
          .whereIn('Document_Number', articleNumbers)
          .select('Document_Number', 'Printed_Date', 'Status')
          .orderBy('Printed_Date', 'desc')
      : [];
    // Keep only the latest attempt per barcode (query above is already
    // newest-first, so the first occurrence per key wins).
    const lastPrintMap = {};
    for (const p of lastPrints) {
      if (!lastPrintMap[p.Document_Number]) lastPrintMap[p.Document_Number] = p;
    }

    // Shared with ornaments.js's own list/detail routes (utils/
    // ornamentStatus.js) — one authoritative Status derivation, not two
    // hand-maintained copies that could drift. Now also picks up "In
    // Transfer" for free, which this route's own inline version didn't
    // have.
    const withStatus = await attachOrnamentStatus(rows, tenantId);
    let enriched = withStatus.map(r => ({
      ...r,
      Last_Printed_Date: lastPrintMap[r.Article_Number]?.Printed_Date || null,
      Last_Print_Status: lastPrintMap[r.Article_Number]?.Status || null,
    }));
    // "In Transfer" isn't a stored column — it's only knowable after
    // attachOrnamentStatus runs, so unlike sold/available/on_approval
    // above this filters the already-enriched array rather than the SQL
    // query. Fine at this route's existing 2000-row cap.
    if (status === 'in_transfer') enriched = enriched.filter(r => r.Status === 'In Transfer');

    return sendSuccess(res, { items: enriched, truncated: rows.length === 2000 });
  } catch (err) {
    console.error('Barcode report error:', err.message);
    return sendError(res, 500, `Failed to generate barcode report: ${err.message}`);
  }
});

// ─── GET /api/reports/financial ───────────────────────────────────────────────
// This used to be computed as a rough approximation straight off
// tbl_sales_header/tbl_purchase_header — no real double-entry behind it,
// receivables/advances/scheme liabilities hardcoded to 0, GST payable
// meant "collected" with no input-credit offset at all. Now backed by the
// real Chart of Accounts / journal engine (utils/accountingEngine.js,
// server/src/routes/accounting.js has the equivalent per-report endpoints
// this reuses the same underlying tables for) — same response shape the
// frontend already expects, so no frontend change was needed for this to
// become real.
router.get('/financial', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);

    const accounts = await db('tbl_chart_of_accounts').where({ Tenant_ID: tenantId, Is_Active: true });
    const byName = Object.fromEntries(accounts.map((a) => [a.Account_Name, a]));

    // Every journal entry for this tenant, ever — cheap enough at this
    // scale, and needed both for the period's books and for balances
    // computed as-of the period end (which include everything up to
    // then, not just entries strictly inside the date range). Branch_ID
    // lives on the journal (tbl_accounting_journal), not the entry line,
    // so withBranch filters via the join, same as every other route here
    // that reaches accounting entries through their journal.
    const allEntries = await withBranch(db('tbl_accounting_entries as e')
      .join('tbl_accounting_journal as j', 'e.Journal_ID', 'j.Journal_ID')
      .where({ 'e.Tenant_ID': tenantId }), req, 'j.Branch_ID')
      .select('e.Account_ID', 'e.Entry_Type', 'e.Amount', 'e.Narration', 'j.Journal_Number', 'j.Entry_Date', 'j.Source_Type', 'j.Reference');

    const inWindow = allEntries.filter((e) => {
      const d = e.Entry_Date instanceof Date ? e.Entry_Date.toISOString().slice(0, 10) : String(e.Entry_Date).slice(0, 10);
      return d >= fromDate && d <= toDate;
    });
    const upToWindowEnd = allEntries.filter((e) => {
      const d = e.Entry_Date instanceof Date ? e.Entry_Date.toISOString().slice(0, 10) : String(e.Entry_Date).slice(0, 10);
      return d <= toDate;
    });

    const naturalSide = (account) => (['Assets', 'Expenses'].includes(account.Account_Group) ? 'Dr' : 'Cr');
    const balanceAsOf = (entries, accountNames) => {
      const ids = accountNames.map((n) => byName[n]?.Account_ID).filter(Boolean);
      let total = 0;
      for (const e of entries) {
        if (!ids.includes(e.Account_ID)) continue;
        const account = accounts.find((a) => a.Account_ID === e.Account_ID);
        const sign = e.Entry_Type === naturalSide(account) ? 1 : -1;
        total += sign * parseFloat(e.Amount);
      }
      return Math.round(total * 100) / 100;
    };
    const balanceOfSubGroup = (entries, group, sub) => balanceAsOf(entries, accounts.filter((a) => a.Account_Group === group && a.Account_Sub_Group === sub).map((a) => a.Account_Name));

    // ── Cash Book ──────────────────────────────────────────────────────────
    const cashAccountId = byName['Cash Account']?.Account_ID;
    const cashEntries = inWindow.filter((e) => e.Account_ID === cashAccountId).sort((a, b) => String(a.Entry_Date).localeCompare(String(b.Entry_Date)));
    let cashRunning = balanceAsOf(allEntries.filter((e) => {
      const d = e.Entry_Date instanceof Date ? e.Entry_Date.toISOString().slice(0, 10) : String(e.Entry_Date).slice(0, 10);
      return d < fromDate;
    }), ['Cash Account']);
    const cashBook = cashEntries.map((e) => {
      cashRunning += (e.Entry_Type === 'Dr' ? 1 : -1) * parseFloat(e.Amount);
      return { date: e.Entry_Date, particulars: e.Narration || e.Journal_Number, reference: e.Reference, debit: e.Entry_Type === 'Dr' ? parseFloat(e.Amount) : 0, credit: e.Entry_Type === 'Cr' ? parseFloat(e.Amount) : 0, balance: Math.round(cashRunning * 100) / 100 };
    });

    // ── Bank Book — every real bank ledger combined into one chronological
    // timeline (the frontend has a single Bank Book tab, not per-bank) ──────
    const bankAccountIds = accounts.filter((a) => a.Account_Group === 'Assets' && a.Account_Sub_Group === 'Bank').map((a) => a.Account_ID);
    const bankEntries = inWindow.filter((e) => bankAccountIds.includes(e.Account_ID)).sort((a, b) => String(a.Entry_Date).localeCompare(String(b.Entry_Date)));
    // Was hardcoded to 0 (found via audit) — understated/misreported the
    // running balance for any period after the tenant's very first,
    // unlike the Cash Book right above it, which already seeds correctly.
    const priorToBankWindow = allEntries.filter((e) => {
      const d = e.Entry_Date instanceof Date ? e.Entry_Date.toISOString().slice(0, 10) : String(e.Entry_Date).slice(0, 10);
      return d < fromDate;
    });
    let bankRunning = balanceOfSubGroup(priorToBankWindow, 'Assets', 'Bank');
    const bankBook = bankEntries.map((e) => {
      bankRunning += (e.Entry_Type === 'Dr' ? 1 : -1) * parseFloat(e.Amount);
      return { date: e.Entry_Date, particulars: e.Narration || e.Journal_Number, reference: e.Reference, debit: e.Entry_Type === 'Dr' ? parseFloat(e.Amount) : 0, credit: e.Entry_Type === 'Cr' ? parseFloat(e.Amount) : 0, balance: Math.round(bankRunning * 100) / 100 };
    });

    // ── Day Book — one row per voucher (not per entry line) ────────────────
    const bySourceLabel = { SALE: 'Sale', PURCHASE: 'Purchase', PAYMENT: 'Payment', RECEIPT: 'Receipt', CONTRA: 'Contra', JOURNAL: 'Journal', DAY_CLOSE: 'Day Close' };
    const byJournalNumber = {};
    for (const e of inWindow) (byJournalNumber[e.Journal_Number] = byJournalNumber[e.Journal_Number] || []).push(e);
    const dayBook = Object.values(byJournalNumber).map((lines) => {
      const first = lines[0];
      const amount = lines.filter((l) => l.Entry_Type === 'Dr').reduce((s, l) => s + parseFloat(l.Amount), 0);
      const modeLine = lines.find((l) => l.Entry_Type === 'Dr');
      return { date: first.Entry_Date, particulars: first.Narration || first.Journal_Number, type: bySourceLabel[first.Source_Type] || first.Source_Type, amount, mode: modeLine ? accounts.find((a) => a.Account_ID === modeLine.Account_ID)?.Account_Name : '-' };
    }).sort((a, b) => String(a.date).localeCompare(String(b.date)));

    // ── Ledger — every entry across every account in the period, each
    // carrying its OWN account's running balance (not a merged number
    // across different accounts, which wouldn't mean anything) ─────────────
    const ledgerRunning = {};
    for (const a of accounts) {
      ledgerRunning[a.Account_ID] = a.Opening_Balance_Type === naturalSide(a) ? parseFloat(a.Opening_Balance || 0) : -parseFloat(a.Opening_Balance || 0);
    }
    const priorToWindow = allEntries.filter((e) => {
      const d = e.Entry_Date instanceof Date ? e.Entry_Date.toISOString().slice(0, 10) : String(e.Entry_Date).slice(0, 10);
      return d < fromDate;
    });
    for (const e of priorToWindow) {
      const account = accounts.find((a) => a.Account_ID === e.Account_ID);
      if (!account) continue;
      ledgerRunning[e.Account_ID] += (e.Entry_Type === naturalSide(account) ? 1 : -1) * parseFloat(e.Amount);
    }
    const ledger = [...inWindow].sort((a, b) => String(a.Entry_Date).localeCompare(String(b.Entry_Date))).map((e) => {
      const account = accounts.find((a) => a.Account_ID === e.Account_ID);
      if (account) ledgerRunning[e.Account_ID] += (e.Entry_Type === naturalSide(account) ? 1 : -1) * parseFloat(e.Amount);
      return {
        date: e.Entry_Date, account: account?.Account_Name || e.Ledger_Account, particulars: e.Narration || e.Journal_Number,
        debit: e.Entry_Type === 'Dr' ? parseFloat(e.Amount) : 0, credit: e.Entry_Type === 'Cr' ? parseFloat(e.Amount) : 0,
        balance: account ? Math.round(ledgerRunning[e.Account_ID] * 100) / 100 : 0,
      };
    });

    // ── P&L — Sales/GST/Discounts still come from the sales header (already
    // accurate); Operating Expenses is now REAL (was hardcoded 0) ──────────
    const [salesTotals] = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled'), req), req)
      .select(db.raw('SUM("Net_Payable_Amount") as total_sales'), db.raw('SUM("GST_Amount") as total_gst'), db.raw('SUM("Discount_Amount") as total_discounts'));
    const [purchaseTotals] = await withBranch(db('tbl_purchase_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Purchase_Date") BETWEEN ? AND ?`, [fromDate, toDate]), req)
      .select(db.raw('SUM("Total_Amount") as total_purchases')).catch(() => [{ total_purchases: 0 }]);
    const ts = salesTotals || {}; const tp = purchaseTotals || {};

    // Was hardcoded to 0 (found via audit) — real making-charge total,
    // same date range/exclusions as the sales totals above.
    const [makingTotals] = await excludeHiddenStockSales(withBranch(db('tbl_sales_details as sd')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh')
      .select(db.raw('SUM("sd"."Making_Charge_Applied") as total_making'));
    const totalMaking = parseFloat(makingTotals?.total_making || 0);

    const expenseAccountIds = accounts.filter((a) => a.Account_Group === 'Expenses' && a.Account_Sub_Group === 'Indirect Expense').map((a) => a.Account_ID);
    const operatingExpenses = inWindow.filter((e) => expenseAccountIds.includes(e.Account_ID) && e.Entry_Type === 'Dr').reduce((s, e) => s + parseFloat(e.Amount), 0);

    const grossProfit = parseFloat(ts.total_sales || 0) - parseFloat(tp.total_purchases || 0) - parseFloat(ts.total_gst || 0);
    const netProfit = grossProfit - parseFloat(ts.total_discounts || 0) - operatingExpenses;
    const pnl = {
      total_sales: parseFloat(ts.total_sales || 0), total_purchases: parseFloat(tp.total_purchases || 0),
      total_gst: parseFloat(ts.total_gst || 0), total_discounts: parseFloat(ts.total_discounts || 0), total_making: totalMaking,
      gross_profit: Math.round(grossProfit * 100) / 100, operating_expenses: Math.round(operatingExpenses * 100) / 100, net_profit: Math.round(netProfit * 100) / 100,
    };

    // ── Balance Sheet — every figure below is now a REAL ledger balance,
    // not a hardcoded 0 or a raw-table approximation ────────────────────────
    let stockValQb = withBranch(db('tbl_ornament_master').where({ Tenant_ID: tenantId, Is_Sold: false, Is_Active: true }), req).select(db.raw('SUM("Total_Price") as mrp'));
    const [stockVal] = await applyStockVisibility(stockValQb, req);

    const cash = balanceAsOf(upToWindowEnd, ['Cash Account']);
    const bank = balanceOfSubGroup(upToWindowEnd, 'Assets', 'Bank');
    const receivables = balanceOfSubGroup(upToWindowEnd, 'Assets', 'Receivable');
    const advanceGiven = balanceAsOf(upToWindowEnd, ['Advance to Karigar Account']);
    const payables = balanceOfSubGroup(upToWindowEnd, 'Liabilities', 'Payable');
    const advanceReceived = balanceAsOf(upToWindowEnd, ['Customer Advance Account', 'Gift Voucher Account']);
    // Savings Scheme collections now post to this same ledger too (see
    // savingsScheme.js's /collect handler) — both the deposit side and
    // redemptions/adjustments flow through here, so this is a real balance,
    // not just the redemption half it used to be before that was wired up.
    // Digi Gold schemes (Scheme_Type/Scheme_Name containing "digi") post
    // to their own separate 'Digi Gold Liability Account' instead of
    // 'Customer Scheme Deposit Account' — found missing here while
    // seeding a real Digi Gold group/member: the balance sheet silently
    // understated liabilities by the whole Digi Gold balance for any
    // tenant actually running one.
    const schemeLiabilities = balanceAsOf(upToWindowEnd, ['Customer Scheme Deposit Account', 'Scheme Bonus Provision Account', 'Digi Gold Liability Account']);
    const gstPayable = balanceAsOf(upToWindowEnd, ['Output CGST Account', 'Output SGST Account', 'Output IGST Account'])
      - balanceAsOf(upToWindowEnd, ['Input CGST Account', 'Input SGST Account', 'Input IGST Account']);
    const capital = balanceAsOf(upToWindowEnd, ['Owner Capital Account', 'Retained Earnings Account']) + netProfit;

    const stockValue = parseFloat(stockVal?.mrp || 0);
    // Was: client-side summed ALL 10 fields below (assets AND liabilities
    // AND capital together) and divided by 2 to get "Total Assets" — an
    // arithmetic trick that's only correct if Assets == Liabilities+Capital
    // exactly, which isn't guaranteed (stock_value is sourced from
    // tbl_ornament_master MRP, entirely outside the ledger everything else
    // here comes from). Real totals, computed directly, sent explicitly
    // instead of leaving the client to fabricate one.
    const totalAssets = round2(cash + bank + stockValue + receivables + advanceGiven);
    const totalLiabilitiesAndCapital = round2(payables + advanceReceived + schemeLiabilities + gstPayable + capital);

    const balanceSheet = {
      cash, bank, stock_value: stockValue, receivables, advance_given: advanceGiven,
      payables, advance_received: advanceReceived, scheme_liabilities: schemeLiabilities,
      gst_payable: Math.round(gstPayable * 100) / 100, capital: Math.round(capital * 100) / 100,
      total_assets: totalAssets, total_liabilities_and_capital: totalLiabilitiesAndCapital,
    };

    return sendSuccess(res, { cashBook, bankBook, dayBook, pnl, balanceSheet, ledger });
  } catch (err) {
    console.error('Financial report error:', err);
    return sendError(res, 500, 'Failed to generate financial reports.');
  }
});

// ─── GET /api/reports/customer-ageing ─────────────────────────────────────────
// Master menu audit gap: customer-outstanding (below) already gives a
// per-customer total, but no ageing breakdown — a receivable that's 5
// days old and one that's 200 days old land in the same number. This
// buckets each outstanding invoice by days-since-sale into the standard
// 0-30/31-60/61-90/90+ AR ageing bands.
router.get('/customer-ageing', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const rows = await withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereIn('Payment_Status', ['Partial', 'Pending']).whereNotNull('Customer_ID').where('Balance_Amount', '>', 0), req)
      .groupByRaw('"Customer_ID", "Customer_Name", "Customer_Mobile"')
      .select(
        'Customer_ID', 'Customer_Name', 'Customer_Mobile',
        db.raw(`COALESCE(SUM(CASE WHEN CURRENT_DATE - "Sale_Date"::date <= 30 THEN "Balance_Amount" ELSE 0 END), 0) as bucket_0_30`),
        db.raw(`COALESCE(SUM(CASE WHEN CURRENT_DATE - "Sale_Date"::date BETWEEN 31 AND 60 THEN "Balance_Amount" ELSE 0 END), 0) as bucket_31_60`),
        db.raw(`COALESCE(SUM(CASE WHEN CURRENT_DATE - "Sale_Date"::date BETWEEN 61 AND 90 THEN "Balance_Amount" ELSE 0 END), 0) as bucket_61_90`),
        db.raw(`COALESCE(SUM(CASE WHEN CURRENT_DATE - "Sale_Date"::date > 90 THEN "Balance_Amount" ELSE 0 END), 0) as bucket_90_plus`),
        db.raw(`COALESCE(SUM("Balance_Amount"), 0) as total_outstanding`),
        db.raw(`MIN(CURRENT_DATE - "Sale_Date"::date) as oldest_days`),
      )
      .orderBy('total_outstanding', 'desc');
    return sendSuccess(res, rows);
  } catch (err) { return sendError(res, 500, 'Failed to generate customer ageing report.'); }
});

// ─── GET /api/reports/customer-outstanding ────────────────────────────────────
router.get('/customer-outstanding', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const data = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereIn('Payment_Status', ['Partial', 'Pending']).whereNotNull('Customer_ID'), req), req)
      .groupByRaw('"Customer_ID", "Customer_Name", "Customer_Mobile"')
      .select('Customer_ID', 'Customer_Name', 'Customer_Mobile', db.raw('SUM("Net_Payable_Amount") as total_purchases'), db.raw('SUM("Amount_Paid") as total_paid'), db.raw('SUM("Balance_Amount") as outstanding'), db.raw('MAX("Sale_Date") as last_purchase_date'))
      .orderBy('outstanding', 'desc');
    return sendSuccess(res, data);
  } catch (err) { return sendError(res, 500, 'Failed.'); }
});

// ─── GET /api/reports/supplier-outstanding ────────────────────────────────────
// ─── GET /api/reports/supplier-ledger/:id ─────────────────────────────────────
// A dedicated per-supplier running ledger didn't exist anywhere before —
// only a pooled "Supplier Payable" Chart-of-Accounts account (everyone
// mixed together) and the aggregate supplier-outstanding report below
// (per-supplier totals, but no transaction list). Same shape as
// GET /customer-ledger/:id above, one row per purchase.
router.get('/supplier-ledger/:id', authenticate, requireValidBranch, async (req, res) => {
  try {
    const purchases = await withBranch(db('tbl_purchase_header as p')
      .where('p.Supplier_ID', req.params.id)
      .where('p.Tenant_ID', req.user.tenantId)
      .whereNot('p.Status', 'Cancelled'), req, 'p.Branch_ID')
      .orderBy('p.Purchase_Date', 'desc')
      .select('p.Purchase_ID', 'p.Purchase_Number', 'p.Purchase_Date', 'p.Purchase_Type', 'p.Total_Amount', 'p.Amount_Paid', 'p.Balance_Amount', 'p.Payment_Mode', 'p.Payment_Status', 'p.Status');
    const supplier = await db('tbl_vendor_master').where({ Vendor_ID: req.params.id, Tenant_ID: req.user.tenantId }).first();
    const totals = {
      total_purchases: purchases.length,
      total_value: purchases.reduce((s, r) => s + parseFloat(r.Total_Amount || 0), 0),
      total_paid: purchases.reduce((s, r) => s + parseFloat(r.Amount_Paid || 0), 0),
      total_outstanding: purchases.reduce((s, r) => s + parseFloat(r.Balance_Amount || 0), 0),
    };
    return sendSuccess(res, { supplier, purchases, totals });
  } catch (err) {
    return sendError(res, 500, 'Failed to fetch supplier ledger.');
  }
});

// Mirrors customer-outstanding — tbl_vendor_master.Current_Balance and
// tbl_purchase_header.Balance_Amount already held exactly this data, but
// there was no report surfacing it (only a per-invoice Balance Due column
// on the Purchase page itself, no per-supplier rollup).
router.get('/supplier-outstanding', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const data = await withBranch(db('tbl_purchase_header')
      .where('tbl_purchase_header.Tenant_ID', tenantId)
      .whereIn('tbl_purchase_header.Payment_Status', ['Partial', 'Pending'])
      .whereNotNull('tbl_purchase_header.Supplier_ID')
      .whereNot('tbl_purchase_header.Status', 'Cancelled'), req, 'tbl_purchase_header.Branch_ID')
      .join('tbl_vendor_master as v', 'v.Vendor_ID', 'tbl_purchase_header.Supplier_ID')
      .groupBy('tbl_purchase_header.Supplier_ID', 'v.Vendor_Name', 'v.Vendor_Code', 'v.Mobile_1')
      .select(
        'tbl_purchase_header.Supplier_ID', 'v.Vendor_Name', 'v.Vendor_Code', 'v.Mobile_1',
        db.raw('SUM("tbl_purchase_header"."Total_Amount") as total_purchases'),
        db.raw('SUM("tbl_purchase_header"."Amount_Paid") as total_paid'),
        db.raw('SUM("tbl_purchase_header"."Balance_Amount") as outstanding'),
        db.raw('MAX("tbl_purchase_header"."Purchase_Date") as last_purchase_date')
      )
      .orderBy('outstanding', 'desc');
    return sendSuccess(res, data);
  } catch (err) { return sendError(res, 500, 'Failed to fetch supplier outstanding.'); }
});

// ─── GET /api/reports/scheme-adjustments ─────────────────────────────────────
router.get('/scheme-adjustments', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const sales = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .where(function () {
        this.where(db.raw('"Scheme_Adjustment_Amount" > 0')).orWhere(db.raw('"Bonus_Adjustment_Amount" > 0'));
      })
      .whereNot('Payment_Status', 'Cancelled'), req), req)
      .orderBy('Sale_Date', 'desc');

    const invoiceNumbers = sales.map(s => s.Invoice_Number);
    const txns = invoiceNumbers.length > 0
      ? await db('tbl_scheme_transactions as t')
          .join('tbl_scheme_members as m', 't.Member_ID', 'm.Member_ID')
          .where('t.Tenant_ID', tenantId).where('t.Txn_Type', 'Adjustment')
          .whereIn('t.Payment_Reference', invoiceNumbers)
          .select('t.Payment_Reference as Invoice_Number', 't.Receipt_Number', 't.Amount',
            'm.Member_ID', 'm.Member_Number', 'm.Member_Name', 'm.Mobile')
      : [];
    const byInvoice = {};
    txns.forEach(t => { if (!byInvoice[t.Invoice_Number]) byInvoice[t.Invoice_Number] = []; byInvoice[t.Invoice_Number].push(t); });

    const data = sales.map(s => ({ ...s, memberAdjustments: byInvoice[s.Invoice_Number] || [] }));
    return sendSuccess(res, data);
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/old-gold-adjustments ───────────────────────────────────
router.get('/old-gold-adjustments', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const data = await excludeHiddenStockSales(withBranch(db('tbl_old_gold_exchange as oge')
      .join('tbl_sales_header as sh', 'oge.Sale_ID', 'sh.Sale_ID')
      .where('oge.Tenant_ID', tenantId).where('oge.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh')
      .select('oge.*', 'sh.Invoice_Number', 'sh.Customer_Name', 'sh.Customer_Mobile', 'sh.Sale_Date', 'sh.Net_Payable_Amount')
      .orderBy('sh.Sale_Date', 'desc');
    const totalValue = data.reduce((s, r) => s + parseFloat(r.Used_Amount || 0), 0);
    return sendSuccess(res, { items: data, totalValue });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/combined-adjustments ───────────────────────────────────
// Invoice / Old Gold / Scheme / Bonus / Final Payable per sale, per the spec's
// required calculation sequence.
router.get('/combined-adjustments', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const items = await excludeHiddenStockSales(withBranch(db('tbl_sales_header')
      .where('Tenant_ID', tenantId).where('Data_Mode', dm)
      .whereRaw(`DATE("Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('Payment_Status', 'Cancelled')
      .where(function () {
        this.where(db.raw('"Old_Gold_Exchange_Amount" > 0'))
          .orWhere(db.raw('"Scheme_Adjustment_Amount" > 0'))
          .orWhere(db.raw('"Bonus_Adjustment_Amount" > 0'));
      }), req), req)
      .select('Sale_ID', 'Invoice_Number', 'Sale_Date', 'Customer_Name', 'Customer_Mobile',
        'Subtotal_Amount', 'GST_Amount', 'Old_Gold_Exchange_Amount', 'Scheme_Adjustment_Amount',
        'Bonus_Adjustment_Amount', 'Voucher_Amount', 'Net_Payable_Amount', 'Amount_Paid', 'Balance_Amount', 'Payment_Status')
      .orderBy('Sale_Date', 'desc');
    const totals = items.reduce((acc, r) => {
      acc.oldGold += parseFloat(r.Old_Gold_Exchange_Amount || 0);
      acc.scheme += parseFloat(r.Scheme_Adjustment_Amount || 0);
      acc.bonus += parseFloat(r.Bonus_Adjustment_Amount || 0);
      acc.netPayable += parseFloat(r.Net_Payable_Amount || 0);
      return acc;
    }, { oldGold: 0, scheme: 0, bonus: 0, netPayable: 0 });
    return sendSuccess(res, { items, totals });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/approval-pending ────────────────────────────────────────
// One row per still-open voucher (Pending/Partial), tagged + non-tagged
// merged, with the pending-only item count/weight/value for that voucher.
router.get('/approval-pending', authenticate, requireValidBranch, async (req, res) => {
  const { partyId, fromDate, toDate } = req.query;
  try {
    const tenantId = req.user.tenantId;

    let taggedQb = withBranch(db('tbl_approval_issue_header as h')
      .join('tbl_approval_issue_items as i', 'i.Issue_ID', 'h.Issue_ID')
      .leftJoin('tbl_approval_party_master as p', 'h.Party_ID', 'p.Party_ID')
      .where('h.Tenant_ID', tenantId).whereIn('h.Status', ['Pending', 'Partial']), req, 'h.Branch_ID')
      .groupBy('h.Issue_ID', 'h.Voucher_Number', 'h.Issue_Date', 'h.Status', 'p.Party_Name', 'p.Mobile')
      .select('h.Issue_ID', 'h.Voucher_Number', 'h.Issue_Date', 'h.Status', 'p.Party_Name', 'p.Mobile',
        db.raw(`count(*) filter (where "i"."Item_Status" = 'Pending') as pending_items`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Gross_Weight" else 0 end) as pending_weight`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Approx_Value" else 0 end) as pending_value`));
    if (partyId) taggedQb = taggedQb.where('h.Party_ID', partyId);
    if (fromDate) taggedQb = taggedQb.where('h.Issue_Date', '>=', fromDate);
    if (toDate) taggedQb = taggedQb.where('h.Issue_Date', '<=', toDate);

    let ntaQb = withBranch(db('tbl_non_tag_issue_header as h')
      .join('tbl_non_tag_issue_items as i', 'i.NTA_Issue_ID', 'h.NTA_Issue_ID')
      .leftJoin('tbl_approval_party_master as p', 'h.Party_ID', 'p.Party_ID')
      .where('h.Tenant_ID', tenantId).whereIn('h.Status', ['Pending', 'Partial']), req, 'h.Branch_ID')
      .groupBy('h.NTA_Issue_ID', 'h.Voucher_Number', 'h.Issue_Date', 'h.Status', 'p.Party_Name', 'p.Mobile')
      .select('h.NTA_Issue_ID as Issue_ID', 'h.Voucher_Number', 'h.Issue_Date', 'h.Status', 'p.Party_Name', 'p.Mobile',
        db.raw(`count(*) filter (where "i"."Item_Status" = 'Pending') as pending_items`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Gross_Weight" else 0 end) as pending_weight`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Approx_Value" else 0 end) as pending_value`));
    if (partyId) ntaQb = ntaQb.where('h.Party_ID', partyId);
    if (fromDate) ntaQb = ntaQb.where('h.Issue_Date', '>=', fromDate);
    if (toDate) ntaQb = ntaQb.where('h.Issue_Date', '<=', toDate);

    const [tagged, nonTag] = await Promise.all([taggedQb, ntaQb]);
    const items = [
      ...tagged.map(r => ({ ...r, Item_Mode: 'Tagged' })),
      ...nonTag.map(r => ({ ...r, Item_Mode: 'Non-Tagged' })),
    ].filter(r => parseInt(r.pending_items, 10) > 0).sort((a, b) => new Date(b.Issue_Date) - new Date(a.Issue_Date));

    const totals = items.reduce((acc, r) => {
      acc.pendingItems += parseInt(r.pending_items || 0, 10);
      acc.pendingWeight += parseFloat(r.pending_weight || 0);
      acc.pendingValue += parseFloat(r.pending_value || 0);
      return acc;
    }, { pendingItems: 0, pendingWeight: 0, pendingValue: 0 });

    return sendSuccess(res, { items, totals });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/approval-issue ──────────────────────────────────────────
router.get('/approval-issue', authenticate, requireValidBranch, async (req, res) => {
  const { partyId, fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;

    let taggedQb = withBranch(db('tbl_approval_issue_header as h')
      .leftJoin('tbl_approval_party_master as p', 'h.Party_ID', 'p.Party_ID')
      .where('h.Tenant_ID', tenantId).whereRaw(`"h"."Issue_Date" BETWEEN ? AND ?`, [fromDate, toDate]), req, 'h.Branch_ID')
      .select('h.Issue_ID', 'h.Voucher_Number', 'h.Issue_Date', 'h.Status', 'p.Party_Name', 'p.Mobile',
        'h.Total_Items_Issued', 'h.Total_Weight_Issued', 'h.Total_Value_Issued');
    if (partyId) taggedQb = taggedQb.where('h.Party_ID', partyId);

    let ntaQb = withBranch(db('tbl_non_tag_issue_header as h')
      .leftJoin('tbl_approval_party_master as p', 'h.Party_ID', 'p.Party_ID')
      .where('h.Tenant_ID', tenantId).whereRaw(`"h"."Issue_Date" BETWEEN ? AND ?`, [fromDate, toDate]), req, 'h.Branch_ID')
      .select('h.NTA_Issue_ID as Issue_ID', 'h.Voucher_Number', 'h.Issue_Date', 'h.Status', 'p.Party_Name', 'p.Mobile',
        'h.Total_Items_Issued', 'h.Total_Weight_Issued', 'h.Total_Value_Issued');
    if (partyId) ntaQb = ntaQb.where('h.Party_ID', partyId);

    const [tagged, nonTag] = await Promise.all([taggedQb, ntaQb]);
    const items = [
      ...tagged.map(r => ({ ...r, Item_Mode: 'Tagged' })),
      ...nonTag.map(r => ({ ...r, Item_Mode: 'Non-Tagged' })),
    ].sort((a, b) => new Date(b.Issue_Date) - new Date(a.Issue_Date));

    const totals = items.reduce((acc, r) => {
      acc.items += parseInt(r.Total_Items_Issued || 0, 10);
      acc.weight += parseFloat(r.Total_Weight_Issued || 0);
      acc.value += parseFloat(r.Total_Value_Issued || 0);
      return acc;
    }, { items: 0, weight: 0, value: 0 });

    return sendSuccess(res, { items, totals });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/approval-receive ────────────────────────────────────────
router.get('/approval-receive', authenticate, requireValidBranch, async (req, res) => {
  const { partyId, fromDate, toDate } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;

    let taggedQb = withBranch(db('tbl_approval_receive_header as r')
      .join('tbl_approval_issue_header as h', 'r.Issue_ID', 'h.Issue_ID')
      .leftJoin('tbl_approval_party_master as p', 'h.Party_ID', 'p.Party_ID')
      .where('r.Tenant_ID', tenantId).whereRaw(`"r"."Receive_Date" BETWEEN ? AND ?`, [fromDate, toDate]), req, 'r.Branch_ID')
      .select('r.Receive_ID', 'r.Voucher_Number', 'r.Receive_Date', 'h.Voucher_Number as Issue_Voucher_Number',
        'p.Party_Name', 'p.Mobile', 'r.Items_Received_Count', 'r.Total_Weight_Received', 'r.Total_Value_Received');
    if (partyId) taggedQb = taggedQb.where('h.Party_ID', partyId);

    let ntaQb = withBranch(db('tbl_non_tag_receive_header as r')
      .join('tbl_non_tag_issue_header as h', 'r.NTA_Issue_ID', 'h.NTA_Issue_ID')
      .leftJoin('tbl_approval_party_master as p', 'h.Party_ID', 'p.Party_ID')
      .where('r.Tenant_ID', tenantId).whereRaw(`"r"."Receive_Date" BETWEEN ? AND ?`, [fromDate, toDate]), req, 'r.Branch_ID')
      .select('r.NTA_Receive_ID as Receive_ID', 'r.Voucher_Number', 'r.Receive_Date', 'h.Voucher_Number as Issue_Voucher_Number',
        'p.Party_Name', 'p.Mobile', 'r.Items_Received_Count', 'r.Total_Weight_Received', 'r.Total_Value_Received');
    if (partyId) ntaQb = ntaQb.where('h.Party_ID', partyId);

    const [tagged, nonTag] = await Promise.all([taggedQb, ntaQb]);
    const items = [
      ...tagged.map(r => ({ ...r, Item_Mode: 'Tagged' })),
      ...nonTag.map(r => ({ ...r, Item_Mode: 'Non-Tagged' })),
    ].sort((a, b) => new Date(b.Receive_Date) - new Date(a.Receive_Date));

    const totals = items.reduce((acc, r) => {
      acc.items += parseInt(r.Items_Received_Count || 0, 10);
      acc.weight += parseFloat(r.Total_Weight_Received || 0);
      acc.value += parseFloat(r.Total_Value_Received || 0);
      return acc;
    }, { items: 0, weight: 0, value: 0 });

    return sendSuccess(res, { items, totals });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/approval-outstanding ────────────────────────────────────
// Per-party rollup across ALL vouchers (not just currently-open ones):
// total issued vs total received vs still-pending count/weight/value.
router.get('/approval-outstanding', authenticate, requireValidBranch, async (req, res) => {
  const { partyId } = req.query;
  try {
    const tenantId = req.user.tenantId;

    let taggedQb = withBranch(db('tbl_approval_party_master as p')
      .join('tbl_approval_issue_header as h', 'h.Party_ID', 'p.Party_ID')
      .join('tbl_approval_issue_items as i', 'i.Issue_ID', 'h.Issue_ID')
      .where('p.Tenant_ID', tenantId), req, 'h.Branch_ID')
      .groupBy('p.Party_ID', 'p.Party_Name', 'p.Mobile')
      .select('p.Party_ID', 'p.Party_Name', 'p.Mobile',
        db.raw(`count(*) filter (where "i"."Item_Status" IN ('Pending','Received')) as total_issued`),
        db.raw(`count(*) filter (where "i"."Item_Status" = 'Received') as total_received`),
        db.raw(`count(*) filter (where "i"."Item_Status" = 'Pending') as pending_items`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Gross_Weight" else 0 end) as pending_weight`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Approx_Value" else 0 end) as pending_value`));
    if (partyId) taggedQb = taggedQb.where('p.Party_ID', partyId);

    let ntaQb = withBranch(db('tbl_approval_party_master as p')
      .join('tbl_non_tag_issue_header as h', 'h.Party_ID', 'p.Party_ID')
      .join('tbl_non_tag_issue_items as i', 'i.NTA_Issue_ID', 'h.NTA_Issue_ID')
      .where('p.Tenant_ID', tenantId), req, 'h.Branch_ID')
      .groupBy('p.Party_ID', 'p.Party_Name', 'p.Mobile')
      .select('p.Party_ID', 'p.Party_Name', 'p.Mobile',
        db.raw(`count(*) filter (where "i"."Item_Status" IN ('Pending','Received')) as total_issued`),
        db.raw(`count(*) filter (where "i"."Item_Status" = 'Received') as total_received`),
        db.raw(`count(*) filter (where "i"."Item_Status" = 'Pending') as pending_items`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Gross_Weight" else 0 end) as pending_weight`),
        db.raw(`sum(case when "i"."Item_Status" = 'Pending' then "i"."Approx_Value" else 0 end) as pending_value`));
    if (partyId) ntaQb = ntaQb.where('p.Party_ID', partyId);

    const [tagged, nonTag] = await Promise.all([taggedQb, ntaQb]);
    const byParty = {};
    [...tagged, ...nonTag].forEach(r => {
      if (!byParty[r.Party_ID]) {
        byParty[r.Party_ID] = { Party_ID: r.Party_ID, Party_Name: r.Party_Name, Mobile: r.Mobile,
          total_issued: 0, total_received: 0, pending_items: 0, pending_weight: 0, pending_value: 0 };
      }
      const acc = byParty[r.Party_ID];
      acc.total_issued += parseInt(r.total_issued || 0, 10);
      acc.total_received += parseInt(r.total_received || 0, 10);
      acc.pending_items += parseInt(r.pending_items || 0, 10);
      acc.pending_weight += parseFloat(r.pending_weight || 0);
      acc.pending_value += parseFloat(r.pending_value || 0);
    });
    const items = Object.values(byParty).sort((a, b) => b.pending_value - a.pending_value);

    const totals = items.reduce((acc, r) => {
      acc.totalOut += r.pending_items;
      acc.pendingWeight += r.pending_weight;
      acc.pendingValue += r.pending_value;
      return acc;
    }, { totalOut: 0, pendingWeight: 0, pendingValue: 0 });

    return sendSuccess(res, { items, totals });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/collection-by-mode ─────────────────────────────────────
router.get('/collection-by-mode', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, mode } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'fromDate and toDate required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    let qb = excludeHiddenStockSales(withBranch(db('tbl_sales_payments as sp')
      .join('tbl_sales_header as sh', 'sp.Sale_ID', 'sh.Sale_ID')
      .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
      .whereRaw(`DATE("sh"."Sale_Date") BETWEEN ? AND ?`, [fromDate, toDate])
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'sh.Branch_ID'), req, 'sh');
    if (mode) qb = qb.where('sp.Payment_Mode', mode);
    const byMode = await qb.clone().groupBy('sp.Payment_Mode').select('sp.Payment_Mode', db.raw('COUNT(DISTINCT "sp"."Sale_ID") as transactions'), db.raw('SUM("sp"."Amount") as amount')).orderBy('amount', 'desc');
    const byDay  = await qb.clone().groupByRaw(`DATE("sh"."Sale_Date"), "sp"."Payment_Mode"`).select(db.raw(`DATE("sh"."Sale_Date") as date`), 'sp.Payment_Mode', db.raw('SUM("sp"."Amount") as amount')).orderBy('date');
    return sendSuccess(res, { byMode, byDay, total: byMode.reduce((s, r) => s + parseFloat(r.amount||0), 0), fromDate, toDate });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/accounting-journal ─────────────────────────────────────
router.get('/accounting-journal', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, sourceType, page = 1, limit = 50 } = req.query;
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    // orderBy only applied to the final list query, not the shared `qb` —
    // a clone that still carries an ORDER BY fails count() outright
    // (Postgres: "column ... must appear in the GROUP BY clause or be
    // used in an aggregate function"), same reasoning productCatalog.js's
    // /search already follows for its own clone-then-count.
    let qb = withBranch(db('tbl_accounting_journal').where('Tenant_ID', tenantId).where('Data_Mode', dm), req);
    if (fromDate)    qb = qb.whereRaw(`"Entry_Date" >= ?`, [fromDate]);
    if (toDate)      qb = qb.whereRaw(`"Entry_Date" <= ?`, [toDate]);
    if (sourceType)  qb = qb.where('Source_Type', sourceType);
    const [{ count }] = await qb.clone().count('Journal_ID as count');
    const journals = await qb.clone().orderBy('Entry_Date', 'desc').orderBy('Journal_ID', 'desc')
      .limit(parseInt(limit)).offset((parseInt(page)-1)*parseInt(limit));
    const journalIds = journals.map(j => j.Journal_ID);
    const entries = journalIds.length > 0 ? await db('tbl_accounting_entries').where('Data_Mode', dm).whereIn('Journal_ID', journalIds).orderBy('Entry_Type','desc') : [];
    const em = {};
    entries.forEach(e => { if (!em[e.Journal_ID]) em[e.Journal_ID] = []; em[e.Journal_ID].push(e); });
    return sendSuccess(res, { items: journals.map(j => ({ ...j, entries: em[j.Journal_ID]||[] })), total: parseInt(count) });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/ledger ──────────────────────────────────────────────────
router.get('/ledger', authenticate, requireValidBranch, async (req, res) => {
  const { account, fromDate, toDate } = req.query;
  if (!account) return sendError(res, 400, 'account name required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    let qb = withBranch(db('tbl_accounting_entries as ae')
      .join('tbl_accounting_journal as aj', 'ae.Journal_ID', 'aj.Journal_ID')
      .where('ae.Tenant_ID', tenantId).where('ae.Data_Mode', dm).where('ae.Ledger_Account', account), req, 'aj.Branch_ID')
      .select('ae.*', 'aj.Entry_Date', 'aj.Reference', 'aj.Narration as Journal_Narration', 'aj.Source_Type')
      .orderBy('aj.Entry_Date').orderBy('aj.Journal_ID');
    if (fromDate) qb = qb.whereRaw(`"aj"."Entry_Date" >= ?`, [fromDate]);
    if (toDate)   qb = qb.whereRaw(`"aj"."Entry_Date" <= ?`, [toDate]);
    const rows = await qb;
    let balance = 0, totalDr = 0, totalCr = 0;
    const ledger = rows.map(r => { const amt = parseFloat(r.Amount||0); if (r.Entry_Type==='Dr'){balance+=amt;totalDr+=amt;}else{balance-=amt;totalCr+=amt;} return {...r,running_balance:balance}; });
    return sendSuccess(res, { account, ledger, totalDr, totalCr, closing_balance: balance });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/day-book ────────────────────────────────────────────────
router.get('/day-book', authenticate, requireValidBranch, async (req, res) => {
  const { date } = req.query;
  const targetDate = date || dayjs().format('YYYY-MM-DD'); // local (IST) day, not toISOString()'s UTC one
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const journals = await withBranch(db('tbl_accounting_journal').where('Tenant_ID', tenantId).where('Data_Mode', dm).whereRaw(`"Entry_Date" = ?`, [targetDate]), req).orderBy('Journal_ID');
    const journalIds = journals.map(j => j.Journal_ID);
    const entries = journalIds.length > 0 ? await db('tbl_accounting_entries').where('Data_Mode', dm).whereIn('Journal_ID', journalIds) : [];
    const em = {};
    entries.forEach(e => { if (!em[e.Journal_ID]) em[e.Journal_ID] = []; em[e.Journal_ID].push(e); });
    const totalDr = entries.filter(e => e.Entry_Type==='Dr').reduce((s,e) => s+parseFloat(e.Amount||0), 0);
    const totalCr = entries.filter(e => e.Entry_Type==='Cr').reduce((s,e) => s+parseFloat(e.Amount||0), 0);
    return sendSuccess(res, { date: targetDate, journals: journals.map(j => ({...j, entries: em[j.Journal_ID]||[]})), totalDr, totalCr, balanced: Math.abs(totalDr-totalCr)<0.01 });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/cash-book ───────────────────────────────────────────────
router.get('/cash-book', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, account = 'Cash Account' } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'Date range required.');
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const rows = await withBranch(db('tbl_accounting_entries as ae')
      .join('tbl_accounting_journal as aj', 'ae.Journal_ID', 'aj.Journal_ID')
      .where('ae.Tenant_ID', tenantId).where('ae.Data_Mode', dm).where('ae.Ledger_Account', account)
      .whereRaw(`"aj"."Entry_Date" BETWEEN ? AND ?`, [fromDate, toDate]), req, 'aj.Branch_ID')
      .select('ae.*', 'aj.Entry_Date', 'aj.Reference', 'aj.Source_Type')
      .orderBy('aj.Entry_Date').orderBy('aj.Journal_ID');
    let balance = 0, totalIn = 0, totalOut = 0;
    const book = rows.map(r => { const amt = parseFloat(r.Amount||0); if (r.Entry_Type==='Dr'){balance+=amt;totalIn+=amt;}else{balance-=amt;totalOut+=amt;} return {...r,balance}; });
    return sendSuccess(res, { account, entries: book, totalIn, totalOut, closing_balance: balance, fromDate, toDate });
  } catch (err) { return sendError(res, 500, `Failed: ${err.message}`); }
});

// ─── GET /api/reports/closing-report ──────────────────────────────────────────
router.get('/closing-report', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, metal = 'All' } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'fromDate and toDate required.');
  try {
    const result = await computeClosingReport({ tenantId: req.user.tenantId, req, fromDate, toDate, metal });
    return sendSuccess(res, result);
  } catch (err) {
    return sendError(res, 500, `Failed to generate closing report: ${err.message}`);
  }
});

// ─── GET /api/reports/closing-report/pdf ──────────────────────────────────────
router.get('/closing-report/pdf', authenticate, requireValidBranch, async (req, res) => {
  const { fromDate, toDate, metal = 'All' } = req.query;
  if (!fromDate || !toDate) return sendError(res, 400, 'fromDate and toDate required.');
  try {
    const pdfBuffer = await generateClosingReportPDF({ tenantId: req.user.tenantId, req, fromDate, toDate, metal });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="closing-report-${fromDate}-to-${toDate}.pdf"`);
    return res.send(pdfBuffer);
  } catch (err) {
    console.error('Closing report PDF error:', err);
    return sendError(res, 500, 'Failed to generate PDF.');
  }
});

// ─── GET /api/reports/catalog-hidden-stock ────────────────────────────────────
// Isolated view of items currently hidden from the customer-facing catalog
// (Show_In_Catalog=false — see productCatalog.js's file-level note). This is
// purely a filter on the SAME sales data every other report reads (left
// join to tbl_sales_details/tbl_sales_header, same Data_Mode scoping as
// item-wise-sales above) — nothing here is excluded from, or missing from,
// the normal sales/GST reports. No special permission or Full-Inventory-mode
// gate, unlike /floors/reports/hidden-stock-sales (a different, unrelated
// feature — see that route's own comment for why it IS gated).
router.get('/catalog-hidden-stock', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const items = await withBranch(db('tbl_ornament_master as o')
      .leftJoin('tbl_item_type_master as t', 'o.Type_ID', 't.Type_ID')
      .leftJoin('tbl_sales_details as sd', 'o.Ornament_ID', 'sd.Ornament_ID')
      .leftJoin('tbl_sales_header as sh', function () {
        this.on('sd.Sale_ID', '=', 'sh.Sale_ID').andOnVal('sh.Payment_Status', '!=', 'Cancelled');
      })
      .where('o.Tenant_ID', tenantId).where('o.Is_Active', true)
      .where('o.Show_In_Catalog', false)
      .where('o.Data_Mode', dm), req, 'o.Branch_ID')
      .select(
        'o.Ornament_ID', 'o.Article_Number', 't.Type_Name', 'o.Gross_Weight', 'o.Total_Price',
        'o.Is_Sold', 'o.Last_Updated_By', 'o.Last_Updated_Date',
        'sh.Invoice_Number', 'sh.Sale_Date', 'sh.Customer_Name', 'sd.Total_Line_Price'
      )
      .orderBy('o.Last_Updated_Date', 'desc');

    const summary = {
      total_hidden: items.length,
      sold_count: items.filter(i => i.Is_Sold).length,
      available_count: items.filter(i => !i.Is_Sold).length,
      total_weight: items.reduce((s, i) => s + parseFloat(i.Gross_Weight || 0), 0),
      total_value: items.reduce((s, i) => s + parseFloat(i.Total_Price || 0), 0),
    };
    return sendSuccess(res, { summary, items });
  } catch (err) {
    console.error('Catalog-hidden stock report error:', err.message);
    return sendError(res, 500, 'Failed to generate catalog-hidden stock report.');
  }
});

// ─── GET /api/reports/stock-classification-summary ───────────────────────────
// Normal vs Special Stock breakdown, overall and per metal — the
// "800 + 175 = 975" reconciliation from the Special Stock spec, made an
// explicit, checkable number rather than something someone has to add up
// by hand across two screens. Stock_Classification is a pure display tag
// (see its migration's header comment) — this report reads the exact same
// live tbl_ornament_master every other stock report reads, just grouped
// by that one extra column. No permission gate beyond normal report
// access — unlike /floors/hidden-stock and its siblings, there is nothing
// here that needs hiding from anyone.
router.get('/stock-classification-summary', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const dm = modeVal(req);
    const rows = await withBranch(db('tbl_ornament_master')
      .where('Tenant_ID', tenantId).where('Is_Active', true).where('Is_Sold', false)
      .where('Data_Mode', dm), req)
      .groupBy('Stock_Classification', 'Metal_Type')
      .select(
        'Stock_Classification', 'Metal_Type',
        db.raw('COUNT(*) as pieces'),
        db.raw('SUM("Gross_Weight") as total_weight'),
        db.raw('SUM("Total_Price") as total_value'),
      );

    const byMetal = {};
    const overall = { Normal: { pieces: 0, weight: 0, value: 0 }, Special: { pieces: 0, weight: 0, value: 0 } };
    for (const r of rows) {
      const cls = r.Stock_Classification;
      const metal = r.Metal_Type || 'Gold';
      byMetal[metal] = byMetal[metal] || { Normal: { pieces: 0, weight: 0, value: 0 }, Special: { pieces: 0, weight: 0, value: 0 } };
      const entry = { pieces: parseInt(r.pieces), weight: parseFloat(r.total_weight || 0), value: parseFloat(r.total_value || 0) };
      byMetal[metal][cls] = entry;
      overall[cls].pieces += entry.pieces;
      overall[cls].weight += entry.weight;
      overall[cls].value += entry.value;
    }

    const combined = {
      pieces: overall.Normal.pieces + overall.Special.pieces,
      weight: Math.round((overall.Normal.weight + overall.Special.weight) * 1000) / 1000,
      value: Math.round((overall.Normal.value + overall.Special.value) * 100) / 100,
    };

    return sendSuccess(res, { normal: overall.Normal, special: overall.Special, combined, byMetal });
  } catch (err) {
    console.error('Stock classification summary error:', err.message);
    return sendError(res, 500, 'Failed to generate stock classification summary.');
  }
});

// ─── GET /api/reports/karigar-performance ─────────────────────────────────────
// "Which karigar's items sell fastest, and whose work comes back for
// repair most" — per-karigar analytics built from data that already
// exists (manufacturing attribution on tbl_ornament_master.Karigar_ID,
// actual sales, and the repair-order original-karigar link added in
// 20260826120000_add_repair_original_sale_link.js). Repair_Rate is a
// DERIVED quality proxy (repairs traced back to this karigar's own work,
// as a share of what they've sold) — not a manual rating, since it's
// computable from real records rather than relying on someone remembering
// to score it.
router.get('/karigar-performance', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const manufactured = await withBranch(db('tbl_ornament_master as o')
      .join('tbl_vendor_master as v', 'o.Karigar_ID', 'v.Vendor_ID')
      .where('o.Tenant_ID', tenantId).where('o.Is_Active', true).whereNotNull('o.Karigar_ID'), req, 'o.Branch_ID')
      .groupBy('o.Karigar_ID', 'v.Vendor_Name', 'v.Vendor_Code')
      .select('o.Karigar_ID', 'v.Vendor_Name', 'v.Vendor_Code', db.raw('COUNT(*) as pieces_manufactured'));

    const sold = await withBranch(db('tbl_ornament_master as o')
      .join('tbl_sales_details as sd', 'sd.Ornament_ID', 'o.Ornament_ID')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .where('o.Tenant_ID', tenantId).whereNotNull('o.Karigar_ID')
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'o.Branch_ID')
      .groupBy('o.Karigar_ID')
      .select(
        'o.Karigar_ID',
        db.raw('COUNT(*) as pieces_sold'),
        db.raw('SUM("sd"."Total_Line_Price") as revenue'),
        db.raw('AVG(EXTRACT(EPOCH FROM ("sh"."Sale_Date" - "o"."Created_Date")) / 86400) as avg_days_to_sell'),
      );

    const repairs = await withBranch(db('tbl_repair_orders')
      .where('Tenant_ID', tenantId).whereNotNull('Original_Karigar_ID'), req)
      .groupBy('Original_Karigar_ID')
      .select('Original_Karigar_ID as Karigar_ID', db.raw('COUNT(*) as repair_count'));

    const soldMap = Object.fromEntries(sold.map(r => [r.Karigar_ID, r]));
    const repairMap = Object.fromEntries(repairs.map(r => [r.Karigar_ID, parseInt(r.repair_count)]));

    const data = manufactured.map(m => {
      const s = soldMap[m.Karigar_ID] || {};
      const piecesSold = parseInt(s.pieces_sold || 0);
      const piecesManufactured = parseInt(m.pieces_manufactured);
      const repairCount = repairMap[m.Karigar_ID] || 0;
      return {
        Karigar_ID: m.Karigar_ID, Vendor_Name: m.Vendor_Name, Vendor_Code: m.Vendor_Code,
        pieces_manufactured: piecesManufactured,
        pieces_sold: piecesSold,
        pieces_in_stock: piecesManufactured - piecesSold,
        revenue: parseFloat(s.revenue || 0),
        avg_days_to_sell: s.avg_days_to_sell != null ? Math.round(parseFloat(s.avg_days_to_sell)) : null,
        sell_through_rate: piecesManufactured > 0 ? Math.round((piecesSold / piecesManufactured) * 1000) / 10 : 0,
        repair_count: repairCount,
        // Quality proxy — repairs traced to this karigar's own work, as a
        // share of what they've sold. Null (not 0) when nothing's sold yet
        // — a 0% repair rate with zero sales is meaningless, not "perfect."
        repair_rate: piecesSold > 0 ? Math.round((repairCount / piecesSold) * 1000) / 10 : null,
      };
    }).sort((a, b) => b.revenue - a.revenue);

    return sendSuccess(res, data);
  } catch (err) {
    console.error('Karigar performance report error:', err.message);
    return sendError(res, 500, 'Failed to generate karigar performance report.');
  }
});

// ─── GET /api/reports/design-performance ──────────────────────────────────────
// "Which design is good" — per-design sell-through and velocity, same
// shape as karigar-performance above.
router.get('/design-performance', authenticate, requireValidBranch, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const manufactured = await withBranch(db('tbl_ornament_master as o')
      .join('tbl_design_master as d', 'o.Design_ID', 'd.Design_ID')
      .where('o.Tenant_ID', tenantId).where('o.Is_Active', true).whereNotNull('o.Design_ID'), req, 'o.Branch_ID')
      .groupBy('o.Design_ID', 'd.Design_Name', 'd.Design_Code')
      .select('o.Design_ID', 'd.Design_Name', 'd.Design_Code', db.raw('COUNT(*) as pieces_manufactured'));

    const sold = await withBranch(db('tbl_ornament_master as o')
      .join('tbl_sales_details as sd', 'sd.Ornament_ID', 'o.Ornament_ID')
      .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
      .where('o.Tenant_ID', tenantId).whereNotNull('o.Design_ID')
      .whereNot('sh.Payment_Status', 'Cancelled'), req, 'o.Branch_ID')
      .groupBy('o.Design_ID')
      .select(
        'o.Design_ID',
        db.raw('COUNT(*) as pieces_sold'),
        db.raw('SUM("sd"."Total_Line_Price") as revenue'),
        db.raw('AVG(EXTRACT(EPOCH FROM ("sh"."Sale_Date" - "o"."Created_Date")) / 86400) as avg_days_to_sell'),
      );
    const soldMap = Object.fromEntries(sold.map(r => [r.Design_ID, r]));

    const data = manufactured.map(m => {
      const s = soldMap[m.Design_ID] || {};
      const piecesSold = parseInt(s.pieces_sold || 0);
      const piecesManufactured = parseInt(m.pieces_manufactured);
      return {
        Design_ID: m.Design_ID, Design_Name: m.Design_Name, Design_Code: m.Design_Code,
        pieces_manufactured: piecesManufactured,
        pieces_sold: piecesSold,
        pieces_in_stock: piecesManufactured - piecesSold,
        revenue: parseFloat(s.revenue || 0),
        avg_days_to_sell: s.avg_days_to_sell != null ? Math.round(parseFloat(s.avg_days_to_sell)) : null,
        sell_through_rate: piecesManufactured > 0 ? Math.round((piecesSold / piecesManufactured) * 1000) / 10 : 0,
      };
    }).sort((a, b) => b.pieces_sold - a.pieces_sold);

    return sendSuccess(res, data);
  } catch (err) {
    console.error('Design performance report error:', err.message);
    return sendError(res, 500, 'Failed to generate design performance report.');
  }
});

// ─── GET /api/reports/branch-performance ──────────────────────────────────────
// Multi-Branch Management spec §9-11/32-33/38 — the "All Branches"
// dashboard: per-branch comparison + ranking, plus a consolidated total
// (same reconciliation-table pattern as stock-classification-summary).
// Only meaningful for someone who can actually see more than one branch
// — gated the same way the branch selector itself is (getAllowedBranches),
// not a separate permission, since "can you see All Branches" already IS
// exactly this question.
router.get('/branch-performance', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const access = await getAllowedBranches(req);
    if (!access.allBranches && access.branchIds.length <= 1) {
      return sendError(res, 403, 'Branch performance comparison requires access to more than one branch.');
    }
    const dm = modeVal(req);
    const today = dayjs().format('YYYY-MM-DD');
    const monthStart = dayjs().startOf('month').format('YYYY-MM-DD');
    const branchFilter = (qb, col) => access.allBranches ? qb : qb.whereIn(col, access.branchIds);

    const branches = await branchFilter(
      db('tbl_branch_master').where({ Tenant_ID: tenantId, Is_Active: true }), 'Branch_ID'
    ).select('Branch_ID', 'Branch_Name', 'Is_Head_Office');

    // Sales — today and month-to-date, per branch, in one pass (COUNT/SUM
    // with a CASE for "today" avoids two separate scans of the same rows).
    const salesRows = await branchFilter(
      db('tbl_sales_header')
        .where({ Tenant_ID: tenantId, Data_Mode: dm })
        .where('Sale_Date', '>=', monthStart)
        .whereNot('Payment_Status', 'Cancelled')
        .whereNotNull('Branch_ID'),
      'Branch_ID'
    )
      .groupBy('Branch_ID')
      .select(
        'Branch_ID',
        db.raw(`SUM(CASE WHEN DATE("Sale_Date") = ? THEN "Net_Payable_Amount" ELSE 0 END) as today_sales`, [today]),
        db.raw(`COUNT(CASE WHEN DATE("Sale_Date") = ? THEN 1 END) as today_bills`, [today]),
        db.raw('SUM("Net_Payable_Amount") as month_sales'),
        db.raw('SUM("Balance_Amount") as outstanding'),
      );
    const salesMap = Object.fromEntries(salesRows.map(r => [r.Branch_ID, r]));

    // Stock — pieces/weight/value still in stock, per branch.
    const stockRows = await branchFilter(
      db('tbl_ornament_master').where({ Tenant_ID: tenantId, Is_Active: true, Is_Sold: false }),
      'Branch_ID'
    )
      .groupBy('Branch_ID')
      .select(
        'Branch_ID',
        db.raw('COUNT(*) as pieces'),
        db.raw('SUM("Gross_Weight") as weight'),
        db.raw('SUM("Total_Price") as value'),
        db.raw(`SUM(CASE WHEN "Metal_Type"='Gold' THEN "Gross_Weight" ELSE 0 END) as gold_weight`),
        db.raw(`SUM(CASE WHEN "Metal_Type"='Silver' THEN "Gross_Weight" ELSE 0 END) as silver_weight`),
        db.raw('SUM(CASE WHEN "Is_On_Approval" THEN 1 ELSE 0 END) as approval_pieces'),
      );
    const stockMap = Object.fromEntries(stockRows.map(r => [r.Branch_ID, r]));

    // Sold pieces this month, per branch — separate from the stock query
    // above (that one is Is_Sold=false, this is a sales-details count).
    const soldRows = await branchFilter(
      db('tbl_sales_details as sd')
        .join('tbl_sales_header as sh', 'sd.Sale_ID', 'sh.Sale_ID')
        .where('sh.Tenant_ID', tenantId).where('sh.Data_Mode', dm)
        .where('sh.Sale_Date', '>=', monthStart)
        .whereNot('sh.Payment_Status', 'Cancelled')
        .whereNotNull('sh.Branch_ID'),
      'sh.Branch_ID'
    ).groupBy('sh.Branch_ID').select('sh.Branch_ID', db.raw('COUNT(*) as sold_pieces'));
    const soldMap = Object.fromEntries(soldRows.map(r => [r.Branch_ID, parseInt(r.sold_pieces)]));

    // Customers whose primary branch is this one (§18 — an attribute, not
    // an isolation boundary, so this is "customers based here," not "every
    // customer this branch has ever served").
    const customerRows = await branchFilter(
      db('tbl_customer_master').where({ Tenant_ID: tenantId, Is_Active: true, Data_Mode: dm }).whereNotNull('Branch_ID'),
      'Branch_ID'
    ).groupBy('Branch_ID').select('Branch_ID', db.raw('COUNT(*) as customers'));
    const customerMap = Object.fromEntries(customerRows.map(r => [r.Branch_ID, parseInt(r.customers)]));

    const rows = branches.map(b => {
      const s = salesMap[b.Branch_ID] || {};
      const st = stockMap[b.Branch_ID] || {};
      return {
        Branch_ID: b.Branch_ID, Branch_Name: b.Branch_Name, Is_Head_Office: b.Is_Head_Office,
        today_sales: parseFloat(s.today_sales || 0), today_bills: parseInt(s.today_bills || 0),
        month_sales: parseFloat(s.month_sales || 0), outstanding: parseFloat(s.outstanding || 0),
        stock_pieces: parseInt(st.pieces || 0), stock_weight: parseFloat(st.weight || 0), stock_value: parseFloat(st.value || 0),
        gold_weight: parseFloat(st.gold_weight || 0), silver_weight: parseFloat(st.silver_weight || 0),
        approval_pieces: parseInt(st.approval_pieces || 0),
        sold_pieces_month: soldMap[b.Branch_ID] || 0,
        customers: customerMap[b.Branch_ID] || 0,
      };
    });

    const combined = rows.reduce((acc, r) => ({
      today_sales: acc.today_sales + r.today_sales, month_sales: acc.month_sales + r.month_sales,
      outstanding: acc.outstanding + r.outstanding, stock_pieces: acc.stock_pieces + r.stock_pieces,
      stock_weight: acc.stock_weight + r.stock_weight, stock_value: acc.stock_value + r.stock_value,
      gold_weight: acc.gold_weight + r.gold_weight, silver_weight: acc.silver_weight + r.silver_weight,
      approval_pieces: acc.approval_pieces + r.approval_pieces, sold_pieces_month: acc.sold_pieces_month + r.sold_pieces_month,
      customers: acc.customers + r.customers,
    }), { today_sales: 0, month_sales: 0, outstanding: 0, stock_pieces: 0, stock_weight: 0, stock_value: 0, gold_weight: 0, silver_weight: 0, approval_pieces: 0, sold_pieces_month: 0, customers: 0 });

    // Ranking (§11) — dynamic on whatever range was actually requested
    // (today vs month), not hardcoded to one or the other.
    const rankedByToday = [...rows].sort((a, b) => b.today_sales - a.today_sales).map(r => ({ Branch_Name: r.Branch_Name, value: r.today_sales }));
    const rankedByMonth = [...rows].sort((a, b) => b.month_sales - a.month_sales).map(r => ({ Branch_Name: r.Branch_Name, value: r.month_sales }));
    const rankedByStock = [...rows].sort((a, b) => b.stock_value - a.stock_value).map(r => ({ Branch_Name: r.Branch_Name, value: r.stock_value }));

    return sendSuccess(res, {
      branches: rows, combined,
      ranking: { byTodaySales: rankedByToday, byMonthSales: rankedByMonth, byStockValue: rankedByStock },
      highest: rows.length ? rankedByToday[0]?.Branch_Name : null,
      lowest: rows.length ? rankedByToday[rankedByToday.length - 1]?.Branch_Name : null,
    });
  } catch (err) {
    console.error('Branch performance report error:', err.message);
    return sendError(res, 500, 'Failed to generate branch performance report.');
  }
});

module.exports = router;
