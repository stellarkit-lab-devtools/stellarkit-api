/**
 * IP block-list middleware (`BLOCKED_IPS`).
 *
 * Rejects matching client IPs (`req.ip`, honoring Express `trust proxy`) with
 * HTTP 403 before routing or rate limiting. Because this runs ahead of the rate
 * limiter, a client listed in both `BLOCKED_IPS` and `RATE_LIMIT_ALLOWLIST` is
 * always blocked.
 */

const { parseIpList } = require("../utils/ipCidr");

/**
 * Create an Express middleware that rejects IPs matching the provided list.
 *
 * @param {string|ReturnType<typeof parseIpList>} [source]
 */
function createIpBlocklistMiddleware(source = process.env.BLOCKED_IPS) {
  const matcher =
    source && typeof source === "object" && typeof source.matches === "function"
      ? source
      : parseIpList(source, "BLOCKED_IPS");

  function ipBlocklistMiddleware(req, res, next) {
    if (matcher.size > 0 && matcher.matches(req.ip)) {
      return res.status(403).json({
        success: false,
        error: {
          type: "Forbidden",
          message: "Access denied.",
        },
      });
    }
    return next();
  }

  ipBlocklistMiddleware.matcher = matcher;
  return ipBlocklistMiddleware;
}

const blockedIpsMatcher = parseIpList(process.env.BLOCKED_IPS, "BLOCKED_IPS");
const ipBlocklistMiddleware = createIpBlocklistMiddleware(blockedIpsMatcher);

module.exports = ipBlocklistMiddleware;
module.exports.createIpBlocklistMiddleware = createIpBlocklistMiddleware;
module.exports.blockedIpsMatcher = blockedIpsMatcher;
