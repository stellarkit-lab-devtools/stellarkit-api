const express = require("express");
const router = express.Router();
const registerParamValidation = require("../middleware/validateRouteParams");
registerParamValidation(router);
const { Asset } = require("@stellar/stellar-sdk");
const { server } = require("../config/stellar");
const { success } = require("../utils/response");
const { validateAssetCode, validateAccountId, validateAsset, validateLimit } = require("../utils/validators");
const { parseStellarAsset, normalizeAsset } = require("../utils/asset");
const { isNativeAsset } = require("../utils/assetHelpers");
const { formatAmount } = require("../utils/formatAmount");
const cacheService = require("../services/cache");
const cacheTTL = require("../config/cacheConfig");
const { makeOrderBookEmptyError } = require("../utils/errors");
const StellarKitError = require("../utils/StellarKitError");
const { offerDetail } = require("../utils/offerDetail");
const { mapLimit, UPSTREAM_CONCURRENCY } = require("../utils/mapLimit");

router.get("/offers/:offerId", async (req, res, next) => {
  try {
    const { offerId } = req.params;
    if (!/^[0-9]+$/.test(offerId) || BigInt(offerId) <= 0n || BigInt(offerId) > 9223372036854775807n) {
      throw new StellarKitError("offerId must be a positive int64 integer.", 400, "ValidationError");
    }
    const rawLimit = req.query.fillLimit === undefined ? "20" : String(req.query.fillLimit);
    if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100) {
      throw new StellarKitError("fillLimit must be an integer between 1 and 100.", 400, "ValidationError");
    }
    const id = BigInt(offerId).toString();
    const offer = await server.offers().offer(id).call().catch((err) => {
      if (err.response?.status === 404 || err.status === 404) return null;
      throw err;
    });
    const history = await server.trades().forOffer(id).order("desc").limit(Number(rawLimit)).call();
    const trades = history.records || [];
    if (!offer && !trades.length) {
      throw new StellarKitError(`Offer ${id} was not found.`, 404, "OfferNotFound");
    }
    return success(res, offerDetail(id, offer, trades));
  } catch (err) {
    next(err);
  }
});

/**
 * GET /dex/arbitrage/triangular?base=XLM&assets=12&minProfit=0.5
 *
 * Informational scan for three-leg arbitrage cycles: base → A → B → base.
 * Candidate assets are taken from the most active pairs by volume in recent
 * trade history. Order books are fetched with bounded concurrency and cached
 * for 5 seconds. Does NOT model trading fees, latency, or competing bots.
 */
router.get("/arbitrage/triangular", async (req, res, next) => {
  try {
    const rawBase = req.query.base === undefined ? "XLM" : String(req.query.base);
    let base;
    try {
      base = parseTriangularBase(rawBase);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    const rawAssets = req.query.assets === undefined ? "12" : String(req.query.assets);
    const assetsCount = Number(rawAssets);
    if (!Number.isInteger(assetsCount) || assetsCount < 1 || assetsCount > 20) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: "Query param 'assets' must be an integer between 1 and 20.",
        },
      });
    }

    const rawMinProfit = req.query.minProfit === undefined ? "0.5" : String(req.query.minProfit);
    const minProfit = Number(rawMinProfit);
    if (!Number.isFinite(minProfit) || minProfit < 0 || minProfit > 100) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: "Query param 'minProfit' must be a number between 0 and 100.",
        },
      });
    }

    const fresh = req.query.fresh === true || req.query.fresh === "true";
    const baseLabel = triangularAssetLabel(base);
    const candidates = await fetchTriangularCandidates(base, assetsCount, fresh);

    let cycles = [];
    if (candidates.length >= 2) {
      const bookKeys = new Set();
      for (const a of candidates) {
        bookKeys.add(`${baseLabel}>${triangularAssetLabel(a)}`);
        bookKeys.add(`${triangularAssetLabel(a)}>${baseLabel}`);
        for (const b of candidates) {
          if (a === b) continue;
          bookKeys.add(`${triangularAssetLabel(a)}>${triangularAssetLabel(b)}`);
        }
      }

      const settled = await mapLimit(
        Array.from(bookKeys),
        UPSTREAM_CONCURRENCY,
        async (key) => {
          const [sellLabel, buyLabel] = key.split(">");
          const topAsk = await fetchTriangularTopAsk(
            parseStellarAsset(sellLabel),
            parseStellarAsset(buyLabel),
            fresh,
          );
          return [key, topAsk];
        },
        { settle: true },
      );

      const books = new Map();
      for (const result of settled) {
        if (result.status === "fulfilled") books.set(result.value[0], result.value[1]);
      }

      for (const a of candidates) {
        const labelA = triangularAssetLabel(a);
        const leg1 = books.get(`${baseLabel}>${labelA}`);
        if (!leg1) continue;
        for (const b of candidates) {
          if (a === b) continue;
          const labelB = triangularAssetLabel(b);
          const leg2 = books.get(`${labelA}>${labelB}`);
          const leg3 = books.get(`${labelB}>${baseLabel}`);
          if (!leg2 || !leg3) continue;

          const multiplier = leg1.price * leg2.price * leg3.price;
          const profit = (multiplier - 1) * 100;
          if (profit < minProfit) continue;

          const maxSize = Math.min(
            leg1.amount,
            leg2.amount / leg1.price,
            leg3.amount / (leg1.price * leg2.price),
          );
          if (!(maxSize > 0)) continue;

          // Thin top-of-book depth (< 100 base units) means a low-confidence estimate.
          const confidence = maxSize < 100 ? "low" : (maxSize >= 1000 ? "high" : "medium");
          cycles.push({
            legs: [
              { sell: baseLabel, buy: labelA, price: leg1.price.toFixed(7) },
              { sell: labelA, buy: labelB, price: leg2.price.toFixed(7) },
              { sell: labelB, buy: baseLabel, price: leg3.price.toFixed(7) },
            ],
            profitPercent: profit.toFixed(7),
            maxSize: maxSize.toFixed(7),
            confidence,
          });
        }
      }

      cycles.sort((x, y) => Number(y.profitPercent) - Number(x.profitPercent));
      cycles = cycles.slice(0, 25);
    }

    return success(res, {
      base: baseLabel,
      cycles,
      total: cycles.length,
      informational: true,
      note: "Informational estimate only: does not model trading fees, latency, or competition.",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

function triangularAssetLabel(asset) {
  return asset.isNative() ? "XLM:native" : `${asset.getCode()}:${asset.getIssuer()}`;
}

function parseTriangularBase(raw) {
  const value = String(raw || "").trim();
  if (!value) throw new Error("Query param 'base' is required.");
  if (value.toUpperCase() === "XLM") return Asset.native();
  return parseStellarAsset(value);
}

function matchesTriangularAsset(trade, side, asset) {
  if (asset.isNative()) return trade[`${side}_asset_type`] === "native";
  return String(trade[`${side}_asset_code`] || "").toUpperCase() === asset.getCode().toUpperCase()
    && String(trade[`${side}_asset_issuer`] || "").toUpperCase() === asset.getIssuer().toUpperCase();
}

async function fetchTriangularCandidates(base, count, fresh) {
  const cacheKey = `dex:triangular-candidates:${triangularAssetLabel(base)}:${count}`;
  if (!fresh) {
    const cached = cacheService.get(cacheKey);
    if (Array.isArray(cached)) return cached.map(parseStellarAsset);
  }

  const tradesResponse = await server.trades().order("desc").limit(200).call();
  const volumes = new Map();

  for (const trade of tradesResponse.records || []) {
    const baseIsTradeBase = matchesTriangularAsset(trade, "base", base);
    const baseIsTradeCounter = matchesTriangularAsset(trade, "counter", base);
    if (baseIsTradeBase === baseIsTradeCounter) continue;

    const otherPrefix = baseIsTradeBase ? "counter" : "base";
    const otherType = trade[`${otherPrefix}_asset_type`];
    const otherCode = trade[`${otherPrefix}_asset_code`];
    const otherIssuer = trade[`${otherPrefix}_asset_issuer`];
    const label = otherType === "native"
      ? "XLM:native"
      : (otherCode && otherIssuer ? `${otherCode}:${otherIssuer}` : null);
    if (!label || label === triangularAssetLabel(base)) continue;

    const volume = parseFloat(baseIsTradeBase ? trade.base_amount : trade.counter_amount) || 0;
    const entry = volumes.get(label) || { volume: 0, label };
    entry.volume += volume;
    volumes.set(label, entry);
  }

  const ranked = Array.from(volumes.values())
    .filter((entry) => entry.volume > 0)
    .sort((a, b) => b.volume - a.volume)
    .slice(0, count)
    .map((entry) => entry.label);

  cacheService.set(cacheKey, ranked, cacheTTL.arbitrage);
  return ranked.map(parseStellarAsset);
}

async function fetchTriangularTopAsk(selling, buying, fresh) {
  const cacheKey = `dex:triangular-book:${triangularAssetLabel(selling)}:${triangularAssetLabel(buying)}`;
  if (!fresh) {
    const cached = cacheService.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  const orderBook = await server.orderbook(selling, buying).limit(1).call();
  const ask = (orderBook.asks || [])[0];
  const price = ask ? Number(ask.price) : NaN;
  const amount = ask ? Number(ask.amount) : NaN;
  const topAsk = Number.isFinite(price) && price > 0 && Number.isFinite(amount) && amount > 0
    ? { price, amount }
    : null;

  cacheService.set(cacheKey, topAsk, cacheTTL.arbitrage);
  return topAsk;
}

/**
 * @route GET /dex/arbitrage/:assetCode/:assetIssuer
 * @desc Finds circular strict-receive paths that start and end in the same asset and flags potentially profitable loops.
 * @param {import("express").Request} req - Express request object.
 * @param {string} req.params.assetCode - Asset code to evaluate (for example `FUSD`, `XLM`).
 * @param {string} req.params.assetIssuer - Issuer public key for credit assets, or `native` when `assetCode` is `XLM`.
 * @param {import("express").Response} res - Express response object.
 * @param {import("express").NextFunction} next - Express next middleware function.
 * @returns {Promise<void>} JSON payload containing `pathsFound` and a normalized list of arbitrage path candidates.
 * @example
 * curl -s "http://localhost:3000/dex/arbitrage/FUSD/GBFUSDFICTIONALISSUERKEY000000000000000000000000000000" | jq
 * // {
 * //   "success": true,
 * //   "data": {
 * //     "pathsFound": true,
 * //     "paths": [
 * //       {
 * //         "sourceAmount": "9.9200000",
 * //         "destinationAmount": "10.0000000",
 * //         "path": [
 * //           { "assetCode": "NOVA", "assetIssuer": "GBNOVAISSUERFICTIONALKEY0000000000000000000000000000", "assetType": "credit_alphanum4" },
 * //           { "assetCode": "XLM", "assetIssuer": "native", "assetType": "native" }
 * //         ],
 * //         "isProfitable": true
 * //       }
 * //     ]
 * //   }
 * // }
 */
router.get("/arbitrage/:assetCode/:assetIssuer", async (req, res, next) => {
  try {
    const { assetCode, assetIssuer } = req.params;

    // Validate asset code and issuer (if not native)
    if (assetCode.toUpperCase() !== "XLM" || assetIssuer.toLowerCase() !== "native") {
      // Validate inputs using shared validators
      validateAsset(assetCode, assetIssuer);
    }

    // Cache: arbitrage data changes rapidly with market conditions.
    // A fixed key covers all pairs per asset; TTL defaults to 5 s and is
    // configurable via CACHE_TTL_ARBITRAGE_MS.
    const ARBITRAGE_CACHE_KEY = `dex:arbitrage:${assetCode.toUpperCase()}:${assetIssuer}`;
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    if (!fresh) {
      const cached = cacheService.get(ARBITRAGE_CACHE_KEY);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const assetIdentifier = { code: assetCode.toUpperCase(), issuer: assetIssuer.toLowerCase() };
    const asset = (isNativeAsset(assetIdentifier) || (assetCode.toUpperCase() === "XLM" && assetIssuer.toLowerCase() === "native"))
      ? Asset.native()
      : new Asset(assetCode.toUpperCase(), assetIssuer);

    const destinationAmount = "10.0000000";

    const pathsResponse = await server
      .strictReceivePaths([asset], asset, destinationAmount)
      .call();

    const paths = (pathsResponse.records || [])
      .map((path) => ({
        sourceAmount: path.source_amount,
        destinationAmount: path.destination_amount,
        path: path.path.map((hop) =>
          normalizeAsset(hop.asset_code, hop.asset_issuer, hop.asset_type),
        ),
        isProfitable: parseFloat(path.source_amount) < parseFloat(path.destination_amount),
      }))
      .filter((p) => p.path.length > 0);

    const data = {
      pathsFound: paths.length > 0,
      paths: paths,
    };

    cacheService.set(ARBITRAGE_CACHE_KEY, data, cacheTTL.arbitrage);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * @route GET /dex/spread/:sellAsset/:buyAsset
 * @desc Computes best bid/ask, spread metrics, liquidity band, and depth totals for a Stellar DEX trading pair.
 * @param {import("express").Request} req - Express request object.
 * @param {string} req.params.sellAsset - Asset being sold in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} req.params.buyAsset - Asset being bought in `CODE:ISSUER` format or `XLM:native`.
 * @param {import("express").Response} res - Express response object.
 * @param {import("express").NextFunction} next - Express next middleware function.
 * @returns {Promise<void>} JSON payload with `bestBid`, `bestAsk`, `spreadAbsolute`, `spreadPercent`, `midPrice`, and `orderBookDepth`.
 * @example
 * curl -s "http://localhost:3000/dex/spread/XLM:native/NOVA:GBNOVAISSUERFICTIONALKEY0000000000000000000000000000" | jq
 * // {
 * //   "success": true,
 * //   "data": {
 * //     "bestBid": { "price": "0.1284000", "amount": "4200.0000000" },
 * //     "bestAsk": { "price": "0.1291000", "amount": "3800.0000000" },
 * //     "spreadAbsolute": "0.0007000",
 * //     "spreadPercent": "0.5438",
 * //     "midPrice": "0.1287500",
 * //     "liquidity": "medium",
 * //     "orderBookDepth": { "bids": 37, "asks": 41, "totalVolume": "12540.0000000" }
 * //   }
 * // }
 */
router.get("/spread/:sellAsset/:buyAsset", async (req, res, next) => {
  try {
    const { sellAsset, buyAsset } = req.params;

    let selling, buying;
    try {
      selling = parseStellarAsset(sellAsset);
      buying = parseStellarAsset(buyAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: err.message,
        },
      });
    }

    const orderBookResponse = await server
      .orderbook(selling, buying)
      .limit(200)
      .call();

    const bids = orderBookResponse.bids || [];
    const asks = orderBookResponse.asks || [];

    if (bids.length === 0 && asks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(selling.getCode(), buying.getCode()),
      });
    }

    const bestBid = bids.length > 0 ? {
      price: parseFloat(bids[0].price),
      amount: parseFloat(bids[0].amount),
    } : null;

    const bestAsk = asks.length > 0 ? {
      price: parseFloat(asks[0].price),
      amount: parseFloat(asks[0].amount),
    } : null;

    let spreadAbsolute = null;
    let spreadPercent = null;
    let midPrice = null;

    if (bestBid && bestAsk) {
      spreadAbsolute = bestAsk.price - bestBid.price;
      midPrice = (bestBid.price + bestAsk.price) / 2;
      spreadPercent = (spreadAbsolute / midPrice) * 100;
    } else if (bestBid) {
      midPrice = bestBid.price;
    } else if (bestAsk) {
      midPrice = bestAsk.price;
    }

    const totalBidVolume = bids.reduce((sum, bid) => sum + parseFloat(bid.amount), 0);
    const totalAskVolume = asks.reduce((sum, ask) => sum + parseFloat(ask.amount), 0);
    const totalVolume = totalBidVolume + totalAskVolume;

    let liquidity;
    if (totalVolume >= 10000) {
      liquidity = "high";
    } else if (totalVolume >= 1000) {
      liquidity = "medium";
    } else {
      liquidity = "low";
    }

    return success(res, {
      bestBid: bestBid ? {
        price: bestBid.price.toFixed(7),
        amount: bestBid.amount.toFixed(7),
      } : null,
      bestAsk: bestAsk ? {
        price: bestAsk.price.toFixed(7),
        amount: bestAsk.amount.toFixed(7),
      } : null,
      spreadAbsolute: spreadAbsolute !== null ? spreadAbsolute.toFixed(7) : null,
      spreadPercent: spreadPercent !== null ? spreadPercent.toFixed(4) : null,
      midPrice: midPrice !== null ? midPrice.toFixed(7) : null,
      liquidity,
      orderBookDepth: {
        bids: bids.length,
        asks: asks.length,
        totalBidVolume: totalBidVolume.toFixed(7),
        totalAskVolume: totalAskVolume.toFixed(7),
        totalVolume: totalVolume.toFixed(7),
      },
    });
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(req.params.sellAsset, req.params.buyAsset),
      });
    }
    next(err);
  }
});

/**
 * @route GET /dex/imbalance/:sellAsset/:buyAsset
 * @desc Measures buy-vs-sell pressure by comparing aggregate bid and ask volume for a market pair.
 * @param {import("express").Request} req - Express request object.
 * @param {string} req.params.sellAsset - Base/sell asset in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} req.params.buyAsset - Quote/buy asset in `CODE:ISSUER` format or `XLM:native`.
 * @param {import("express").Response} res - Express response object.
 * @param {import("express").NextFunction} next - Express next middleware function.
 * @returns {Promise<void>} JSON payload with `bidVolume`, `askVolume`, `imbalanceRatio`, `pressure`, and a human-readable `signal`.
 * @example
 * curl -s "http://localhost:3000/dex/imbalance/FUSD:GBFUSDFICTIONALISSUERKEY000000000000000000000000000000/XLM:native" | jq
 * // {
 * //   "success": true,
 * //   "data": {
 * //     "bidVolume": "18500.0000000",
 * //     "askVolume": "11980.5000000",
 * //     "imbalanceRatio": "1.5442",
 * //     "pressure": "buy",
 * //     "signal": "Strong buy pressure detected. Demand significantly outweighs supply."
 * //   }
 * // }
 */
router.get("/imbalance/:sellAsset/:buyAsset", async (req, res, next) => {
  try {
    const { sellAsset, buyAsset } = req.params;

    let selling, buying;
    try {
      selling = parseStellarAsset(sellAsset);
      buying = parseStellarAsset(buyAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: err.message,
        },
      });
    }

    const orderBook = await server.orderbook(selling, buying).limit(200).call();

    const amountScale = 10_000_000n;
    const sumVolume = (levels) =>
      (levels || []).reduce((total, level) => {
        const [whole, fraction] = formatAmount(level.amount).split(".");
        return total + BigInt(whole) * amountScale + BigInt(fraction);
      }, 0n);
    const bidVolume = sumVolume(orderBook.bids);
    const askVolume = sumVolume(orderBook.asks);

    if (bidVolume === 0n && askVolume === 0n) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(selling.getCode(), buying.getCode()),
      });
    }

    const imbalanceRatio = askVolume > 0n
      ? Number(bidVolume) / Number(askVolume)
      : (bidVolume > 0n ? 100 : 1);
    const formatVolume = (volume) =>
      `${volume / amountScale}.${(volume % amountScale).toString().padStart(7, "0")}`;

    let pressure = "neutral";
    let signal = "The market is currently balanced between buyers and sellers.";

    if (imbalanceRatio > 1.25) {
      pressure = "buy";
      signal = "Strong buy pressure detected. Demand significantly outweighs supply.";
    } else if (imbalanceRatio < 0.75) {
      pressure = "sell";
      signal = "Strong sell pressure detected. Supply significantly outweighs demand.";
    }

    return success(res, {
      bidVolume: formatVolume(bidVolume),
      askVolume: formatVolume(askVolume),
      imbalanceRatio: imbalanceRatio.toFixed(4),
      pressure,
      signal,
    });
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(req.params.sellAsset, req.params.buyAsset),
      });
    }
    next(err);
  }
});

/**
 * @route GET /dex/order-book-depth/:sellAsset/:buyAsset
 * @desc Returns order book levels with cumulative volumes and the best-price spread.
 * @param {string} req.params.sellAsset - Asset to sell in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} req.params.buyAsset - Asset to buy in `CODE:ISSUER` format or `XLM:native`.
 * @param {number} [req.query.depth=20] - Number of bid and ask levels to return (max 200).
 */
router.get("/order-book-depth/:sellAsset/:buyAsset", async (req, res, next) => {
  const { sellAsset, buyAsset } = req.params;
  let selling;
  let buying;

  try {
    selling = parseStellarAsset(sellAsset);
    buying = parseStellarAsset(buyAsset);
  } catch (err) {
    return res.status(400).json({
      success: false,
      error: {
        type: "ValidationError",
        message: err.message,
      },
    });
  }

  let depth;
  try {
    depth =
      req.query.depth === undefined ? 20 : validateLimit(req.query.depth, 200);
  } catch (err) {
    return res.status(400).json({
      success: false,
      error: {
        type: "ValidationError",
        message: err.message,
      },
    });
  }

  try {
    const orderBook = await server.orderbook(selling, buying).limit(depth).call();
    const bids = orderBook.bids || [];
    const asks = orderBook.asks || [];

    if (bids.length === 0 && asks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(selling, buying),
      });
    }

    const withCumulativeVolume = (orders) => {
      let cumulativeVolume = 0;
      const volumes = new Array(orders.length);
      for (let index = orders.length - 1; index >= 0; index--) {
        cumulativeVolume += Number(orders[index].amount);
        volumes[index] = cumulativeVolume.toFixed(7);
      }
      return orders.map((order, index) => ({
        price: order.price,
        amount: order.amount,
        cumulativeVolume: volumes[index],
      }));
    };
    const bestBid = bids.length ? Number(bids[0].price) : null;
    const bestAsk = asks.length ? Number(asks[0].price) : null;

    return success(res, {
      bids: withCumulativeVolume(bids),
      asks: withCumulativeVolume(asks),
      bestBid: bestBid === null ? null : bestBid.toFixed(7),
      bestAsk: bestAsk === null ? null : bestAsk.toFixed(7),
      spread:
        bestBid === null || bestAsk === null
          ? null
          : (bestAsk - bestBid).toFixed(7),
    });
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(selling, buying),
      });
    }
    return next(err);
  }
});

/**
 * @route GET /dex/depth/:sellAsset/:buyAsset
 * @desc Summarizes order book depth with side counts, top 5 bid/ask levels, and a depth rating.
 */
router.get("/depth/:sellAsset/:buyAsset", async (req, res, next) => {
  try {
    const { sellAsset, buyAsset } = req.params;

    const parseStellarAsset = (assetString) => {
      const parts = assetString.split(":");
      if (parts.length !== 2) {
        throw new Error(`Invalid asset format: "${assetString}". Expected format: CODE:ISSUER`);
      }

      const [code, issuer] = parts;

      if (code.toUpperCase() === "XLM" && issuer.toLowerCase() === "native") {
        return Asset.native();
      }

      validateAssetCode(code);
      validateAccountId(issuer);

      return new Asset(code.toUpperCase(), issuer);
    };

    let selling, buying;
    try {
      selling = parseStellarAsset(sellAsset);
      buying = parseStellarAsset(buyAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: err.message,
        },
      });
    }

    const orderBookResponse = await server
      .orderbook(selling, buying)
      .limit(200)
      .call();

    const bids = orderBookResponse.bids || [];
    const asks = orderBookResponse.asks || [];

    if (bids.length === 0 && asks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(selling.getCode(), buying.getCode()),
      });
    }

    const totalBidVolume = bids.reduce((sum, bid) => sum + parseFloat(bid.amount), 0);
    const totalAskVolume = asks.reduce((sum, ask) => sum + parseFloat(ask.amount), 0);
    const totalVolume = totalBidVolume + totalAskVolume;

    let depthRating;
    if (totalVolume >= 50000) {
      depthRating = "deep";
    } else if (totalVolume >= 5000) {
      depthRating = "moderate";
    } else {
      depthRating = "shallow";
    }

    const formatOrder = (order) => ({
      price: order.price,
      amount: order.amount,
    });

    return success(res, {
      bidsCount: bids.length,
      asksCount: asks.length,
      totalBidVolume: totalBidVolume.toFixed(7),
      totalAskVolume: totalAskVolume.toFixed(7),
      top5Bids: bids.slice(0, 5).map(formatOrder),
      top5Asks: asks.slice(0, 5).map(formatOrder),
      depthRating,
    });
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(req.params.sellAsset, req.params.buyAsset),
      });
    }
    next(err);
  }
});

/**
 * @route GET /dex/price/:sellAsset/:buyAsset
 * @desc Estimates effective conversion rate using strict-send pathfinding for a given sell amount.
 * @param {import("express").Request} req - Express request object.
 * @param {string} req.params.sellAsset - Source asset in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} req.params.buyAsset - Destination asset in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} [req.query.amount=1] - Amount of `sellAsset` to convert.
 * @param {import("express").Response} res - Express response object.
 * @param {import("express").NextFunction} next - Express next middleware function.
 * @returns {Promise<void>} JSON payload with normalized sell/buy amounts, computed `effectiveRate`, and the best hop path.
 * @example
 * curl -s "http://localhost:3000/dex/price/XLM:native/FUSD:GBFUSDFICTIONALISSUERKEY000000000000000000000000000000?amount=250" | jq
 * // {
 * //   "success": true,
 * //   "data": {
 * //     "sellAsset": "XLM:native",
 * //     "buyAsset": "FUSD:GBFUSDFICTIONALISSUERKEY000000000000000000000000000000",
 * //     "sellAmount": "250.0000000",
 * //     "buyAmount": "31.8750000",
 * //     "effectiveRate": "0.1275000",
 * //     "bestPath": [{ "assetCode": "NOVA", "assetIssuer": "GBNOVAISSUERFICTIONALKEY0000000000000000000000000000" }]
 * //   }
 * // }
 */
router.get("/price/:sellAsset/:buyAsset", async (req, res, next) => {
  try {
    const { sellAsset, buyAsset } = req.params;
    const amount = req.query.amount || "1";

    const parseStellarAsset = (assetString) => {
      const parts = assetString.split(":");
      if (parts.length !== 2) {
        throw new Error(`Invalid asset format: "${assetString}". Expected format: CODE:ISSUER`);
      }
      const [code, issuer] = parts;
      if (code.toUpperCase() === "XLM" && issuer.toLowerCase() === "native") {
        return Asset.native();
      }
      validateAssetCode(code);
      validateAccountId(issuer);
      return new Asset(code.toUpperCase(), issuer);
    };

    // Validate amount
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: "amount must be a positive number." },
      });
    }

    let selling, buying;
    try {
      selling = parseStellarAsset(sellAsset);
      buying = parseStellarAsset(buyAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    // Use strictSendPaths: given a fixed source amount, find the best destination amount
    const formattedAmount = parsedAmount.toFixed(7);
    const pathsResponse = await server
      .strictSendPaths(selling, formattedAmount, [buying])
      .call();

    const records = pathsResponse.records || [];

    if (records.length === 0) {
      return res.status(404).json({
        success: false,
        error: { type: "NotFound", message: "No payment path exists between these two assets." },
      });
    }

    // Best path = highest destination amount
    const best = records.reduce((a, b) =>
      parseFloat(a.destination_amount) >= parseFloat(b.destination_amount) ? a : b
    );

    const sellAmount = parseFloat(best.source_amount);
    const buyAmount = parseFloat(best.destination_amount);
    const effectiveRate = buyAmount / sellAmount;

    const bestPath = best.path.map((hop) =>
      normalizeAsset(hop.asset_code, hop.asset_issuer, hop.asset_type),
    );

    return success(res, {
      sellAsset,
      buyAsset,
      sellAmount: sellAmount.toFixed(7),
      buyAmount: buyAmount.toFixed(7),
      effectiveRate: effectiveRate.toFixed(7),
      bestPath,
    });
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: { type: "NotFound", message: "No payment path exists between these two assets." },
      });
    }
    next(err);
  }
});

/**
 * Converts a Horizon asset record (from a trade) into the standard
 * { code, issuer, type } shape used across this API.
 *
 * @param {string} type   - asset_type field from Horizon (e.g. "native", "credit_alphanum4")
 * @param {string} code   - asset_code field (undefined for native XLM)
 * @param {string} issuer - asset_issuer field (undefined for native XLM)
 * @returns {{ code: string, issuer: string|null, type: string }}
 */
function formatAsset(type, code, issuer) {
  if (isNativeAsset({ type })) {
    return { code: "XLM", issuer: null, type: "native" };
  }
  return {
    code: code || "",
    issuer: issuer || null,
    type: type || "credit_alphanum4",
  };
}

/**
 * Builds a stable string key for a trading pair regardless of direction.
 * Alphabetical ordering ensures XLM/USDC and USDC/XLM map to the same key.
 */
function pairKey(baseType, baseCode, baseIssuer, counterType, counterCode, counterIssuer) {
  const a = isNativeAsset({ type: baseType }) ? "XLM:native" : `${baseCode}:${baseIssuer}`;
  const b = isNativeAsset({ type: counterType }) ? "XLM:native" : `${counterCode}:${counterIssuer}`;
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * GET /dex/top-markets?limit=10
 * Returns the top Stellar DEX trading pairs ranked by 24-hour base-asset volume.
 *
 * Query params:
 *   - limit  (number, 1–50, default: 10)
 *
 * Response shape:
 *   { success: true, data: { markets: [...], total } }
 *
 * Each market entry:
 *   {
 *     baseAsset:     { code, issuer, type },
 *     counterAsset:  { code, issuer, type },
 *     baseVolume:    "1234567.0000000",
 *     counterVolume: "1234567.0000000",
 *     tradeCount:    42,
 *     spread:        "0.0012345" | null   // null when no live order book
 *   }
 *
 * Strategy:
 *   Horizon has no single "top markets by volume" endpoint. We fetch the most
 *   recent 200 trades (the practical maximum for a single page), aggregate
 *   volume client-side per pair, rank by baseVolume descending, then enrich
 *   the top-N results with a live order book call to compute the bid-ask spread.
 *
 * @example
 * GET /dex/top-markets?limit=5
 */
router.get("/top-markets", async (req, res, next) => {
  try {
    // ── 1. Validate limit ────────────────────────────────────────────────────
    const MAX_LIMIT = 50;
    const DEFAULT_LIMIT = 10;
    const rawLimit = req.query.limit;

    let limit = DEFAULT_LIMIT;
    if (rawLimit !== undefined) {
      const parsed = parseInt(rawLimit, 10);
      if (isNaN(parsed) || parsed < 1) {
        return res.status(400).json({
          success: false,
          error: {
            type: "ValidationError",
            message: "limit must be a positive integer between 1 and 50.",
          },
        });
      }
      limit = Math.min(parsed, MAX_LIMIT);
    }

    // ── 2. Cache check ───────────────────────────────────────────────────────
    const cacheKey = `dex:top-markets:${limit}`;
    const cached = cacheService.get(cacheKey);
    if (cached) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }
    res.set("X-Cache", "MISS");

    // ── 3. Fetch recent trades from Horizon ──────────────────────────────────
    // Horizon's /trades endpoint returns the most recent trades across all
    // pairs. We request 200 records (the Horizon max per page) to give the
    // aggregation enough data to surface the busiest pairs.
    const tradesResponse = await server
      .trades()
      .order("desc")
      .limit(200)
      .call();

    const trades = tradesResponse.records || [];

    // ── 4. Aggregate volume per pair ─────────────────────────────────────────
    const pairMap = new Map();

    for (const trade of trades) {
      const key = pairKey(
        trade.base_asset_type,
        trade.base_asset_code,
        trade.base_asset_issuer,
        trade.counter_asset_type,
        trade.counter_asset_code,
        trade.counter_asset_issuer,
      );

      if (!pairMap.has(key)) {
        pairMap.set(key, {
          baseAsset: formatAsset(
            trade.base_asset_type,
            trade.base_asset_code,
            trade.base_asset_issuer,
          ),
          counterAsset: formatAsset(
            trade.counter_asset_type,
            trade.counter_asset_code,
            trade.counter_asset_issuer,
          ),
          baseVolume: 0,
          counterVolume: 0,
          tradeCount: 0,
        });
      }

      const entry = pairMap.get(key);
      entry.baseVolume += parseFloat(trade.base_amount || "0");
      entry.counterVolume += parseFloat(trade.counter_amount || "0");
      entry.tradeCount += 1;
    }

    // ── 5. Rank by baseVolume descending, take top `limit` ──────────────────
    const ranked = Array.from(pairMap.values())
      .sort((a, b) => b.baseVolume - a.baseVolume)
      .slice(0, limit);

    // ── 6. Enrich with live spread (parallel order book calls) ───────────────
    const withSpread = await Promise.all(
      ranked.map(async (market) => {
        let spread = null;
        try {
          const selling =
            isNativeAsset(market.baseAsset)
              ? Asset.native()
              : new Asset(market.baseAsset.code, market.baseAsset.issuer);

          const buying =
            isNativeAsset(market.counterAsset)
              ? Asset.native()
              : new Asset(market.counterAsset.code, market.counterAsset.issuer);

          const ob = await server.orderbook(selling, buying).limit(1).call();
          const bestBid = ob.bids && ob.bids.length > 0 ? parseFloat(ob.bids[0].price) : null;
          const bestAsk = ob.asks && ob.asks.length > 0 ? parseFloat(ob.asks[0].price) : null;

          if (bestBid !== null && bestAsk !== null) {
            spread = (bestAsk - bestBid).toFixed(7);
          }
        } catch (_) {
          // Order book unavailable for this pair — spread stays null
        }

        return {
          baseAsset: market.baseAsset,
          counterAsset: market.counterAsset,
          baseVolume: market.baseVolume.toFixed(7),
          counterVolume: market.counterVolume.toFixed(7),
          tradeCount: market.tradeCount,
          spread,
        };
      }),
    );

    // ── 7. Build response and cache ──────────────────────────────────────────
    const data = {
      markets: withSpread,
      total: withSpread.length,
    };

    cacheService.set(cacheKey, data, cacheTTL.topMarkets);

    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /dex/volume-leaders?limit=10
 * Returns the top non-native assets ranked by 24-hour DEX trading volume
 * against XLM.
 *
 * Query params:
 *   - limit  (number, 1–50, default: 10)
 *
 * Response shape:
 *   { success: true, data: { leaders: [...], updatedAt } }
 *
 * Each leader entry:
 *   {
 *     asset:              { code, issuer, type },
 *     volume24h:          "1234567.0000000",  // XLM volume, seven decimals
 *     tradeCount:         42,
 *     priceChangePercent: "1.2345678" | null, // null when only one trade
 *     uniqueTraders:      17
 *   }
 *
 * Strategy:
 *   Horizon has no "volume by asset" endpoint. We fetch the most recent 200
 *   trades, keep only XLM-paired trades from the last 24 hours, aggregate per
 *   asset client-side and rank by XLM volume descending. priceChangePercent is
 *   derived from the oldest and newest XLM price observed in the window.
 *
 * Caching: 5 minute TTL (configurable via CACHE_TTL_VOLUME_LEADERS_MS).
 *
 * @example
 * GET /dex/volume-leaders?limit=5
 */
router.get("/volume-leaders", async (req, res, next) => {
  try {
    const MAX_LIMIT = 50;
    const DEFAULT_LIMIT = 10;
    const rawLimit = req.query.limit;

    let limit = DEFAULT_LIMIT;
    if (rawLimit !== undefined) {
      const parsed = parseInt(rawLimit, 10);
      if (isNaN(parsed) || parsed < 1) {
        return res.status(400).json({
          success: false,
          error: {
            type: "ValidationError",
            message: "limit must be a positive integer between 1 and 50.",
          },
        });
      }
      limit = Math.min(parsed, MAX_LIMIT);
    }

    const cacheKey = `dex:volume-leaders:${limit}`;
    const cached = cacheService.get(cacheKey);
    if (cached) {
      res.set("X-Cache", "HIT");
      return success(res, cached);
    }
    res.set("X-Cache", "MISS");

    const tradesResponse = await server
      .trades()
      .order("desc")
      .limit(200)
      .call();

    const trades = tradesResponse.records || [];
    const windowStart = Date.now() - 24 * 60 * 60 * 1000;
    const assetMap = new Map();

    for (const trade of trades) {
      const closeTime = new Date(trade.ledger_close_time).getTime();
      if (Number.isFinite(closeTime) && closeTime < windowStart) continue;

      const baseNative = isNativeAsset({ type: trade.base_asset_type });
      const counterNative = isNativeAsset({ type: trade.counter_asset_type });
      // Only XLM-paired trades contribute to volume against XLM
      if (baseNative === counterNative) continue;

      const side = baseNative ? "counter" : "base";
      const assetType = trade[`${side}_asset_type`];
      const assetCode = trade[`${side}_asset_code`];
      const assetIssuer = trade[`${side}_asset_issuer`];
      const assetAmount = parseFloat(trade[`${side}_amount`] || "0");
      const xlmAmount = parseFloat(
        (baseNative ? trade.base_amount : trade.counter_amount) || "0",
      );
      const key = `${assetCode}:${assetIssuer}`;

      if (!assetMap.has(key)) {
        assetMap.set(key, {
          asset: formatAsset(assetType, assetCode, assetIssuer),
          volume: 0,
          tradeCount: 0,
          traders: new Set(),
          newestPrice: null,
          oldestPrice: null,
        });
      }

      const entry = assetMap.get(key);
      entry.volume += xlmAmount;
      entry.tradeCount += 1;
      if (trade.base_account) entry.traders.add(trade.base_account);
      if (trade.counter_account) entry.traders.add(trade.counter_account);

      // Price of the asset in XLM. Trades are ordered newest first.
      if (assetAmount > 0) {
        const price = xlmAmount / assetAmount;
        if (entry.newestPrice === null) entry.newestPrice = price;
        entry.oldestPrice = price;
      }
    }

    const leaders = Array.from(assetMap.values())
      .sort((a, b) => b.volume - a.volume)
      .slice(0, limit)
      .map((entry) => {
        let priceChangePercent = null;
        if (
          entry.tradeCount > 1 &&
          entry.oldestPrice !== null &&
          entry.oldestPrice > 0
        ) {
          priceChangePercent = (
            ((entry.newestPrice - entry.oldestPrice) / entry.oldestPrice) * 100
          ).toFixed(7);
        }

        return {
          asset: entry.asset,
          volume24h: entry.volume.toFixed(7),
          tradeCount: entry.tradeCount,
          priceChangePercent,
          uniqueTraders: entry.traders.size,
        };
      });

    const data = {
      leaders,
      updatedAt: new Date().toISOString(),
    };

    cacheService.set(cacheKey, data, cacheTTL.volumeLeaders);

    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /dex/arbitrage-opportunities
 *
 * Scans the live Stellar DEX order books for common XLM trading pairs and
 * returns pairs where the bid-ask spread implies a potentially profitable
 * round-trip trade.
 *
 * Strategy:
 *   For each candidate pair we fetch the top order-book level from Horizon.
 *   When both a best-bid and best-ask exist we compute:
 *     spread        = bestAsk − bestBid   (in the counter asset)
 *     profitPercent = spread / midPrice × 100
 *   A spread > 0 qualifies as an opportunity; the confidence label is derived
 *   from the magnitude of profitPercent.
 *
 * Confidence thresholds:
 *   profitPercent ≥ 2.0  → "high"
 *   profitPercent ≥ 0.5  → "medium"
 *   profitPercent > 0    → "low"
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       opportunities: [
 *         {
 *           buyAsset:      { code: "XLM", issuer: null, type: "native" },
 *           sellAsset:     { code: "USDC", issuer: "GA5Z...", type: "credit_alphanum4" },
 *           spread:        "0.0012340",
 *           profitPercent: "0.9800000",
 *           confidence:    "medium"
 *         },
 *         ...
 *       ],
 *       total:     2,
 *       timestamp: "2024-07-01T12:00:00.000Z"
 *     }
 *   }
 *
 * Caching: 5 s TTL (configurable via CACHE_TTL_ARBITRAGE_MS).
 *
 * @example
 * curl -s "http://localhost:3000/dex/arbitrage-opportunities" | jq
 */
router.get("/arbitrage-opportunities", async (req, res, next) => {
  try {
    const CACHE_KEY = "dex:arbitrage-opportunities";
    const fresh = req.query.fresh === true || req.query.fresh === "true";

    if (!fresh) {
      const cached = cacheService.get(CACHE_KEY);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // ── Candidate XLM trading pairs ─────────────────────────────────────────
    // Each entry is { buyAsset, sellAsset } expressed as SDK Asset objects plus
    // human-readable label strings for the response.
    const WELL_KNOWN_ISSUERS = {
      USDC: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      AQUA: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
      YXLM: "GARDNV3Q7YGT4AKSDF25LT32YSCCW4EV22Y2TV3I2PU2MMXJTEDL5T55",
      EURC: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
      BTC:  "GDXTJEK4JZNSTNQV4IUSX3AQ4EACSSAXGMZQFLKQ6BKLR57ELBQINPB",
    };

    const pairs = Object.entries(WELL_KNOWN_ISSUERS).map(([code, issuer]) => ({
      buyAsset: normalizeAsset("XLM", null, "native"),
      sellAsset: normalizeAsset(code, issuer),
      buying: Asset.native(),
      selling: new Asset(code, issuer),
    }));

    // ── Fetch order books in parallel ──────────────────────────────────────
    const results = await Promise.allSettled(
      pairs.map(async (pair) => {
        const ob = await server
          .orderbook(pair.selling, pair.buying)
          .limit(1)
          .call();

        const bids = ob.bids || [];
        const asks = ob.asks || [];

        if (bids.length === 0 || asks.length === 0) return null;

        const bestBid = parseFloat(bids[0].price);
        const bestAsk = parseFloat(asks[0].price);

        if (bestBid <= 0 || bestAsk <= 0 || bestAsk <= bestBid) return null;

        const spread       = bestAsk - bestBid;
        const midPrice     = (bestBid + bestAsk) / 2;
        const profitPct    = (spread / midPrice) * 100;

        let confidence;
        if (profitPct >= 2.0) {
          confidence = "high";
        } else if (profitPct >= 0.5) {
          confidence = "medium";
        } else {
          confidence = "low";
        }

        return {
          buyAsset: pair.buyAsset,
          sellAsset: pair.sellAsset,
          spread: spread.toFixed(7),
          profitPercent: profitPct.toFixed(7),
          confidence: confidence.toLowerCase(),
        };
      }),
    );

    // ── Filter to profitable opportunities only ──────────────────────────────
    const opportunities = results
      .filter((r) => r.status === "fulfilled" && r.value !== null)
      .map((r) => r.value);

    const data = {
      opportunities,
      total:     opportunities.length,
      timestamp: new Date().toISOString(),
    };

    cacheService.set(CACHE_KEY, data, cacheTTL.arbitrage);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

const PRICE_HISTORY_RESOLUTIONS = {
  "1h": { windowMs: 60 * 60 * 1000, bucketMs: 5 * 60 * 1000 },
  "24h": { windowMs: 24 * 60 * 60 * 1000, bucketMs: 60 * 60 * 1000 },
  "7d": { windowMs: 7 * 24 * 60 * 60 * 1000, bucketMs: 24 * 60 * 60 * 1000 },
};

function parseDexAssetParam(assetString) {
  const parts = assetString.split(":");
  if (parts.length !== 2) {
    throw new Error(`Invalid asset format: "${assetString}". Expected format: CODE:ISSUER`);
  }
  const [code, issuer] = parts;
  if (code.toUpperCase() === "XLM" && issuer.toLowerCase() === "native") {
    return Asset.native();
  }
  validateAssetCode(code);
  validateAccountId(issuer);
  return new Asset(code.toUpperCase(), issuer);
}

function tradePrice(trade) {
  const priceN = trade.price?.n;
  const priceD = trade.price?.d;
  if (priceN != null && priceD != null && Number(priceD) !== 0) {
    return Number(priceN) / Number(priceD);
  }
  const baseAmount = parseFloat(trade.base_amount || "0");
  const counterAmount = parseFloat(trade.counter_amount || "0");
  if (baseAmount > 0) {
    return counterAmount / baseAmount;
  }
  return 0;
}

function aggregateTradesIntoBuckets(trades, windowStartMs, bucketMs) {
  const buckets = new Map();

  for (const trade of trades) {
    const tradeTime = new Date(trade.ledger_close_time).getTime();
    if (tradeTime < windowStartMs) {
      continue;
    }

    const bucketStart = Math.floor(tradeTime / bucketMs) * bucketMs;
    if (!buckets.has(bucketStart)) {
      buckets.set(bucketStart, {
        timestamp: new Date(bucketStart).toISOString(),
        weightedPriceSum: 0,
        baseVolume: 0,
        counterVolume: 0,
      });
    }

    const bucket = buckets.get(bucketStart);
    const baseAmount = parseFloat(trade.base_amount || "0");
    const counterAmount = parseFloat(trade.counter_amount || "0");
    const price = tradePrice(trade);

    bucket.weightedPriceSum += price * baseAmount;
    bucket.baseVolume += baseAmount;
    bucket.counterVolume += counterAmount;
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .map((bucket) => ({
      timestamp: bucket.timestamp,
      price: bucket.baseVolume > 0
        ? (bucket.weightedPriceSum / bucket.baseVolume).toFixed(7)
        : "0.0000000",
      baseVolume: bucket.baseVolume.toFixed(7),
      counterVolume: bucket.counterVolume.toFixed(7),
    }));
}

/**
 * GET /dex/price-history/:sellAsset/:buyAsset
 *
 * Returns recent trade prices for an asset pair as a time series.
 * Query params: resolution=1h|24h|7d (default 24h)
 */
router.get("/price-history/:sellAsset/:buyAsset", async (req, res, next) => {
  try {
    const { sellAsset, buyAsset } = req.params;
    const resolution = req.query.resolution || "24h";

    if (!PRICE_HISTORY_RESOLUTIONS[resolution]) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: "Invalid resolution. Accepted values are 1h, 24h, and 7d.",
          field: "resolution",
          receivedValue: String(resolution),
        },
      });
    }

    let baseAsset;
    let counterAsset;
    try {
      baseAsset = parseDexAssetParam(sellAsset);
      counterAsset = parseDexAssetParam(buyAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    const { windowMs, bucketMs } = PRICE_HISTORY_RESOLUTIONS[resolution];
    const windowStartMs = Date.now() - windowMs;
    const cacheKey = `dex:price-history:${sellAsset}:${buyAsset}:${resolution}`;
    const fresh = req.query.fresh === "true";

    if (!fresh) {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    const tradesResponse = await server
      .trades()
      .forAssetPair(baseAsset, counterAsset)
      .order("desc")
      .limit(200)
      .call();

    const trades = tradesResponse.records || [];
    const prices = aggregateTradesIntoBuckets(trades, windowStartMs, bucketMs);

    const data = {
      prices,
      pair: `${sellAsset}/${buyAsset}`,
      resolution,
    };

    cacheService.set(cacheKey, data, cacheTTL.arbitrage);
    res.set("X-Cache", "MISS");
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /dex/candles/:sellAsset/:buyAsset
 *
 * Returns OHLC candle data for a trading pair from Horizon's trade aggregations.
 * Accepts resolution, startTime, and endTime query parameters.
 *
 * Query parameters:
 *   - resolution: required, one of 1m, 5m, 15m, 1h, 1d (native Horizon resolutions)
 *   - startTime: optional, ISO 8601 string (defaults to 24h ago)
 *   - endTime: optional, ISO 8601 string (defaults to now)
 *   - limit: optional, 1–300 (default 300, max imposed by Horizon)
 *
 * Response includes: open, high, low, close, volumes (base and counter), trade count
 */
router.get("/candles/:sellAsset/:buyAsset", async (req, res, next) => {
  try {
    const { sellAsset, buyAsset } = req.params;
    const resolution = req.query.resolution;
    const startTimeStr = req.query.startTime;
    const endTimeStr = req.query.endTime;
    const limitStr = req.query.limit;

    // Validate resolution
    const VALID_RESOLUTIONS = ["1m", "5m", "15m", "1h", "1d"];
    if (!resolution || !VALID_RESOLUTIONS.includes(resolution)) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: `Query param 'resolution' must be one of: ${VALID_RESOLUTIONS.join(", ")}.`,
          field: "resolution",
          receivedValue: resolution,
        },
      });
    }

    // Parse and validate assets
    let baseAsset, counterAsset;
    try {
      baseAsset = parseDexAssetParam(sellAsset);
      counterAsset = parseDexAssetParam(buyAsset);
 * GET /dex/maker-taker-ratio/:baseAsset/:counterAsset?days=7
 * Returns trade-direction percentages and base-asset volume for a recent pair window.
 * Horizon exposes whether the base asset was sold, but not a maker/taker flag;
 * that direction is used as the available maker/taker proxy.
 */
router.get("/maker-taker-ratio/:baseAsset/:counterAsset", async (req, res, next) => {
  try {
    const { baseAsset, counterAsset } = req.params;
    let base, counter;
    try {
      base = parseDexAssetParam(baseAsset);
      counter = parseDexAssetParam(counterAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    const rawDays = req.query.days;
    const requestedDays = rawDays === undefined ? 7 : Number(rawDays);
    if (!Number.isInteger(requestedDays) || requestedDays < 1) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: "days must be a positive integer." },
      });
    }
    const days = Math.min(requestedDays, 30);
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);

    const tradesResponse = await server
      .trades()
      .forAssetPair(base, counter)
      .order("desc")
      .limit(200)
      .call();
    const trades = (tradesResponse.records || []).filter((trade) => {
      const tradeTime = new Date(trade.ledger_close_time).getTime();
      return tradeTime >= from.getTime() && tradeTime <= to.getTime();
    });

    if (trades.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(
          base.isNative() ? "XLM" : base.getCode(),
          counter.isNative() ? "XLM" : counter.getCode(),
        ),
      });
    }

    const makerTrades = trades.filter((trade) => trade.base_is_seller).length;
    const makerPercent = Number(((makerTrades / trades.length) * 100).toFixed(2));
    const takerPercent = Number((100 - makerPercent).toFixed(2));
    const totalVolume = trades.reduce(
      (sum, trade) => sum + Number(trade.base_amount || 0),
      0,
    );

    return success(res, {
      pair: `${baseAsset}/${counterAsset}`,
      makerPercent,
      takerPercent,
      totalTrades: trades.length,
      totalVolume: totalVolume.toFixed(7),
      period: { days, from: from.toISOString(), to: to.toISOString() },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @route GET /dex/market-summary/:baseAsset/:counterAsset
 * @desc Returns a 24-hour market summary for a trading pair including open, high, low,
 *   close prices, base/counter volume, trade count, and 24-hour price change metrics.
 * @param {string} req.params.baseAsset    - Base asset in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} req.params.counterAsset - Counter asset in `CODE:ISSUER` format or `XLM:native`.
 * @returns {Promise<void>} JSON payload with pair, open, high, low, close, baseVolume,
 *   counterVolume, tradeCount, priceChange24h, and priceChangePercent24h.
 * @example
 * curl -s "http://localhost:3000/dex/market-summary/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" | jq
 * GET /dex/market-summary/:baseAsset/:counterAsset
 *
 * Computes 24-hour OHLCV data from trade history for an asset pair.
 * open  = price of the oldest trade in the window
 * close = price of the most recent trade
 * high/low = extremes across all trades in the window
 */
router.get("/market-summary/:baseAsset/:counterAsset", async (req, res, next) => {
  try {
    const { baseAsset, counterAsset } = req.params;

    let base, counter;
    try {
      base = parseDexAssetParam(baseAsset);
      counter = parseDexAssetParam(counterAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    // Parse time range
    let startTime, endTime;
    try {
      startTime = startTimeStr ? new Date(startTimeStr) : new Date(Date.now() - 24 * 60 * 60 * 1000);
      endTime = endTimeStr ? new Date(endTimeStr) : new Date();

      if (isNaN(startTime.getTime())) {
        throw new Error("Invalid startTime format");
      }
      if (isNaN(endTime.getTime())) {
        throw new Error("Invalid endTime format");
      }
      if (startTime >= endTime) {
        throw new Error("startTime must be before endTime");
      }
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: {
          type: "ValidationError",
          message: `Time range error: ${err.message}. Use ISO 8601 format (e.g. 2024-01-15T12:00:00Z).`,
        },
      });
    }

    // Validate and parse limit
    let limit = 300;
    if (limitStr !== undefined) {
      const parsed = parseInt(limitStr, 10);
      if (isNaN(parsed) || parsed < 1 || parsed > 300) {
    const cacheKey = `dex:market-summary:${baseAsset}:${counterAsset}`;
    const MARKET_SUMMARY_CACHE_TTL = 60; // 60 seconds

    if (req.query.fresh !== "true") {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }
    res.set("X-Cache", "MISS");

    const windowStartMs = Date.now() - 24 * 60 * 60 * 1000;

    const tradesResponse = await server
      .trades()
      .forAssetPair(base, counter)
      .order("desc")
      .limit(200)
      .call();

    const trades = (tradesResponse.records || []).filter(
      (t) => new Date(t.ledger_close_time).getTime() >= windowStartMs,
    );

    if (trades.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(
          base.isNative() ? "XLM" : base.getCode(),
          counter.isNative() ? "XLM" : counter.getCode(),
        ),
      });
    }

    // trades are desc (newest first); close = index 0, open = last index
    const prices = trades.map((t) => tradePrice(t));
    const close = prices[0];
    const open = prices[prices.length - 1];
    const high = Math.max(...prices);
    const low = Math.min(...prices);
    const baseVolume = trades.reduce((sum, t) => sum + parseFloat(t.base_amount || "0"), 0);
    const counterVolume = trades.reduce((sum, t) => sum + parseFloat(t.counter_amount || "0"), 0);
    const priceChange24h = close - open;
    const priceChangePercent24h = open > 0 ? (priceChange24h / open) * 100 : 0;

    const data = {
      pair: `${baseAsset}/${counterAsset}`,
      open: open.toFixed(7),
      high: high.toFixed(7),
      low: low.toFixed(7),
      close: close.toFixed(7),
      baseVolume: baseVolume.toFixed(7),
      counterVolume: counterVolume.toFixed(7),
      priceChange24h: priceChange24h.toFixed(7),
      priceChangePercent24h: priceChangePercent24h.toFixed(4),
      tradeCount: trades.length,
    };

    cacheService.set(cacheKey, data, MARKET_SUMMARY_CACHE_TTL);
    return success(res, data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /dex/asset-pairs
 *
 * Returns active trading pairs derived from the most recent trade history,
 * ranked by 24h trade count.
 *
 * Query params:
 *   limit     (number, 1–100, default: 20) — maximum pairs to return
 *   baseAsset (string) — only return pairs with this base asset. Accepts
 *             "XLM", "CODE" or "CODE:ISSUER".
 */
router.get("/asset-pairs", async (req, res, next) => {
  try {
    const limit = req.query.limit !== undefined ? validateLimit(req.query.limit, 100) : 20;

    let baseFilter = null;
    if (req.query.baseAsset !== undefined) {
      const [code, issuer] = String(req.query.baseAsset).split(":");
      const isXlm = code.toUpperCase() === "XLM" && (!issuer || issuer.toLowerCase() === "native");
      if (!isXlm) {
        validateAssetCode(code);
        if (issuer) validateAccountId(issuer);
      }
      baseFilter = isXlm
        ? { code: "XLM", issuer: null }
        : { code: code.toUpperCase(), issuer: issuer || null };
    }

    const tradesResponse = await server.trades().order("desc").limit(200).call();
    const windowStartMs = Date.now() - 24 * 60 * 60 * 1000;

    const pairs = new Map();
    for (const t of tradesResponse.records || []) {
      if (new Date(t.ledger_close_time).getTime() < windowStartMs) continue;

      const baseAsset = normalizeAsset(t.base_asset_code, t.base_asset_issuer, t.base_asset_type);
      const counterAsset = normalizeAsset(t.counter_asset_code, t.counter_asset_issuer, t.counter_asset_type);

      if (baseFilter) {
        if (baseAsset.code.toUpperCase() !== baseFilter.code) continue;
        if (baseFilter.issuer && baseAsset.issuer !== baseFilter.issuer) continue;
      }

      const key = `${baseAsset.code}:${baseAsset.issuer || "native"}/${counterAsset.code}:${counterAsset.issuer || "native"}`;
      if (!pairs.has(key)) {
        pairs.set(key, { baseAsset, counterAsset, tradeCount24h: 0, volume: 0 });
      }
      const entry = pairs.get(key);
      entry.tradeCount24h += 1;
      entry.volume += parseFloat(t.base_amount || "0");
    }

    const data = [...pairs.values()]
      .sort((a, b) => b.tradeCount24h - a.tradeCount24h)
      .slice(0, limit)
      .map((p) => ({
        baseAsset: p.baseAsset,
        counterAsset: p.counterAsset,
        tradeCount24h: p.tradeCount24h,
        volume24h: p.volume.toFixed(7),
      }));

    return success(res, { pairs: data, total: data.length, limit });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /dex/liquidity-depth/:baseAsset/:counterAsset
 *
 * Returns cumulative bid and ask volume at configurable price intervals,
 * helping developers estimate slippage before submitting a trade.
 *
 * Query params:
 *   levels (number, 1–50, default: 10) — number of price levels to return
 */
router.get("/liquidity-depth/:baseAsset/:counterAsset", async (req, res, next) => {
  try {
    const { baseAsset, counterAsset } = req.params;

    const MAX_LEVELS = 50;
    const DEFAULT_LEVELS = 10;
    let levels = DEFAULT_LEVELS;

    if (req.query.levels !== undefined) {
      const parsed = parseInt(req.query.levels, 10);
      if (isNaN(parsed) || parsed < 1) {
        return res.status(400).json({
          success: false,
          error: {
            type: "ValidationError",
            message: "Query param 'limit' must be a number between 1 and 300.",
          },
        });
      }
      limit = parsed;
    }

    // Build cache key and check cache
    const cacheKey = `dex:candles:${sellAsset}:${buyAsset}:${resolution}:${startTime.toISOString()}:${endTime.toISOString()}:${limit}`;
    const fresh = req.query.fresh === "true";

    if (!fresh) {
            message: "levels must be a positive integer between 1 and 50.",
          },
        });
      }
      levels = Math.min(parsed, MAX_LEVELS);
    }

    let selling, buying;
    try {
      selling = parseDexAssetParam(baseAsset);
      buying = parseDexAssetParam(counterAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    const orderBookResponse = await server
      .orderbook(selling, buying)
      .limit(200)
      .call();

    const rawBids = orderBookResponse.bids || [];
    const rawAsks = orderBookResponse.asks || [];

    if (rawBids.length === 0 && rawAsks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(
          selling.isNative() ? "XLM" : selling.getCode(),
          buying.isNative() ? "XLM" : buying.getCode(),
        ),
      });
    }

    function buildDepthLevels(entries, count) {
      let cumulative = 0;
      return entries.slice(0, count).map((entry) => {
        const vol = parseFloat(entry.amount);
        cumulative += vol;
        return {
          price: parseFloat(entry.price).toFixed(7),
          volume: vol.toFixed(7),
          cumulativeVolume: cumulative.toFixed(7),
        };
      });
    }

    const bids = buildDepthLevels(rawBids, levels);
    const asks = buildDepthLevels(rawAsks, levels);

    const totalBidVolume = rawBids.reduce((sum, b) => sum + parseFloat(b.amount), 0);
    const totalAskVolume = rawAsks.reduce((sum, a) => sum + parseFloat(a.amount), 0);

    const bestBid = rawBids.length > 0 ? parseFloat(rawBids[0].price) : null;
    const bestAsk = rawAsks.length > 0 ? parseFloat(rawAsks[0].price) : null;
    const midPrice =
      bestBid !== null && bestAsk !== null
        ? ((bestBid + bestAsk) / 2).toFixed(7)
        : (bestBid ?? bestAsk ?? 0).toFixed(7);

    const data = {
      pair: `${baseAsset}/${counterAsset}`,
      bids,
      asks,
      totalBidVolume: totalBidVolume.toFixed(7),
      totalAskVolume: totalAskVolume.toFixed(7),
      midPrice,
    };

    return success(res, data);
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(req.params.baseAsset, req.params.counterAsset),
      });
    }
    next(err);
  }
});

const LIQUIDITY_CONCENTRATION_CACHE_TTL = 30; // seconds
const LIQUIDITY_CONCENTRATION_BANDS = [
  { key: "within1Pct", pct: 1 },
  { key: "within2Pct", pct: 2 },
  { key: "within5Pct", pct: 5 },
];

/**
 * Computes the share (0–100) of one side's volume that sits within each
 * band of the mid price.
 *
 * @param {Array<{ price: string, amount: string }>} entries - Order book side
 * @param {number} midPrice
 * @param {"bid"|"ask"} side
 * @returns {{ within1Pct: number, within2Pct: number, within5Pct: number }}
 */
function computeLiquidityConcentration(entries, midPrice, side) {
  const totalVolume = entries.reduce((sum, e) => sum + parseFloat(e.amount || "0"), 0);
  const result = {};

  for (const { key, pct } of LIQUIDITY_CONCENTRATION_BANDS) {
    if (totalVolume <= 0 || midPrice <= 0) {
      result[key] = 0;
      continue;
    }
    const bound =
      side === "bid" ? midPrice * (1 - pct / 100) : midPrice * (1 + pct / 100);
    const bandVolume = entries.reduce((sum, e) => {
      const price = parseFloat(e.price);
      const inBand = side === "bid" ? price >= bound : price <= bound;
      return inBand ? sum + parseFloat(e.amount || "0") : sum;
    }, 0);
    const share = Math.min(100, Math.max(0, (bandVolume / totalVolume) * 100));
    result[key] = Number(share.toFixed(2));
  }

  return result;
}

/**
 * GET /dex/liquidity-concentration/:baseAsset/:counterAsset
 *
 * Measures how concentrated order book liquidity is around the mid price:
 * the percentage (0–100) of total bid and ask volume that sits within 1%, 2%
 * and 5% of the mid price.
 *
 * Response:
 *   {
 *     pair,
 *     midPrice,  // seven-decimal string
 *     bidConcentration: { within1Pct, within2Pct, within5Pct },
 *     askConcentration: { within1Pct, within2Pct, within5Pct }
 *   }
 *
 * Returns 404 OrderBookEmpty when the pair has no orders. Responses are
 * cached for 30 seconds; pass ?fresh=true to bypass the cache.
 *
 * @example
 * GET /dex/liquidity-concentration/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
 */
router.get("/liquidity-concentration/:baseAsset/:counterAsset", async (req, res, next) => {
  try {
    const { baseAsset, counterAsset } = req.params;

    let selling, buying;
    try {
      selling = parseDexAssetParam(baseAsset);
      buying = parseDexAssetParam(counterAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    const cacheKey = `dex:liquidity-concentration:${baseAsset}:${counterAsset}`;
    if (req.query.fresh !== "true") {
      const cached = cacheService.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return success(res, cached);
      }
    }

    // Fetch trade aggregations from Horizon
    const aggregationsResponse = await server
      .tradeAggregations(baseAsset, counterAsset)
      .resolution(resolution)
      .startTime(startTime.getTime())
      .endTime(endTime.getTime())
      .order("asc")
      .limit(limit)
      .call();

    const records = aggregationsResponse.records || [];

    // Transform aggregation records to OHLC format
    const candles = records.map((agg) => ({
      timestamp: agg.timestamp,
      open: parseFloat(agg.open),
      high: parseFloat(agg.high),
      low: parseFloat(agg.low),
      close: parseFloat(agg.close),
      baseVolume: parseFloat(agg.base_volume),
      counterVolume: parseFloat(agg.counter_volume),
      tradeCount: agg.trade_count,
    }));

    const data = {
      pair: `${sellAsset}/${buyAsset}`,
      resolution,
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      candleCount: candles.length,
      candles,
    };

    // Cache the result (5 minute TTL for OHLC data)
    cacheService.set(cacheKey, data, 5 * 60 * 1000);
    res.set("X-Cache", "MISS");

    return success(res, data);
    res.set("X-Cache", "MISS");

    const orderBookResponse = await server
      .orderbook(selling, buying)
      .limit(200)
      .call();

    const rawBids = orderBookResponse.bids || [];
    const rawAsks = orderBookResponse.asks || [];

    if (rawBids.length === 0 && rawAsks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(
          selling.isNative() ? "XLM" : selling.getCode(),
          buying.isNative() ? "XLM" : buying.getCode(),
        ),
      });
    }

    const bestBid = rawBids.length > 0 ? parseFloat(rawBids[0].price) : null;
    const bestAsk = rawAsks.length > 0 ? parseFloat(rawAsks[0].price) : null;
    const midPrice =
      bestBid !== null && bestAsk !== null
        ? (bestBid + bestAsk) / 2
        : bestBid ?? bestAsk ?? 0;

    const data = {
      pair: `${baseAsset}/${counterAsset}`,
      midPrice: midPrice.toFixed(7),
      bidConcentration: computeLiquidityConcentration(rawBids, midPrice, "bid"),
      askConcentration: computeLiquidityConcentration(rawAsks, midPrice, "ask"),
    };

    cacheService.set(cacheKey, data, LIQUIDITY_CONCENTRATION_CACHE_TTL);
    return success(res, data);
  } catch (err) {
    if (err.response && err.response.status === 404) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(req.params.baseAsset, req.params.counterAsset),
      });
    }
    next(err);
  }
});

/**
 * @route GET /dex/price-impact/:sellAsset/:buyAsset
 * @desc Estimates the price impact of a trade by walking the current order book asks for the requested sell amount.
 * @param {import("express").Request} req - Express request object.
 * @param {string} req.params.sellAsset - Asset being sold in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} req.params.buyAsset - Asset being bought in `CODE:ISSUER` format or `XLM:native`.
 * @param {string} req.query.amount - Required amount of `sellAsset` to trade.
 * @param {import("express").Response} res - Express response object.
 * @param {import("express").NextFunction} next - Express next middleware function.
 * @returns {Promise<void>} JSON payload with `pair`, `amount`, `estimatedFillPrice`, `marketPrice`, `priceImpactPercent`, and `warning`.
 * @example
 * curl -s "http://localhost:3000/dex/price-impact/XLM:native/FUSD:GBFUSDFICTIONALISSUERKEY000000000000000000000000000000?amount=500" | jq
 * // {
 * //   "success": true,
 * //   "data": {
 * //     "pair": "XLM:native/FUSD:GBFUSDFICTIONALISSUERKEY000000000000000000000000000000",
 * //     "amount": "500.0000000",
 * //     "estimatedFillPrice": "0.1289000",
 * //     "marketPrice": "0.1284000",
 * //     "priceImpactPercent": "0.3894",
 * //     "warning": null
 * //   }
 * // }
 */
router.get("/price-impact/:sellAsset/:buyAsset", async (req, res, next) => {
  try {
    const { sellAsset, buyAsset } = req.params;

    let selling, buying;
    try {
      selling = parseStellarAsset(sellAsset);
      buying = parseStellarAsset(buyAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    const rawAmount = req.query.amount;
    if (rawAmount === undefined || rawAmount === null || String(rawAmount).trim() === "") {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: "amount is required." },
      });
    }

    const amountString = String(rawAmount).trim();
    const parsedAmount = parseFloat(amountString);
    if (!/^\d+(\.\d+)?$/.test(amountString) || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: "amount must be a positive number." },
      });
    }

    let orderBookResponse;
    try {
      orderBookResponse = await server.orderbook(selling, buying).limit(200).call();
    } catch (err) {
      if (err.response && err.response.status === 404) {
        return res.status(404).json({
          success: false,
          error: makeOrderBookEmptyError(
            selling.isNative() ? "XLM" : selling.getCode(),
            buying.isNative() ? "XLM" : buying.getCode(),
          ),
        });
      }
      throw err;
    }

    const bids = orderBookResponse.bids || [];
    const asks = orderBookResponse.asks || [];

    if (bids.length === 0 && asks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(
          selling.isNative() ? "XLM" : selling.getCode(),
          buying.isNative() ? "XLM" : buying.getCode(),
        ),
      });
    }

    if (asks.length === 0) {
      return res.status(404).json({
        success: false,
        error: makeOrderBookEmptyError(
          selling.isNative() ? "XLM" : selling.getCode(),
          buying.isNative() ? "XLM" : buying.getCode(),
        ),
      });
    }

    const marketPrice = parseFloat(asks[0].price);

    // Walk the asks side, filling the requested amount at each price level.
    let remaining = parsedAmount;
    let filledAmount = 0;
    let cost = 0;

    for (const ask of asks) {
      if (remaining <= 0) break;
      const price = parseFloat(ask.price);
      const levelAmount = parseFloat(ask.amount);
      if (!Number.isFinite(price) || !Number.isFinite(levelAmount) || price <= 0 || levelAmount <= 0) {
        continue;
      }
      const take = Math.min(remaining, levelAmount);
      cost += take * price;
      filledAmount += take;
      remaining -= take;
    }

    const estimatedFillPrice = filledAmount > 0 ? cost / filledAmount : marketPrice;
    const priceImpactPercent =
      marketPrice > 0 ? ((estimatedFillPrice - marketPrice) / marketPrice) * 100 : 0;

    let warning = null;
    if (priceImpactPercent > 1) {
      warning = `This trade is estimated to move the market price by ${priceImpactPercent.toFixed(2)}%, which exceeds 1%. Consider splitting the order into smaller trades.`;
    }

    return success(res, {
      pair: `${sellAsset}/${buyAsset}`,
      amount: parsedAmount.toFixed(7),
      estimatedFillPrice: estimatedFillPrice.toFixed(7),
      marketPrice: marketPrice.toFixed(7),
      priceImpactPercent: priceImpactPercent.toFixed(4),
      warning,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Converts an SDK Asset instance into the standard { code, issuer, type } shape.
 *
 * @param {Asset} asset
 * @returns {{ code: string, issuer: string|null, type: string }}
 */
function assetToObject(asset) {
  if (asset.isNative()) return normalizeAsset("XLM", null, "native");
  return normalizeAsset(asset.getCode(), asset.getIssuer(), asset.getAssetType());
}

function makeNoPathFoundError(sourceAsset, destAsset) {
  return new StellarKitError(
    `No conversion path exists from ${sourceAsset} to ${destAsset}.`,
    404,
    "NoPathFound",
    "Horizon could not find any order book or liquidity pool route between these assets for the requested amount.",
    "Try a smaller amount, or check that both assets have active markets on the Stellar DEX."
  );
}

/**
 * GET /dex/best-path/:sourceAsset/:destAsset?amount=1
 * Finds the optimal conversion path between two assets using Horizon's
 * strict-send path finding, and reports the estimated rate, total slippage
 * and the ordered sequence of assets to route through.
 *
 * Assets are given in `CODE:ISSUER` format, or `XLM:native` for lumens.
 *
 * Query params:
 *   - amount (positive number, default: 1) — amount of sourceAsset to convert.
 *
 * Slippage is estimated by comparing the best rate for the requested amount
 * against the best rate for a small reference trade (1% of the amount), which
 * approximates the marginal (spot) rate along the best available route.
 *
 * Response shape:
 *   {
 *     sourceAsset:     { code, issuer, type },
 *     destAsset:       { code, issuer, type },
 *     path:            [{ code, issuer, type }, ...], // source → intermediates → destination
 *     estimatedRate:   "0.1275000",   // destAsset received per 1 sourceAsset
 *     slippagePercent: "0.4200",
 *     hops:            1,             // number of intermediate assets routed through
 *     sourceAmount:    "100.0000000",
 *     destinationAmount: "12.7500000"
 *   }
 *
 * @throws 400 ValidationError for malformed assets or amount
 * @throws 404 NoPathFound when no conversion path exists
 *
 * @example
 * GET /dex/best-path/XLM:native/USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN?amount=100
 */
router.get("/best-path/:sourceAsset/:destAsset", async (req, res, next) => {
  try {
    const { sourceAsset, destAsset } = req.params;

    let source, dest;
    try {
      source = parseStellarAsset(sourceAsset);
      dest = parseStellarAsset(destAsset);
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: err.message },
      });
    }

    if (source.equals(dest)) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: "sourceAsset and destAsset must be different." },
      });
    }

    const rawAmount = req.query.amount === undefined ? "1" : String(req.query.amount);
    const parsedAmount = parseFloat(rawAmount);
    if (!/^\d+(\.\d+)?$/.test(rawAmount) || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: { type: "ValidationError", message: "amount must be a positive number." },
      });
    }

    const formattedAmount = parsedAmount.toFixed(7);
    const referenceAmount = Math.max(parsedAmount / 100, 0.0000001).toFixed(7);

    const pickBest = (records) =>
      records.reduce((a, b) =>
        parseFloat(a.destination_amount) >= parseFloat(b.destination_amount) ? a : b
      );

    const fetchPaths = async (amount) => {
      try {
        const response = await server.strictSendPaths(source, amount, [dest]).call();
        return response.records || [];
      } catch (err) {
        if (err.response && err.response.status === 404) return [];
        throw err;
      }
    };

    const [records, referenceRecords] = await Promise.all([
      fetchPaths(formattedAmount),
      fetchPaths(referenceAmount),
    ]);

    if (records.length === 0) {
      throw makeNoPathFoundError(sourceAsset, destAsset);
    }

    const best = pickBest(records);
    const sourceAmount = parseFloat(best.source_amount);
    const destinationAmount = parseFloat(best.destination_amount);

    if (!(sourceAmount > 0) || !(destinationAmount > 0)) {
      throw makeNoPathFoundError(sourceAsset, destAsset);
    }

    const estimatedRate = destinationAmount / sourceAmount;

    let slippagePercent = 0;
    if (referenceRecords.length > 0) {
      const reference = pickBest(referenceRecords);
      const referenceRate =
        parseFloat(reference.destination_amount) / parseFloat(reference.source_amount);
      if (Number.isFinite(referenceRate) && referenceRate > estimatedRate) {
        slippagePercent = ((referenceRate - estimatedRate) / referenceRate) * 100;
      }
    }

    const intermediates = (best.path || []).map((hop) =>
      normalizeAsset(hop.asset_code, hop.asset_issuer, hop.asset_type),
    );
    const sourceObject = assetToObject(source);
    const destObject = assetToObject(dest);

    return success(res, {
      sourceAsset: sourceObject,
      destAsset: destObject,
      path: [sourceObject, ...intermediates, destObject],
      estimatedRate: estimatedRate.toFixed(7),
      slippagePercent: slippagePercent.toFixed(4),
      hops: intermediates.length,
      sourceAmount: sourceAmount.toFixed(7),
      destinationAmount: destinationAmount.toFixed(7),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /dex/pool-share-value/:poolId/:shares
 *
 * Calculates the equivalent reserve amounts for a given number of pool shares
 * in a Stellar constant-product AMM liquidity pool.
 *
 * Path params:
 *   - poolId (string, required) — 64-character hexadecimal liquidity pool ID
 *   - shares (string, required) — number of pool shares to value (supports decimals)
 *
 * Response shape:
 *   {
 *     success: true,
 *     data: {
 *       poolId:       string,
 *       shares:       string,   // input shares formatted to 7 decimal places
 *       totalShares:  string,   // pool's total issued shares (7 decimal places)
 *       sharePercent: string,   // percentage of the pool owned (7 decimal places)
 *       reserveA: { asset: { code, issuer, type }, equivalentAmount: string },
 *       reserveB: { asset: { code, issuer, type }, equivalentAmount: string },
 *       feeBp:        number,   // pool fee in basis points (e.g. 30 = 0.30%)
 *     }
 *   }
 *
 * Returns 400 when shares is not a valid positive number or poolId is invalid.
 * Returns 404 when the pool does not exist on Horizon.
 *
 * @example
 * GET /dex/pool-share-value/67339253ccd0390f4886b5952d7f8d68f70f61280d908e234190c609c95b6026/100
 */
router.get("/pool-share-value/:poolId/:shares", async (req, res, next) => {
  try {
    const { poolId, shares: sharesParam } = req.params;

    // Validate pool ID — 64-char lowercase hex
    if (!/^[0-9a-f]{64}$/i.test(poolId)) {
      const err = new Error(
        `"${String(poolId).slice(0, 70)}" is not a valid liquidity pool ID. Pool IDs are 64-character hexadecimal strings.`
      );
      err.isValidation = true;
      err.field = "poolId";
      err.receivedValue = String(poolId).slice(0, 70);
      err.expectedFormat = "64-character hexadecimal string";
      err.status = 400;
      return next(err);
    }

    // Validate shares — must be a finite positive number
    const sharesValue = parseFloat(sharesParam);
    if (!Number.isFinite(sharesValue) || sharesValue <= 0) {
      const err = new Error(
        `Query parameter 'shares': must be a positive number (e.g. 100 or 50.5). Received: "${sharesParam}".`
      );
      err.isValidation = true;
      err.field = "shares";
      err.receivedValue = sharesParam;
      err.expectedFormat = "positive decimal number";
      err.status = 400;
      return next(err);
    }

    // Fetch live pool data from Horizon
    let pool;
    try {
      pool = await server.liquidityPools().liquidityPoolId(poolId).call();
    } catch (err) {
      if (err.response && err.response.status === 404) {
        const notFound = new StellarKitError(
          `Liquidity pool "${poolId}" was not found on the Stellar network.`,
          404,
          "LiquidityPoolNotFound",
          null,
          "Verify the pool ID is correct and the pool exists on the configured network."
        );
        return next(notFound);
      }
      throw err;
    }

    const totalShares = parseFloat(pool.total_shares || "0");
    const sharePercent = totalShares > 0 ? (sharesValue / totalShares) * 100 : 0;
    const ratio = totalShares > 0 ? sharesValue / totalShares : 0;

    const reserveA = pool.reserves[0];
    const reserveB = pool.reserves[1];
    const equivalentA = parseFloat(reserveA.amount) * ratio;
    const equivalentB = parseFloat(reserveB.amount) * ratio;

    return success(res, {
      poolId: pool.id,
      shares: sharesValue.toFixed(7),
      totalShares: totalShares.toFixed(7),
      sharePercent: sharePercent.toFixed(7),
      reserveA: {
        asset: normalizeAsset(
          reserveA.asset === "native" ? "XLM" : reserveA.asset.split(":")[0],
          reserveA.asset === "native" ? null : reserveA.asset.split(":")[1],
          reserveA.asset === "native" ? "native" : undefined,
        ),
        equivalentAmount: equivalentA.toFixed(7),
      },
      reserveB: {
        asset: normalizeAsset(
          reserveB.asset === "native" ? "XLM" : reserveB.asset.split(":")[0],
          reserveB.asset === "native" ? null : reserveB.asset.split(":")[1],
          reserveB.asset === "native" ? "native" : undefined,
        ),
        equivalentAmount: equivalentB.toFixed(7),
      },
      feeBp: pool.fee_bp || 30,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
