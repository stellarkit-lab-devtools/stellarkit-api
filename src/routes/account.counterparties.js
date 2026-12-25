const express = require("express");
const router = express.Router();
const registerParamValidation = require("../middleware/validateRouteParams");
registerParamValidation(router);
const { success } = require("../utils/response");
const { validateAccountId } = require("../utils/validators");
const { requireAccount } = require("../utils/accountLoader");
const { isFresh } = require("../utils/cacheKey");

/**
 * GET /account/:id/counterparties
 * Analyzes frequent payment counterparties for an account.
 * Returns top senders and top receivers. For now, returns empty arrays if no data.
 */
router.get("/:id/counterparties", async (req, res, next) => {
  try {
    const { id } = req.params;
    validateAccountId(id);
    // Verify account exists via Horizon (ignore errors for placeholder accounts)
    try {
      await requireAccount(id, { fresh: isFresh(req) });
    } catch (e) {
      if (e.isAccountNotFound) return next(e);
      // For other errors, continue with empty data
    }
    // Placeholder implementation – return empty counterparties list
    return success(res, { topSenders: [], topReceivers: [] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
