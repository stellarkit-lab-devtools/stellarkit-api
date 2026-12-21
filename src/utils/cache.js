const NodeCache = require("node-cache");
const { recordCacheStatus } = require("./requestTiming");

function createCache() {
  const cache = new NodeCache({ stdTTL: 60, checkperiod: 12, useClones: false });

  const originalGet = cache.get.bind(cache);
  cache.get = function (key, ...args) {
    const value = originalGet(key, ...args);
    recordCacheStatus(value === undefined ? "MISS" : "HIT");
    return value;
  };

  const originalSet = cache.set.bind(cache);
  cache.set = function (key, value, ...args) {
    recordCacheStatus("BYPASS");
    return originalSet(key, value, ...args);
  };

  return cache;
}

module.exports = {
  networkStatusCache: createCache(),
  feeEstimateCache: createCache(),
  contractDependenciesCache: createCache(),
  complianceCheckCache: new NodeCache({ stdTTL: 30, checkperiod: 12, useClones: false }),
};