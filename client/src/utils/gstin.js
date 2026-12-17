/**
 * GSTIN decode/validate — a GSTIN encodes real data in its own characters
 * (state code + the business's PAN), so State and PAN can be filled in
 * instantly and for free, with no external lookup, the moment a
 * well-formed GSTIN is typed. This is NOT a government/business-registry
 * lookup — it cannot fill in the registered company name or address, since
 * those aren't encoded in the GSTIN itself. That needs a real GST
 * verification API (e.g. a GSP/ASP provider) with its own account and
 * per-call cost, which isn't wired up — see CustomersPage.jsx's usage of
 * this module for the user-facing note about that gap.
 *
 * Deliberately does NOT verify the trailing checksum digit — the official
 * algorithm couldn't be confirmed against more than one trusted example
 * here, and getting it subtly wrong would reject perfectly valid GSTINs.
 * Format + state/PAN decode below are plain structural facts, not an
 * algorithm, so there's no equivalent risk.
 *
 * Format (15 chars): SS PPPPPPPPPP E Z C
 *   SS         - 2-digit state code (GST_STATE_CODES below)
 *   PPPPPPPPPP - the 10-char PAN of the business
 *   E          - entity/registration number for that PAN in that state
 *   Z          - fixed literal 'Z'
 *   C          - checksum digit (not verified — see above)
 */

// Official GST state/UT codes (01-38, plus a few reserved for future UTs).
export const GST_STATE_CODES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab',
  '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram',
  '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '25': 'Daman and Diu', '26': 'Dadra and Nagar Haveli',
  '27': 'Maharashtra', '28': 'Andhra Pradesh (Old)', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh',
};

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * Validates shape and decodes what a GSTIN carries by construction.
 * Returns null for anything not a complete, well-formed 15-char GSTIN (so
 * callers can stay silent while the user is still mid-type) or
 * { valid, stateCode, stateName, pan, error } once it is.
 */
export function decodeGstin(raw) {
  const gstin = (raw || '').trim().toUpperCase();
  if (gstin.length !== 15) return null;
  if (!GSTIN_RE.test(gstin)) {
    return { valid: false, error: 'Doesn’t match the GSTIN format.' };
  }
  const stateCode = gstin.slice(0, 2);
  const stateName = GST_STATE_CODES[stateCode];
  if (!stateName) {
    return { valid: false, error: 'Unrecognized state code.' };
  }
  return {
    valid: true,
    stateCode,
    stateName,
    pan: gstin.slice(2, 12),
  };
}
