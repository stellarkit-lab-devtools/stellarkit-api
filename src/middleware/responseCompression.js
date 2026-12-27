const compression = require("compression");

// Keep payloads below 1 KB uncompressed. Gzip headers and framing can otherwise
// make tiny JSON responses larger than the original payload.
const RESPONSE_COMPRESSION_THRESHOLD_BYTES = 1024;

function isJsonResponse(res) {
  const contentType = res.getHeader("Content-Type");
  return typeof contentType === "string" &&
    /^application\/(?:[^;]+\+)?json\b/i.test(contentType);
}

function responseCompressionFilter(req, res) {
  const contentType = res.getHeader("Content-Type");
  if (typeof contentType === "string" &&
      /\btext\/event-stream\b/i.test(contentType)) {
    return false;
  }

  return isJsonResponse(res) && compression.filter(req, res);
}

const responseCompression = compression({
  threshold: RESPONSE_COMPRESSION_THRESHOLD_BYTES,
  filter: responseCompressionFilter,
});

module.exports = {
  RESPONSE_COMPRESSION_THRESHOLD_BYTES,
  responseCompression,
};
