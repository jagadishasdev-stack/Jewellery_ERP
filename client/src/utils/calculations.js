/**
 * Jewellery pricing calculations
 */

/**
 * Calculate complete pricing for an ornament.
 */
export const calculateOrnamentPrice = ({
  netGoldWeight,
  goldRate,
  makingChargePerGram,
  wastagePercent = 3,
  discountPercent = 0,
  gstPercent = 3,
  stoneValue = 0,
}) => {
  const net = parseFloat(netGoldWeight) || 0;
  const rate = parseFloat(goldRate) || 0;
  const making = parseFloat(makingChargePerGram) || 0;
  const wastage = parseFloat(wastagePercent) || 0;
  const discount = parseFloat(discountPercent) || 0;
  const gst = parseFloat(gstPercent) || 0;

  const goldValue = net * rate;
  const makingChargeTotal = net * making;
  const wastageWeight = (net * wastage) / 100;
  const wastageAmount = wastageWeight * rate;
  const subtotal = goldValue + makingChargeTotal + wastageAmount + parseFloat(stoneValue);
  const discountAmount = (subtotal * discount) / 100;
  const taxableValue = subtotal - discountAmount;
  const gstAmount = (taxableValue * gst) / 100;
  const totalPrice = taxableValue + gstAmount;

  return {
    goldValue: goldValue.toFixed(2),
    makingChargeTotal: makingChargeTotal.toFixed(2),
    wastageWeight: wastageWeight.toFixed(3),
    wastageAmount: wastageAmount.toFixed(2),
    discountAmount: discountAmount.toFixed(2),
    taxableValue: taxableValue.toFixed(2),
    gstAmount: gstAmount.toFixed(2),
    totalPrice: totalPrice.toFixed(2),
  };
};

/**
 * Resolves today's actual per-gram rate for a cart item's own metal/purity,
 * instead of trusting whatever Current_Gold_Rate was stored on the ornament
 * at stock-entry time (which could be weeks/months stale by the time it's
 * actually billed). Prefers the day's directly-quoted rate for standard
 * karats (22K/24K/18K/Silver/Platinum — the shop owner sets these by hand,
 * so they're more authoritative than a derived number); any other karat
 * (14K, 20K, ...) is scaled proportionally off 24K, the standard jeweller
 * convention (24K treated as ~100% pure for this purpose).
 */
export const resolveLiveRatePerGram = (purityCode, purityPercentage, metalType, rates) => {
  const code = (purityCode || '').toUpperCase();
  const metal = (metalType || '').toLowerCase();
  if (metal.includes('silver') || code.includes('SIL')) return parseFloat(rates?.rate_silver || 0);
  if (metal.includes('platinum') || code.includes('PLAT')) return parseFloat(rates?.rate_platinum || 0);
  if (code.includes('24')) return parseFloat(rates?.rate_24k || 0);
  if (code.includes('22')) return parseFloat(rates?.rate_22k || 0);
  if (code.includes('18')) return parseFloat(rates?.rate_18k || 0);
  const pct = parseFloat(purityPercentage || 0);
  const base24k = parseFloat(rates?.rate_24k || 0);
  return pct > 0 && base24k > 0 ? Math.round(base24k * (pct / 100) * 100) / 100 : base24k;
};

/**
 * Recomputes a cart item's full pricing (gold value, making, wastage,
 * discount, taxable value, GST, total) from calculateOrnamentPrice, using
 * either the item's own current fields or any overrides passed in (the POS
 * edit-item drawer uses this to live-preview a making-charge/discount/rate
 * change before saving). Weight/purity/type fields are left untouched —
 * those describe the physical tagged piece, not something billing edits.
 */
export const repriceOrnament = (item, overrides = {}) => {
  const net = Math.max(0, parseFloat(item.Net_Gold_Weight || item.Gross_Weight || 0) - parseFloat(item.Stone_Weight || 0));
  const goldRate             = overrides.goldRate             ?? parseFloat(item.Current_Gold_Rate || 0);
  const makingChargePerGram  = overrides.makingChargePerGram  ?? parseFloat(item.Base_Making_Charge_Per_Gram || 0);
  const wastagePercent       = overrides.wastagePercent       ?? parseFloat(item.Wastage_Percentage || 3);
  const discountPercent      = overrides.discountPercent      ?? parseFloat(item.Discount_Percentage || 0);
  const stoneValue = parseFloat(item.Stone_Value_Estimate || 0);

  const calc = calculateOrnamentPrice({
    netGoldWeight: net, goldRate, makingChargePerGram, wastagePercent, discountPercent, gstPercent: 3, stoneValue,
  });

  return {
    ...item,
    Current_Gold_Rate: goldRate,
    Base_Making_Charge_Per_Gram: makingChargePerGram,
    Wastage_Percentage: wastagePercent,
    Discount_Percentage: discountPercent,
    Final_Making_Charge_Total: parseFloat(calc.makingChargeTotal),
    Wastage_Amount: parseFloat(calc.wastageAmount),
    Discount_Amount: parseFloat(calc.discountAmount),
    Taxable_Value: parseFloat(calc.taxableValue),
    GST_Amount: parseFloat(calc.gstAmount),
    Total_Price: parseFloat(calc.totalPrice),
  };
};

/**
 * Format currency in Indian style: ₹1,23,456.78
 */
export const formatCurrency = (value) => {
  const num = parseFloat(value) || 0;
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/**
 * Format weight: 25.350g
 */
export const formatWeight = (value) => {
  return parseFloat(value || 0).toFixed(3) + 'g';
};

/**
 * Calculate old gold exchange value
 */
export const calculateOldGoldExchange = ({ weight, purityPercent, goldRate, meltingDeductPercent = 2 }) => {
  const w = parseFloat(weight) || 0;
  const purity = parseFloat(purityPercent) / 100;
  const rate = parseFloat(goldRate) || 0;
  const meltDeduct = parseFloat(meltingDeductPercent) / 100;

  const pureGoldWeight = w * purity;
  const meltingDeductWeight = pureGoldWeight * meltDeduct;
  const netWeight = pureGoldWeight - meltingDeductWeight;
  const value = netWeight * rate;

  return {
    pureGoldWeight: pureGoldWeight.toFixed(3),
    meltingDeductWeight: meltingDeductWeight.toFixed(3),
    netWeight: netWeight.toFixed(3),
    value: value.toFixed(2),
  };
};

/**
 * Calculate karigar settlement
 */
export const calculateKarigarSettlement = (items) => {
  const totals = items.reduce((acc, item) => {
    const issued = parseFloat(item.Gold_Weight_Issued || 0);
    const returned = parseFloat(item.Gross_Weight_Returned || 0);
    const wastage = parseFloat(item.Wastage_Weight || 0);
    const wagesRate = parseFloat(item.Karigar_Wages_Rate || 0);

    const grossWages = returned * wagesRate;
    const wastageDeduction = wastage * wagesRate;

    acc.totalIssued += issued;
    acc.totalReturned += returned;
    acc.totalWastage += wastage;
    acc.totalGrossWages += grossWages;
    acc.totalWastageDeduction += wastageDeduction;
    acc.totalNetWages += grossWages - wastageDeduction;
    return acc;
  }, { totalIssued: 0, totalReturned: 0, totalWastage: 0, totalGrossWages: 0, totalWastageDeduction: 0, totalNetWages: 0 });

  return totals;
};
