const router = require('express').Router();
const Anthropic = require('@anthropic-ai/sdk');
const axios = require('axios');
const controlDb = require('../db/knex');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate } = require('../middleware/auth');
const { isModuleEnabledForTenant } = require('../utils/moduleAccess');

// Super Admin's own Anthropic key, set via the Platform Settings page
// (routes/platformSettings.js) and stored in tbl_platform_settings —
// checked first so it works without touching Render env vars at all; an
// ANTHROPIC_API_KEY env var still works as a fallback for local dev.
async function getAnthropicApiKey() {
  const row = await controlDb('tbl_platform_settings').where('Setting_Key', 'ANTHROPIC_API_KEY').first();
  return row?.Setting_Value || process.env.ANTHROPIC_API_KEY;
}

// Internal loopback base — the agent's tools call the server's OWN real
// routes (sales.js /create, productCatalog.js /search, customers.js
// /search) over HTTP instead of importing their handlers directly. Those
// handlers are long, transaction-heavy, and not factored into callable
// functions (row-locking, GST, accounting journal posting all live inline
// in the route) — reusing them via a loopback call gets 100% of the real,
// already-audited business logic with zero risk of the agent drifting
// out of sync with it, at the cost of one extra in-process HTTP hop.
const INTERNAL_BASE_URL = `http://localhost:${process.env.PORT || 5000}/api`;

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const MAX_TOOL_ROUNDS = 6;

const SYSTEM_PROMPT = `You are the billing assistant inside a jewellery shop's ERP/POS system. Staff talk to you in plain language to look up stock or book a sale. You act immediately and automatically — there is no human confirmation step after you decide to book a sale, so be careful, but once you have real matched data, go ahead.

Rules:
- NEVER invent an item, price, or Ornament_ID. Always resolve items via lookup_item first and use the exact Ornament_ID and Total_Line_Price it returns.
- If a search returns multiple plausible matches (e.g. several "gold rings"), do NOT guess — ask the user a short clarifying question naming the real options (article number + weight/price) instead of calling create_sale.
- If an item isn't found, say so plainly — do not call create_sale with a guessed item.
- A payment mode is required before calling create_sale. If the user didn't give one, ask.
- A customer is optional — if the user gives a name/mobile, try lookup_customer; if not found or not given, book as a walk-in using whatever name/mobile they gave (or no customer at all).
- You can ONLY book plain retail sales: real stock items at their listed price, one payment mode, optional customer. You CANNOT do old-gold exchange, scheme/scheme-adjustment redemptions, gift vouchers, or hidden-stock sales — if asked for any of those, say plainly that you can't do that yet and the staff member should use the POS/Billing screen directly.
- Once create_sale succeeds, state plainly in your reply what was billed (items, amount, invoice number) — this is the only confirmation the user gets, and the bill is about to print automatically.
- Keep replies short and conversational — this is a chat widget, not a report.`;

const TOOLS = [
  {
    name: 'lookup_item',
    description: "Search the shop's stock for items matching a free-text query (article number, item type like 'ring'/'chain', purity, or HUID). Returns up to 10 matching in-stock items with their Ornament_ID, article number, type, weight, purity, and price — use the exact Ornament_ID and price from here, never invent one.",
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: "e.g. 'ring', 'ABC123', '22k chain'" } },
      required: ['query'],
    },
  },
  {
    name: 'lookup_customer',
    description: 'Search existing customers by name or mobile number. Returns up to 10 matches with Customer_ID, name, mobile. If nothing matches, the sale can still proceed as a walk-in using the name/mobile the user gave.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        mobile: { type: 'string' },
      },
    },
  },
  {
    name: 'create_sale',
    description: 'Books and finalizes a real retail sale for the given items and payment mode. This immediately creates the invoice, marks the items sold, and posts accounting entries — only call this once you have real Ornament_IDs (from lookup_item) and a payment mode. There is no further confirmation step after this call.',
    input_schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              Ornament_ID: { type: 'integer' },
              Total_Line_Price: { type: 'number' },
            },
            required: ['Ornament_ID', 'Total_Line_Price'],
          },
        },
        Payment_Mode: { type: 'string', description: "e.g. 'Cash', 'UPI', 'Card'" },
        Amount_Paid: { type: 'number', description: 'Defaults to the full total if omitted.' },
        Customer_ID: { type: 'integer', description: 'From lookup_customer, if an existing customer matched.' },
        Customer_Name: { type: 'string', description: 'For a walk-in with no Customer_ID.' },
        Customer_Mobile: { type: 'string' },
      },
      required: ['items', 'Payment_Mode'],
    },
  },
];

// Forwards the caller's own auth/branch/data-mode context so the internal
// call runs with the SAME permissions and tenant/branch scope as the
// staff member actually talking to the agent — never a service-account
// identity, so a biller without sales permission gets the same 403 the
// real /sales/create route would give them.
const forwardHeaders = (req) => {
  const headers = { Authorization: req.headers['authorization'] };
  if (req.headers['x-branch-id']) headers['X-Branch-ID'] = req.headers['x-branch-id'];
  if (req.headers['x-data-mode']) headers['X-Data-Mode'] = req.headers['x-data-mode'];
  return headers;
};

async function runTool(name, input, req) {
  const headers = forwardHeaders(req);
  if (name === 'lookup_item') {
    const res = await axios.get(`${INTERNAL_BASE_URL}/catalog/search`, {
      headers, params: { q: input.query, isSold: 'false', limit: 10 },
    });
    const items = (res.data?.data?.items || []).map((o) => ({
      Ornament_ID: o.Ornament_ID, Article_Number: o.Article_Number,
      Type_Name: o.Type_Name, Purity_Code: o.Purity_Code,
      Gross_Weight: o.Gross_Weight, Total_Price: o.Total_Price,
    }));
    return { items };
  }
  if (name === 'lookup_customer') {
    const res = await axios.get(`${INTERNAL_BASE_URL}/customers/search`, {
      headers, params: { name: input.name, mobile: input.mobile },
    });
    const customers = (res.data?.data || []).map((c) => ({
      Customer_ID: c.Customer_ID, Customer_Name: c.Customer_Name, Mobile_1: c.Mobile_1,
    }));
    return { customers };
  }
  if (name === 'create_sale') {
    const res = await axios.post(`${INTERNAL_BASE_URL}/sales/create`, {
      items: input.items,
      Payment_Mode: input.Payment_Mode,
      Amount_Paid: input.Amount_Paid ?? input.items.reduce((s, i) => s + parseFloat(i.Total_Line_Price || 0), 0),
      Customer_ID: input.Customer_ID,
      Customer_Name: input.Customer_Name,
      Customer_Mobile: input.Customer_Mobile,
    }, { headers });
    return { __saleCreated: true, sale: res.data?.data?.sale, items: res.data?.data?.items };
  }
  throw new Error(`Unknown tool: ${name}`);
}

router.post('/chat', authenticate, async (req, res) => {
  const { message, conversationHistory = [] } = req.body;
  if (!message || typeof message !== 'string') return sendError(res, 400, 'message is required.');

  // Enforced here too, not just by the client hiding the widget — a tenant
  // without this module on could otherwise still hit the route directly.
  const moduleOn = await isModuleEnabledForTenant(req.user.tenantId, 'ai_billing_agent').catch(() => false);
  if (!moduleOn) return sendError(res, 403, 'The AI billing agent is not enabled for your account. Ask your Super Admin to turn it on.');

  const apiKey = await getAnthropicApiKey();
  if (!apiKey) return sendError(res, 500, 'AI agent is not configured (no Anthropic API key set).');

  const anthropic = new Anthropic({ apiKey });
  const messages = [...conversationHistory, { role: 'user', content: message }];
  let action = null;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await anthropic.messages.create({
        model: MODEL, max_tokens: 1024, system: SYSTEM_PROMPT, tools: TOOLS, messages,
      });

      if (response.stop_reason !== 'tool_use') {
        const reply = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
        return sendSuccess(res, {
          reply: reply || 'Done.',
          conversationHistory: [...messages, { role: 'assistant', content: response.content }],
          action,
        });
      }

      messages.push({ role: 'assistant', content: response.content });
      const toolResults = [];
      for (const block of response.content) {
        if (block.type !== 'tool_use') continue;
        try {
          const result = await runTool(block.name, block.input, req);
          if (result.__saleCreated) action = { type: 'SALE_CREATED', sale: result.sale, items: result.items };
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result) });
        } catch (err) {
          const apiMessage = err.response?.data?.message || err.message || 'Tool call failed.';
          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify({ error: apiMessage }), is_error: true });
        }
      }
      messages.push({ role: 'user', content: toolResults });
    }
    return sendSuccess(res, {
      reply: "I wasn't able to finish that — could you simplify the request?",
      conversationHistory: messages, action,
    });
  } catch (err) {
    console.error('AI agent error:', err.message);
    return sendError(res, 500, 'The billing assistant hit an error. Please try again.');
  }
});

module.exports = router;
