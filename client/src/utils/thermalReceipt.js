import { formatCurrency, formatWeight } from './calculations';
import { printHTML, isQZConnected, openPrintWindow, writeAndPrint, docTypeToPrinterRole } from './printService';
import { buildDefaultLabelBlocks, buildLabelPrintDocument, resolveQrDataUrls } from './labelRenderer';
import { PAPER_SIZES, buildInvoicePrintDocument, resolveInvoiceQrDataUrls } from './invoiceRenderer';
import { invoiceStudioApi } from '../api/modules';
import dayjs from 'dayjs';

/**
 * Resolves the tenant's active Invoice Studio template for `docType` (e.g.
 * 'SALES_BILL', 'ESTIMATE', 'ORDER_BOOKING') and, if one exists, prints
 * `data` through it via invoiceRenderer.js.
 *
 * Returns { printed, result }:
 *   - printed: whether a template exists and was used at all — this is
 *     what callers check to decide "skip my own hardcoded fallback layout"
 *     vs "no template designed yet, build the fallback." It does NOT mean
 *     the print job itself succeeded — printed=true, result.success=false
 *     is a real, distinct case (template existed, QZ send failed).
 *   - result: printHTML()'s own { success, usedFallback, error? }, or null
 *     when printed=false (nothing was ever sent to print).
 *
 * The printer ROLE is derived from `docType` (docTypeToPrinterRole) — a
 * Quotation always goes to the Quotation printer, a Sales Bill always to
 * the Sales Bill printer, regardless of what paper size that document
 * happens to be designed for. Paper size (A4 vs 80mm/58mm thermal) only
 * decides the print WINDOW/layout dimensions used when QZ Tray isn't
 * connected and the browser dialog opens instead — it used to also pick
 * the printer role, which meant every A4-formatted document (quotations,
 * purchase bills, credit notes...) collapsed onto one shared 'regular'
 * printer no matter its actual document type.
 */
// Stamps a "SHOP COPY" / "CUSTOMER COPY" banner onto the very top of a
// print document's <body> — done as a plain string insertion (not a change
// to buildInvoicePrintDocument itself) so it shows up regardless of what a
// tenant's own Invoice Studio template happens to contain; the template
// doesn't need to know or care about copy labels at all.
const stampCopyLabel = (html, copyLabel) => {
  if (!copyLabel) return html;
  const banner = `<div style="text-align:center;font-weight:bold;font-size:12px;letter-spacing:1px;padding:3px 0;border-bottom:2px dashed #000;margin-bottom:4px;">*** ${copyLabel.toUpperCase()} ***</div>`;
  return /<body[^>]*>/i.test(html)
    ? html.replace(/(<body[^>]*>)/i, `$1${banner}`)
    : banner + html;
};

export const printFromInvoiceStudio = async (docType, data, docNumber, printerNameOverride, copyLabel) => {
  let blocks = null, paperKey = 'A4';
  try {
    const res = await invoiceStudioApi.resolve(docType);
    const row = res.data?.data;
    const parsed = typeof row?.Components === 'string' ? JSON.parse(row.Components) : row?.Components;
    if (parsed?.length) {
      blocks = parsed;
      paperKey = row.Paper_Size || 'A4';
    }
  } catch {
    // No active template for this tenant/document type — caller falls back.
  }
  if (!blocks) return { printed: false, result: null };

  const paper = PAPER_SIZES[paperKey] || PAPER_SIZES.A4;
  const role = docTypeToPrinterRole(docType);
  const connected = isQZConnected();
  const printWindow = connected ? null : openPrintWindow('width=500,height=700');

  const qrDataUrls = await resolveInvoiceQrDataUrls(blocks, data);
  const html = stampCopyLabel(buildInvoicePrintDocument(blocks, paper.w, paper.h, data, qrDataUrls, { wMM: paper.wMM, hMM: paper.hMM }), copyLabel);

  if (connected) {
    const result = await printHTML(role, html, { docType, docNumber, printerNameOverride });
    return { printed: true, result };
  }
  writeAndPrint(printWindow, html);
  return { printed: true, result: { success: true, usedFallback: true } };
};

/**
 * Generates and prints a thermal receipt (80mm) for a sale — routed through
 * the 'receipt' printer role (silent via QZ Tray if configured, or the
 * standard print dialog otherwise).
 *
 * If the tenant has an active Invoice Studio template for SALES_BILL, that
 * design is used instead (with real sale data) — this hardcoded plain-text
 * layout only runs as the fallback for tenants who haven't designed one yet.
 *
 * Returns { success, usedFallback, error? } (spec §26) — the sale itself is
 * already saved by the time this is called; a failed print here must never
 * be confused with a failed sale. Callers that care (POS, reprint) should
 * await this and show a distinct "saved, but printing failed" message
 * rather than assuming print always succeeds.
 */
/**
 * The exact data shape printThermalReceipt hands to the Invoice Studio
 * SALES_BILL template — pulled out on its own so a "Preview" step (see
 * InvoicePreviewModal.jsx) can render the SAME data the real print uses,
 * rather than a second, hand-maintained copy of this mapping that could
 * silently drift from what actually prints.
 */
// Payment modes where the customer actually needs the shop's own bank
// details (to transfer the money, or just to keep for their records) —
// matches POSPage.jsx's own BANK_SELECT_MODES, kept as a separate literal
// here rather than imported since this file has no business depending on
// POS-specific state, just the printed outcome.
const BANK_DETAIL_PAYMENT_MODES = new Set(['NEFT', 'RTGS', 'IMPS', 'Bank Transfer', 'Debit Card']);

export const buildSalesBillStudioData = (sale, items, tenant, bankAccount) => ({
  shop_name: tenant?.Company_Name, shop_address: tenant?.Address, shop_city: tenant?.City,
  shop_phone: tenant?.Phone, shop_gst: tenant?.GST_No, shop_logo: tenant?.Logo_URL,
  invoice_no: sale.Invoice_Number, invoice_date: dayjs(sale.Sale_Date).format('DD-MMM-YYYY HH:mm'),
  invoice_type: sale.Sale_Type, counter_name: sale.Counter_Name,
  customer_name: sale.Customer_Name || 'Walk-in', customer_mobile: sale.Customer_Mobile,
  items: items.map((item) => ({
    item_name: item.Item_Type_Name || 'Item', purity: item.Purity_Code,
    gross_weight: item.Gross_Weight, net_weight: item.Net_Gold_Weight || item.Gross_Weight,
    rate: item.Gold_Rate_Per_Gram, making_charge: item.Making_Charge_Applied,
    gst_amount: item.GST_Amount, huid: item.HUID_Number, hsn: item.HSN_Code, amount: item.Total_Line_Price,
  })),
  // Aggregates the Totals block reads directly (gold_value/making_total) —
  // computed here once rather than asking every caller to total its own
  // item list the same way.
  gold_value: items.reduce((s, i) => s + (parseFloat(i.Gold_Rate_Per_Gram || 0) * parseFloat(i.Net_Gold_Weight || i.Gross_Weight || 0)), 0),
  making_total: items.reduce((s, i) => s + parseFloat(i.Making_Charge_Applied || 0), 0),
  subtotal: sale.Subtotal_Amount, discount: sale.Discount_Amount, gst_amt: sale.GST_Amount,
  cgst_amt: sale.CGST_Amount, sgst_amt: sale.SGST_Amount, igst_amt: sale.IGST_Amount,
  old_gold_value: sale.Old_Gold_Exchange_Amount, scheme_adj: sale.Scheme_Adjustment_Amount,
  voucher_amt: sale.Voucher_Amount, round_off: sale.Round_Off_Amount, net_payable: sale.Net_Payable_Amount,
  payment_mode: sale.Payment_Mode, payment_ref: sale.Payment_Reference,
  amount_paid: sale.Amount_Paid, balance: sale.Balance_Amount,
  // Only populated for a bank-routed payment mode, and only when the caller
  // actually has the matching bank account on hand (POS passes the one the
  // biller picked for this sale) — never shown for a plain Cash/UPI/Card sale.
  ...(BANK_DETAIL_PAYMENT_MODES.has(sale.Payment_Mode) && bankAccount ? {
    bank_account: `${bankAccount.Bank_Name} - ${bankAccount.Account_Number}`,
    bank_ifsc: bankAccount.IFSC_Code,
  } : {}),
});

export const printThermalReceipt = async (sale, items, tenant, printerNameOverride, copyLabel, bankAccount) => {
  const studioData = buildSalesBillStudioData(sale, items, tenant, bankAccount);
  const studioAttempt = await printFromInvoiceStudio('SALES_BILL', studioData, sale.Invoice_Number, printerNameOverride, copyLabel);
  if (studioAttempt.printed) return studioAttempt.result;

  const MAX_CHARS = 48;
  const divider = '-'.repeat(MAX_CHARS);
  const doubleLine = '='.repeat(MAX_CHARS);
  const center = (text) => {
    const pad = Math.max(0, Math.floor((MAX_CHARS - text.length) / 2));
    return ' '.repeat(pad) + text;
  };

  const lines = [];
  if (copyLabel) { lines.push(center(`*** ${copyLabel.toUpperCase()} ***`)); lines.push(doubleLine); }
  lines.push(center(tenant?.Company_Name || 'JEWELLERY STORE'));
  if (tenant?.GST_No) lines.push(center(`GST: ${tenant.GST_No}`));
  if (tenant?.Phone) lines.push(center(`Ph: ${tenant.Phone}`));
  lines.push(doubleLine);
  lines.push(`Bill No : ${sale.Invoice_Number}`);
  lines.push(`Date    : ${dayjs(sale.Sale_Date).format('DD-MMM-YYYY HH:mm')}`);
  lines.push(`Customer: ${sale.Customer_Name || 'Walk-in'}`);
  if (sale.Customer_Mobile) lines.push(`Mobile  : ${sale.Customer_Mobile}`);
  lines.push(divider);
  lines.push(`${'Item'.padEnd(22)} ${'Wt'.padStart(7)} ${'Amt'.padStart(10)}`);
  lines.push(divider);

  items.forEach((item) => {
    const name = (item.Item_Type_Name || 'Item').substring(0, 20);
    const grossWt = formatWeight(item.Gross_Weight);
    const netWt   = formatWeight(
      parseFloat(item.Net_Gold_Weight || item.Gross_Weight || 0)
    );
    const amount = `₹${parseFloat(item.Total_Line_Price || 0).toLocaleString('en-IN')}`;
    lines.push(`${name.padEnd(22)} ${grossWt.padStart(7)} ${amount.padStart(10)}`);
    lines.push(`  Net Gold Wt: ${netWt.padStart(8)} | ${item.Purity_Code || '-'}${item.HSN_Code ? ` | HSN: ${item.HSN_Code}` : ''}`);
    lines.push(`  Rate: ₹${parseFloat(item.Gold_Rate_Per_Gram || 0).toLocaleString('en-IN')}/g`);
    if (parseFloat(item.Making_Charge_Applied || 0) > 0) {
      lines.push(`  Making: ₹${parseFloat(item.Making_Charge_Applied).toLocaleString('en-IN')}`);
    }
    lines.push('');
  });

  lines.push(divider);
  lines.push(`Subtotal  : ${formatCurrency(sale.Subtotal_Amount).padStart(15)}`);
  if (parseFloat(sale.Discount_Amount || 0) > 0) {
    lines.push(`Discount  : ${('-' + formatCurrency(sale.Discount_Amount)).padStart(15)}`);
  }
  // sales.js has computed and stored a real CGST/SGST/IGST split (per the
  // customer's registered state vs. the shop's own) since the GST-report
  // batch — this used to collapse it back into one flat "GST (3%)" line
  // regardless of the actual split, which isn't what a GST-compliant
  // retail invoice is supposed to show.
  const cgst = parseFloat(sale.CGST_Amount || 0);
  const sgst = parseFloat(sale.SGST_Amount || 0);
  const igst = parseFloat(sale.IGST_Amount || 0);
  if (cgst > 0 || sgst > 0) {
    lines.push(`CGST      : ${formatCurrency(cgst).padStart(15)}`);
    lines.push(`SGST      : ${formatCurrency(sgst).padStart(15)}`);
  } else if (igst > 0) {
    lines.push(`IGST      : ${formatCurrency(igst).padStart(15)}`);
  } else {
    // Older sales / any caller that never sent a GST_Percentage at all —
    // no split was ever computed, so fall back to the one combined figure.
    lines.push(`GST       : ${formatCurrency(sale.GST_Amount).padStart(15)}`);
  }
  if (parseFloat(sale.Old_Gold_Exchange_Amount || 0) > 0) {
    lines.push(`Old Gold  : ${('-' + formatCurrency(sale.Old_Gold_Exchange_Amount)).padStart(15)}`);
  }
  if (parseFloat(sale.Scheme_Adjustment_Amount || 0) > 0) {
    lines.push(`Scheme Adj: ${('-' + formatCurrency(sale.Scheme_Adjustment_Amount)).padStart(15)}`);
  }
  if (parseFloat(sale.Voucher_Amount || 0) > 0) {
    lines.push(`Voucher   : ${('-' + formatCurrency(sale.Voucher_Amount)).padStart(15)}`);
  }
  lines.push(doubleLine);
  lines.push(`TOTAL     : ${formatCurrency(sale.Net_Payable_Amount).padStart(15)}`);
  lines.push(doubleLine);
  lines.push(`Gross Wt  : ${formatWeight(sale.Total_Gross_Weight || 0).padStart(15)}`);
  lines.push(`Net Gold  : ${formatWeight(sale.Total_Net_Gold_Weight || 0).padStart(15)}`);
  lines.push(divider);
  lines.push(`Payment   : ${sale.Payment_Mode || '-'}`);
  if (sale.Payment_Reference) lines.push(`Ref       : ${sale.Payment_Reference}`);
  if (BANK_DETAIL_PAYMENT_MODES.has(sale.Payment_Mode) && bankAccount) {
    lines.push(`Paid To   : ${bankAccount.Bank_Name} - ${bankAccount.Account_Number}`);
    lines.push(`IFSC      : ${bankAccount.IFSC_Code}`);
  }
  lines.push('');
  lines.push(center('Thank You! Visit Again'));
  lines.push(center('E. & O.E.'));
  lines.push('');
  lines.push('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page { margin: 0; size: 80mm auto; }
        body {
          font-family: 'Courier New', Courier, monospace;
          font-size: 11pt;
          width: 80mm;
          margin: 2mm;
          white-space: pre;
          line-height: 1.3;
        }
        @media print { body { margin: 0; } }
      </style>
    </head>
    <body>${lines.join('\n')}</body>
    </html>
  `;
  return printHTML('receipt', html, { windowSize: 'width=400,height=600', docType: 'Sales Bill', docNumber: sale.Invoice_Number, printerNameOverride });
};

// ── Repair job-card receipts ────────────────────────────────────────────────
// Two distinct moments in the repair workflow print a receipt: intake (the
// token a customer takes away the moment they drop an item off — proof of
// what was received, the estimate, and any advance) and delivery (the final
// settlement receipt handed over when they collect the finished item). Both
// map onto the REPAIR_RECEIPT / REPAIR_DELIVERY doc types the backend
// (routes/invoiceStudio.js) already defines sample data for — so a tenant
// who designs either template in Invoice Studio gets it automatically; this
// hardcoded layout is only the fallback for one who hasn't yet.
const buildRepairReceiptStudioData = (repair, tenant, karigarName) => ({
  shop_name: tenant?.Company_Name, shop_address: tenant?.Address, shop_gst: tenant?.GST_No, shop_phone: tenant?.Phone,
  job_card: repair.Job_Card_Number,
  customer_name: repair.Customer_Name || 'Walk-in', customer_mobile: repair.Customer_Mobile,
  item_description: repair.Item_Description,
  issue_date: dayjs(repair.Received_Date || new Date()).format('DD-MMM-YYYY HH:mm'),
  expected_delivery: repair.Expected_Delivery ? dayjs(repair.Expected_Delivery).format('DD-MMM-YYYY') : '-',
  work_required: repair.Repair_Work_Required || '-',
  estimate: formatCurrency(repair.Estimate_Amount || 0),
  advance: formatCurrency(repair.Advance_Paid || 0),
  balance: formatCurrency(Math.max(0, parseFloat(repair.Estimate_Amount || 0) - parseFloat(repair.Advance_Paid || 0))),
  karigar: karigarName || 'Not yet assigned',
});

/**
 * Prints the intake receipt — the slip a customer takes away the moment
 * staff creates the job card. Call right after repairApi.create() succeeds.
 */
export const printRepairJobCardReceipt = async (repair, tenant, karigarName, printerNameOverride) => {
  const studioData = buildRepairReceiptStudioData(repair, tenant, karigarName);
  const studioAttempt = await printFromInvoiceStudio('REPAIR_RECEIPT', studioData, repair.Job_Card_Number, printerNameOverride);
  if (studioAttempt.printed) return studioAttempt.result;

  const MAX_CHARS = 42;
  const divider = '-'.repeat(MAX_CHARS);
  const doubleLine = '='.repeat(MAX_CHARS);
  const center = (text) => ' '.repeat(Math.max(0, Math.floor((MAX_CHARS - text.length) / 2))) + text;

  const lines = [];
  lines.push(center(tenant?.Company_Name || 'JEWELLERY STORE'));
  if (tenant?.GST_No) lines.push(center(`GST: ${tenant.GST_No}`));
  lines.push(doubleLine);
  lines.push(center('REPAIR JOB CARD RECEIPT'));
  lines.push(doubleLine);
  lines.push(`Job Card : ${repair.Job_Card_Number}`);
  lines.push(`Date     : ${dayjs(repair.Received_Date || new Date()).format('DD-MMM-YYYY HH:mm')}`);
  lines.push(`Customer : ${repair.Customer_Name || 'Walk-in'}`);
  if (repair.Customer_Mobile) lines.push(`Mobile   : ${repair.Customer_Mobile}`);
  lines.push(divider);
  lines.push(`Item     : ${repair.Item_Description || '-'}`);
  if (repair.Purity || repair.Item_Weight) lines.push(`Purity/Wt: ${repair.Purity || '-'} / ${repair.Item_Weight ? `${repair.Item_Weight} g` : '-'}`);
  lines.push(`Work Req : ${repair.Repair_Work_Required || '-'}`);
  lines.push(`Karigar  : ${karigarName || 'Not yet assigned'}`);
  lines.push(divider);
  lines.push(`Estimate     : ${formatCurrency(repair.Estimate_Amount || 0)}`);
  lines.push(`Advance Paid : ${formatCurrency(repair.Advance_Paid || 0)}`);
  lines.push(`Balance Due  : ${formatCurrency(Math.max(0, parseFloat(repair.Estimate_Amount || 0) - parseFloat(repair.Advance_Paid || 0)))}`);
  lines.push(`Expected By  : ${repair.Expected_Delivery ? dayjs(repair.Expected_Delivery).format('DD-MMM-YYYY') : '-'}`);
  lines.push(doubleLine);
  lines.push(center('Please bring this receipt'));
  lines.push(center('when collecting your item.'));
  lines.push(center('Thank You!'));
  lines.push('');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { margin: 0; size: 80mm auto; }
    body { font-family: 'Courier New', Courier, monospace; font-size: 11pt; width: 80mm; margin: 2mm; white-space: pre-wrap; line-height: 1.3; }
    @media print { body { margin: 0; } }
  </style></head><body>${lines.join('\n')}</body></html>`;
  return printHTML('receipt', html, { windowSize: 'width=400,height=600', docType: 'Repair Receipt', docNumber: repair.Job_Card_Number, printerNameOverride });
};

/**
 * Prints the final settlement receipt handed over at delivery — call right
 * after repairApi.deliver() succeeds, with how much was actually collected
 * just now and by what payment mode (separate from any advance paid earlier).
 */
export const printRepairDeliveryReceipt = async (repair, tenant, { collected, paymentMode } = {}) => {
  const totalCharge = parseFloat(repair.Total_Charge || 0);
  const advancePaid = parseFloat(repair.Advance_Paid || 0) - Math.max(0, collected || 0); // pre-delivery advance only
  const studioData = {
    ...buildRepairReceiptStudioData(repair, tenant),
    estimate: formatCurrency(totalCharge), advance: formatCurrency(Math.max(0, advancePaid)),
    balance: formatCurrency(0),
  };
  const studioAttempt = await printFromInvoiceStudio('REPAIR_DELIVERY', studioData, repair.Job_Card_Number);
  if (studioAttempt.printed) return studioAttempt.result;

  const MAX_CHARS = 42;
  const divider = '-'.repeat(MAX_CHARS);
  const doubleLine = '='.repeat(MAX_CHARS);
  const center = (text) => ' '.repeat(Math.max(0, Math.floor((MAX_CHARS - text.length) / 2))) + text;

  const lines = [];
  lines.push(center(tenant?.Company_Name || 'JEWELLERY STORE'));
  lines.push(doubleLine);
  lines.push(center('REPAIR DELIVERY RECEIPT'));
  lines.push(doubleLine);
  lines.push(`Job Card : ${repair.Job_Card_Number}`);
  lines.push(`Date     : ${dayjs().format('DD-MMM-YYYY HH:mm')}`);
  lines.push(`Customer : ${repair.Customer_Name || 'Walk-in'}`);
  lines.push(divider);
  lines.push(`Item     : ${repair.Item_Description || '-'}`);
  lines.push(divider);
  lines.push(`Labour Charge    : ${formatCurrency(repair.Labour_Charge || 0)}`);
  lines.push(`Material Charge  : ${formatCurrency(repair.Material_Charge || 0)}`);
  lines.push(`Total Charge     : ${formatCurrency(totalCharge)}`);
  lines.push(`Advance Paid     : ${formatCurrency(Math.max(0, advancePaid))}`);
  lines.push(`Collected Now    : ${formatCurrency(collected || 0)} (${paymentMode || 'Cash'})`);
  lines.push(doubleLine);
  lines.push(center('BALANCE: PAID IN FULL'));
  lines.push(doubleLine);
  lines.push(center('Thank You! Visit Again'));
  lines.push('');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { margin: 0; size: 80mm auto; }
    body { font-family: 'Courier New', Courier, monospace; font-size: 11pt; width: 80mm; margin: 2mm; white-space: pre-wrap; line-height: 1.3; }
    @media print { body { margin: 0; } }
  </style></head><body>${lines.join('\n')}</body></html>`;
  return printHTML('receipt', html, { windowSize: 'width=400,height=600', docType: 'Repair Delivery', docNumber: repair.Job_Card_Number });
};

// Fallback layout used only if the tenant hasn't designed/saved a label in
// the Label Designer yet (client/src/pages/admin/LabelDesignerPage.jsx).
const DEFAULT_LABEL_WIDTH_MM = 60;
const DEFAULT_LABEL_HEIGHT_MM = 40;

/**
 * Prints a barcode/RFID label for an ornament, using the tenant's saved
 * Label Designer template (falls back to a built-in default layout if none
 * has been saved yet) — routed through the 'barcode' printer role
 * (silent via QZ Tray if configured, or the standard print dialog otherwise).
 * The QR encodes the Article_Number — scans into the same barcode/search
 * fields a CODE128 barcode would, just faster and more scan-tolerant.
 *
 * Returns { success, usedFallback, error? } (spec §26), same contract as
 * printThermalReceipt — a failed label print never means the ornament
 * itself wasn't saved.
 */
export const printBarcodeLabel = async (ornament, shopName, printerNameOverride) => {
  // If QZ Tray isn't connected, open the window synchronously now — same
  // tick as the click — so popup blockers don't treat the later async
  // template/QR work as an untrusted, non-gesture action. If QZ IS
  // connected, no window is ever needed — printHTML() prints silently.
  const connected = isQZConnected();
  const printWindow = connected ? null : openPrintWindow('width=300,height=260');

  let widthMm = DEFAULT_LABEL_WIDTH_MM, heightMm = DEFAULT_LABEL_HEIGHT_MM, blocks = null;
  try {
    const res = await invoiceStudioApi.resolve('BARCODE_LABEL');
    const raw = res.data?.data?.Components;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed?.blocks?.length) {
      widthMm = parsed.canvasWidthMm || widthMm;
      heightMm = parsed.canvasHeightMm || heightMm;
      blocks = parsed.blocks;
    }
  } catch {
    // No saved label template yet — fall back to the built-in default layout.
  }
  if (!blocks) blocks = buildDefaultLabelBlocks(widthMm, heightMm);

  const data = { ...ornament, Shop_Name: shopName };
  const qrDataUrls = await resolveQrDataUrls(blocks, data);
  const html = buildLabelPrintDocument(blocks, widthMm, heightMm, data, qrDataUrls);

  if (connected) return printHTML('barcode', html, { docType: 'Barcode', docNumber: ornament?.Article_Number, printerNameOverride });
  writeAndPrint(printWindow, html);
  return { success: true, usedFallback: true };
};

/**
 * Prints the receipt a customer takes away for a Sales Return — call right
 * after salesReturnApi.create() succeeds. Routes through the SALES_RETURN
 * Invoice Studio doc type (mapped to the 'credit_note' printer role) first,
 * falling back to a plain thermal layout if no template's been designed.
 */
export const printSalesReturnReceipt = async (returnRow, tenant) => {
  // Bin Management's Log Return form writes the item's name into
  // Item_Category (free text, e.g. "Ring"), not Item_Description —
  // both columns exist on tbl_bin_sales_return, so fall back rather
  // than print a blank line for every return logged through that form.
  const itemDescription = returnRow.Item_Description || returnRow.Item_Category || '-';
  const studioData = {
    shop_name: tenant?.Company_Name, shop_address: tenant?.Address, shop_gst: tenant?.GST_No, shop_phone: tenant?.Phone,
    voucher_number: returnRow.Voucher_ID, return_date: dayjs(returnRow.Return_Date).format('DD-MMM-YYYY'),
    original_invoice: returnRow.Original_Invoice_Number, customer_name: returnRow.Customer_Name || 'Walk-in',
    customer_mobile: returnRow.Customer_Mobile, item_description: itemDescription,
    purity: returnRow.Purity, gross_weight: returnRow.Gross_Weight, return_reason: returnRow.Return_Reason,
    refund_mode: returnRow.Refund_Mode, refund_amount: formatCurrency(returnRow.Refund_Amount),
  };
  const studioAttempt = await printFromInvoiceStudio('SALES_RETURN', studioData, returnRow.Voucher_ID);
  if (studioAttempt.printed) return studioAttempt.result;

  const MAX_CHARS = 42;
  const divider = '-'.repeat(MAX_CHARS);
  const doubleLine = '='.repeat(MAX_CHARS);
  const center = (text) => ' '.repeat(Math.max(0, Math.floor((MAX_CHARS - text.length) / 2))) + text;

  const lines = [];
  lines.push(center(tenant?.Company_Name || 'JEWELLERY STORE'));
  lines.push(doubleLine);
  lines.push(center('SALES RETURN RECEIPT'));
  lines.push(doubleLine);
  lines.push(`Voucher  : ${returnRow.Voucher_ID}`);
  lines.push(`Date     : ${dayjs(returnRow.Return_Date).format('DD-MMM-YYYY')}`);
  lines.push(`Against  : ${returnRow.Original_Invoice_Number || '-'}`);
  lines.push(`Customer : ${returnRow.Customer_Name || 'Walk-in'}`);
  if (returnRow.Customer_Mobile) lines.push(`Mobile   : ${returnRow.Customer_Mobile}`);
  lines.push(divider);
  lines.push(`Item     : ${itemDescription}`);
  if (returnRow.Purity || returnRow.Gross_Weight) lines.push(`Purity/Wt: ${returnRow.Purity || '-'} / ${returnRow.Gross_Weight ? `${returnRow.Gross_Weight} g` : '-'}`);
  lines.push(`Reason   : ${returnRow.Return_Reason || '-'}`);
  lines.push(divider);
  lines.push(`Refund Mode  : ${returnRow.Refund_Mode}`);
  lines.push(`Refund Amount: ${formatCurrency(returnRow.Refund_Amount)}`);
  lines.push(doubleLine);
  lines.push(center('Thank You!'));
  lines.push('');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { margin: 0; size: 80mm auto; }
    body { font-family: 'Courier New', Courier, monospace; font-size: 11pt; width: 80mm; margin: 2mm; white-space: pre-wrap; line-height: 1.3; }
    @media print { body { margin: 0; } }
  </style></head><body>${lines.join('\n')}</body></html>`;
  return printHTML('credit_note', html, { windowSize: 'width=400,height=600', docType: 'Sales Return', docNumber: returnRow.Voucher_ID });
};

/**
 * Prints the receipt handed over for a Purchase Return — the shop gives
 * back a bought item and hands the party a slip confirming the cash
 * recovered. Routes through the PURCHASE_RETURN Invoice Studio doc type
 * (mapped to the 'debit_note' printer role) first, falling back to plain
 * thermal text if no template's been designed.
 */
export const printPurchaseReturnReceipt = async (returnRow, tenant) => {
  const studioData = {
    shop_name: tenant?.Company_Name, shop_address: tenant?.Address, shop_gst: tenant?.GST_No, shop_phone: tenant?.Phone,
    voucher_number: returnRow.Voucher_ID, return_date: dayjs(returnRow.Return_Date).format('DD-MMM-YYYY'),
    original_purchase: returnRow.Original_Purchase_Number, party_name: returnRow.Party_Name || 'Walk-in',
    party_mobile: returnRow.Party_Mobile, item_description: returnRow.Item_Description,
    gross_weight: returnRow.Gross_Weight, return_reason: returnRow.Return_Reason,
    repayment_mode: returnRow.Repayment_Mode, repayment_amount: formatCurrency(returnRow.Repayment_Amount),
  };
  const studioAttempt = await printFromInvoiceStudio('PURCHASE_RETURN', studioData, returnRow.Voucher_ID);
  if (studioAttempt.printed) return studioAttempt.result;

  const MAX_CHARS = 42;
  const divider = '-'.repeat(MAX_CHARS);
  const doubleLine = '='.repeat(MAX_CHARS);
  const center = (text) => ' '.repeat(Math.max(0, Math.floor((MAX_CHARS - text.length) / 2))) + text;

  const lines = [];
  lines.push(center(tenant?.Company_Name || 'JEWELLERY STORE'));
  lines.push(doubleLine);
  lines.push(center('PURCHASE RETURN RECEIPT'));
  lines.push(doubleLine);
  lines.push(`Voucher  : ${returnRow.Voucher_ID}`);
  lines.push(`Date     : ${dayjs(returnRow.Return_Date).format('DD-MMM-YYYY')}`);
  lines.push(`Against  : ${returnRow.Original_Purchase_Number || '-'}`);
  lines.push(`Party    : ${returnRow.Party_Name || 'Walk-in'}`);
  if (returnRow.Party_Mobile) lines.push(`Mobile   : ${returnRow.Party_Mobile}`);
  lines.push(divider);
  lines.push(`Item     : ${returnRow.Item_Description || '-'}`);
  if (returnRow.Gross_Weight) lines.push(`Weight   : ${returnRow.Gross_Weight} g`);
  lines.push(`Reason   : ${returnRow.Return_Reason || '-'}`);
  lines.push(divider);
  lines.push(`Repaid Mode  : ${returnRow.Repayment_Mode}`);
  lines.push(`Repaid Amount: ${formatCurrency(returnRow.Repayment_Amount)}`);
  lines.push(doubleLine);
  lines.push(center('Thank You!'));
  lines.push('');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { margin: 0; size: 80mm auto; }
    body { font-family: 'Courier New', Courier, monospace; font-size: 11pt; width: 80mm; margin: 2mm; white-space: pre-wrap; line-height: 1.3; }
    @media print { body { margin: 0; } }
  </style></head><body>${lines.join('\n')}</body></html>`;
  return printHTML('debit_note', html, { windowSize: 'width=400,height=600', docType: 'Purchase Return', docNumber: returnRow.Voucher_ID });
};

/**
 * Prints the slip for a cancelled order's advance refund — confirms to
 * the customer exactly what was refunded (and any cancellation fee kept
 * back). Routes through the ORDER_CANCEL Invoice Studio doc type first
 * (mapped to the 'credit_note' role, same direction as a sales return
 * refund — cash going back to the customer), falling back to plain
 * thermal text if no template's been designed.
 */
export const printOrderCancellationReceipt = async (order, tenant) => {
  const studioData = {
    shop_name: tenant?.Company_Name, shop_address: tenant?.Address, shop_gst: tenant?.GST_No, shop_phone: tenant?.Phone,
    voucher_number: order.Voucher_ID, cancel_date: dayjs().format('DD-MMM-YYYY'),
    party_name: order.Party_Name || 'Walk-in', party_mobile: order.Party_Mobile,
    item_description: order.Item_Description, advance_amount: formatCurrency(order.Advance_Amount),
    refund_amount: formatCurrency(order.Refund_Amount), cancellation_fee: formatCurrency(order.Cancellation_Fee),
  };
  const studioAttempt = await printFromInvoiceStudio('ORDER_CANCEL', studioData, order.Voucher_ID);
  if (studioAttempt.printed) return studioAttempt.result;

  const MAX_CHARS = 42;
  const divider = '-'.repeat(MAX_CHARS);
  const doubleLine = '='.repeat(MAX_CHARS);
  const center = (text) => ' '.repeat(Math.max(0, Math.floor((MAX_CHARS - text.length) / 2))) + text;

  const lines = [];
  lines.push(center(tenant?.Company_Name || 'JEWELLERY STORE'));
  lines.push(doubleLine);
  lines.push(center('ORDER CANCELLATION & REFUND'));
  lines.push(doubleLine);
  lines.push(`Voucher  : ${order.Voucher_ID}`);
  lines.push(`Date     : ${dayjs().format('DD-MMM-YYYY')}`);
  lines.push(`Party    : ${order.Party_Name || 'Walk-in'}`);
  if (order.Party_Mobile) lines.push(`Mobile   : ${order.Party_Mobile}`);
  lines.push(divider);
  lines.push(`Item     : ${order.Item_Description || '-'}`);
  lines.push(`Advance Collected : ${formatCurrency(order.Advance_Amount)}`);
  if (order.Cancellation_Fee > 0) lines.push(`Cancellation Fee   : ${formatCurrency(order.Cancellation_Fee)}`);
  lines.push(`Refund Mode  : ${order.Refund_Mode}`);
  lines.push(`Refund Amount: ${formatCurrency(order.Refund_Amount)}`);
  lines.push(doubleLine);
  lines.push(center('Thank You!'));
  lines.push('');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    @page { margin: 0; size: 80mm auto; }
    body { font-family: 'Courier New', Courier, monospace; font-size: 11pt; width: 80mm; margin: 2mm; white-space: pre-wrap; line-height: 1.3; }
    @media print { body { margin: 0; } }
  </style></head><body>${lines.join('\n')}</body></html>`;
  return printHTML('credit_note', html, { windowSize: 'width=400,height=600', docType: 'Order Cancellation', docNumber: order.Voucher_ID });
};
