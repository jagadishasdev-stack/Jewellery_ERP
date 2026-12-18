/**
 * Platform Settings — control-plane key/value store (tbl_platform_settings)
 * for settings that belong to the platform operator (Super Admin), not any
 * one tenant. Super Admin only, on purpose: these are shared-cost
 * credentials (e.g. the Anthropic key the AI billing agent runs on) that
 * every tenant's usage draws against, not tenant-owned data.
 */
const router = require('express').Router();
const db = require('../db/knex');
const { sendSuccess, sendError } = require('../utils/response');
const { authenticate, requireSuperAdmin } = require('../middleware/auth');

const mask = (value) => (value ? `${'•'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}` : null);

// ─── GET /api/platform-settings/anthropic-key ──────────────────────────────────
// Never returns the real key — only whether one is set, and a masked tail
// so Super Admin can tell which key is active without it ever round-
// tripping back out of the server once saved.
router.get('/anthropic-key', authenticate, requireSuperAdmin, async (req, res) => {
  try {
    const row = await db('tbl_platform_settings').where('Setting_Key', 'ANTHROPIC_API_KEY').first();
    return sendSuccess(res, { configured: !!row?.Setting_Value, maskedKey: mask(row?.Setting_Value) });
  } catch (err) {
    return sendError(res, 500, 'Failed to load setting.');
  }
});

router.put('/anthropic-key', authenticate, requireSuperAdmin, async (req, res) => {
  const { apiKey } = req.body;
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.startsWith('sk-ant-')) {
    return sendError(res, 400, "That doesn't look like a real Anthropic API key (should start with 'sk-ant-').");
  }
  try {
    const existing = await db('tbl_platform_settings').where('Setting_Key', 'ANTHROPIC_API_KEY').first();
    if (existing) {
      await db('tbl_platform_settings').where('Setting_Key', 'ANTHROPIC_API_KEY')
        .update({ Setting_Value: apiKey, Updated_By: req.user.username, Updated_Date: db.fn.now() });
    } else {
      await db('tbl_platform_settings').insert({ Setting_Key: 'ANTHROPIC_API_KEY', Setting_Value: apiKey, Updated_By: req.user.username });
    }
    return sendSuccess(res, { configured: true, maskedKey: mask(apiKey) }, 'Anthropic API key saved.');
  } catch (err) {
    return sendError(res, 500, 'Failed to save setting.');
  }
});

router.delete('/anthropic-key', authenticate, requireSuperAdmin, async (req, res) => {
  try {
    await db('tbl_platform_settings').where('Setting_Key', 'ANTHROPIC_API_KEY').del();
    return sendSuccess(res, { configured: false }, 'Anthropic API key removed.');
  } catch (err) {
    return sendError(res, 500, 'Failed to remove setting.');
  }
});

module.exports = router;
