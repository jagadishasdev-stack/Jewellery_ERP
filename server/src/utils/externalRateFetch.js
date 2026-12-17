/**
 * Live gold/silver rate fetch from goodreturns.in — an OPTIONAL convenience
 * for tenants who'd rather pull a reference rate than type it in by hand.
 * This never sets anything on its own: the route just returns numbers for
 * the frontend to pre-fill into the existing manual "Set Rate" form, which
 * staff can still review/edit before saving — same as before this existed.
 *
 * Scraped, not an official API (goodreturns.in doesn't publish one) — the
 * price sits in the page's HTML behind a stable `id="24K-price"` /
 * `id="silver-1g-price"` element, confirmed against both a city page and
 * the national index page. If that markup ever changes, fetches fail
 * loudly (caller falls back to manual entry) rather than guessing.
 */
const CITY_SLUGS = new Set([
  'abu-dhabi','agra','ahmedabad','ajman','alappuzha','aligarh','amaravati','ambur','amravati',
  'amritsar','anantapur','arcot','ariyalur','aurangabad','australia','ayodhya','bagalkot','bahrain',
  'bangalore','bangladesh','bareilly','belgaum','bellary','berhampur','bhadravathi','bhiwandi','bhopal',
  'bhubaneswar','canada','chandigarh','chennai','china','chitradurga','coimbatore','cuddalore','cuttack',
  'dammam','davanagere','delhi','dharmapuri','dindigul','doha','dubai','england','erode','france',
  'fujairah','gadag','germany','ghaziabad','goa','gorakhpur','guntur','gurgaon','guwahati','hosur',
  'hyderabad','indore','jaipur','jalgaon','japan','jayankondam','jhansi','kadapa','kakinada',
  'kallakurichi','kanchipuram','kannur','kanpur','kanyakumari','karaikudi','karur','kerala','khammam',
  'kochi','kodaikanal','kolar','kolhapur','kolkata','kollam','kottayam','kovilpatti','kozhikode',
  'krishnagiri','kumbakonam','kuwait','latur','lucknow','ludhiana','madurai','malappuram','malaysia',
  'mandya','mangalore','mathura','meerut','mirzapur','mohali','moradabad','mumbai','muscat','mysore',
  'nagapattinam','nagercoil','nagpur','namakkal','nashik','nellore','nepal','new-zealand','nizamabad',
  'noida','oman','ooty','pakistan','palakkad','palani','paramakudi','patna','perambalur','pollachi',
  'pondicherry','prayagraj','pudukkottai','pune','qatar','raipur','rajahmundry','rajkot',
  'ramanathapuram','rameswaram','ras-al-khaimah','rourkela','russia','salem','sambalpur','saudi-arabia',
  'sharjah','singapore','sivagangai','solapur','sri-lanka','surat','thane','thanjavur','theni',
  'thrissur','tirunelveli','tirupati','tirupur','tiruvannamalai','tiruvarur','trichy','trivandrum',
  'tumkur','tuticorin','united-arab-emirates','united-states','vadodara','varanasi','vasai-virar',
  'vellore','vijayawada','villupuram','virudhunagar','visakhapatnam','warangal',
]);

const slugify = (city) => String(city || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

const PRICE_IDS = { rate_24k: '24K-price', rate_22k: '22K-price', rate_18k: '18K-price', rate_silver: 'silver-1g-price' };

function extractPrice(html, elementId) {
  const m = html.match(new RegExp(`id="${elementId}"[^>]*>\\s*&#x20b9;\\s*([\\d,]+(?:\\.\\d+)?)`, 'i'));
  if (!m) return null;
  return parseFloat(m[1].replace(/,/g, ''));
}

function extractDate(html) {
  const m = html.match(/id="metal-price-date"[^>]*>([^<]+)</i);
  return m ? m[1].trim() : null;
}

// 15-minute cache per slug — a human clicking "Fetch" a few times in a row
// (or several staff at the same shop) shouldn't each cost goodreturns.in a
// fresh page load; the site itself only updates these pages once a day.
const CACHE_TTL_MS = 15 * 60 * 1000;
const cache = new Map(); // slug -> { data, fetchedAt }

const FETCH_HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; JewelleryERP/1.0; +rate-lookup)' };
const FETCH_TIMEOUT_MS = 8000;

async function fetchHtml(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: FETCH_HEADERS, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {string} city — tenant's City field; falls back to the national
 *   rate page when it isn't one of goodreturns.in's ~170 covered cities.
 * @returns {Promise<{rate_24k:number, rate_22k:number, rate_18k:number, rate_silver:number, city_used:string, is_national_fallback:boolean, source_date:string, fetched_at:string}>}
 */
async function fetchGoodReturnsRates(city) {
  const slug = slugify(city);
  const useCity = CITY_SLUGS.has(slug);
  const cacheKey = useCity ? slug : '__national__';

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.data;

  const goldUrl = useCity ? `https://www.goodreturns.in/gold-rates/${slug}.html` : 'https://www.goodreturns.in/gold-rates/';
  const silverUrl = useCity ? `https://www.goodreturns.in/silver-rates/${slug}.html` : 'https://www.goodreturns.in/silver-rates/';

  const [goldHtml, silverHtml] = await Promise.all([fetchHtml(goldUrl), fetchHtml(silverUrl)]);

  const rate_24k = extractPrice(goldHtml, PRICE_IDS.rate_24k);
  const rate_22k = extractPrice(goldHtml, PRICE_IDS.rate_22k);
  const rate_18k = extractPrice(goldHtml, PRICE_IDS.rate_18k);
  const rate_silver = extractPrice(silverHtml, PRICE_IDS.rate_silver);

  if (!rate_22k || !rate_silver) {
    throw new Error('GoodReturns page layout did not match the expected format — could not read a rate.');
  }

  const data = {
    rate_24k, rate_22k, rate_18k, rate_silver,
    city_used: useCity ? city : null,
    is_national_fallback: !useCity,
    source_date: extractDate(goldHtml),
    fetched_at: new Date().toISOString(),
  };
  cache.set(cacheKey, { data, fetchedAt: Date.now() });
  return data;
}

module.exports = { fetchGoodReturnsRates, slugify, CITY_SLUGS };
