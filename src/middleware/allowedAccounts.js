const { StrKey } = require("@stellar/stellar-sdk");
const StellarKitError = require("../utils/StellarKitError");

/**
 * Restricts /account/:id/* to an allowlist. Mount it at "/account/:id", before
 * the account routers, so a blocked request never reaches Horizon.
 *
 * Malformed addresses are passed on: the routes reject them with their usual
 * 400 before making any upstream call.
 *
 * @param {Set<string>|null} allowed - Allowed addresses, or null for no restriction.
 * @returns {import('express').RequestHandler}
 */
function buildAllowedAccountsMiddleware(allowed) {
  return function allowedAccounts(req, res, next) {
    const { id } = req.params;
    if (!allowed || !StrKey.isValidEd25519PublicKey(id) || allowed.has(id)) {
      return next();
    }
    return next(
      new StellarKitError(
        "This account is not served by this API instance.",
        403,
        "AccountNotAllowed",
        undefined,
        "Ask the operator of this instance to add the account to its allowlist.",
      ),
    );
  };
}

module.exports = { buildAllowedAccountsMiddleware };
