const express = require("express");
const { verifyMessage } = require("@stellar/stellar-sdk");
const { success } = require("../utils/response");
const StellarKitError = require("../utils/StellarKitError");

const router = express.Router();

/**
 * SEP-53 message prefix for signature verification.
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md
 */
const SEP53_MESSAGE_PREFIX = "3PGJ3jgji46AXu5b9eQbpL4hy6NHQGQjB8";

/**
 * Maximum allowed message size in bytes (64 KB).
 */
const MAX_MESSAGE_BYTES = 64 * 1024;

/**
 * Validates and decodes the message input.
 * Accepts UTF-8 string or base64-encoded string.
 *
 * @param {string} messageInput - The message to verify
 * @returns {{ data: Buffer, isBase64: boolean }} Decoded message buffer and encoding type
 * @throws {StellarKitError} 400 if message is invalid
 */
function decodeMessage(messageInput) {
  if (!messageInput || typeof messageInput !== "string") {
    throw new StellarKitError("message is required and must be a non-empty string.", 400);
  }

  const trimmed = messageInput.trim();

  if (trimmed.length === 0) {
    throw new StellarKitError("message cannot be empty.", 400);
  }

  // Try base64 first (more compact for binary data)
  let isBase64 = false;
  let data;

  try {
    // Check if it looks like base64 (no spaces, length multiple of 4 or ends with =)
    if (/^[A-Za-z0-9+/]*={0,2}$/.test(trimmed) && trimmed.length >= 4) {
      data = Buffer.from(trimmed, "base64");
      isBase64 = true;
    } else {
      // Treat as UTF-8 string
      data = Buffer.from(trimmed, "utf8");
    }
  } catch (e) {
    throw new StellarKitError("message is malformed and could not be decoded.", 400);
  }

  // Check size limit
  if (data.length > MAX_MESSAGE_BYTES) {
    throw new StellarKitError(
      `message exceeds maximum size of ${MAX_MESSAGE_BYTES} bytes (got ${data.length} bytes).`,
      400
    );
  }

  return { data, isBase64 };
}

/**
 * Validates the Stellar public key format.
 *
 * @param {string} publicKey - The Stellar public key
 * @returns {boolean} True if valid
 * @throws {StellarKitError} 400 if invalid
 */
function validatePublicKey(publicKey) {
  if (!publicKey || typeof publicKey !== "string") {
    throw new StellarKitError("publicKey is required and must be a non-empty string.", 400);
  }

  const trimmed = publicKey.trim();

  // Basic Stellar public key format check (starts with G, length 56)
  if (!/^G[A-Z0-9]{55}$/.test(trimmed)) {
    throw new StellarKitError("publicKey must be a valid Stellar public key (starting with G, 56 characters).", 400);
  }

  return true;
}

/**
 * Validates the signature format.
 *
 * @param {string} signature - The signature to verify
 * @returns {boolean} True if valid format
 * @throws {StellarKitError} 400 if invalid
 */
function validateSignature(signature) {
  if (!signature || typeof signature !== "string") {
    throw new StellarKitError("signature is required and must be a non-empty string.", 400);
  }

  const trimmed = signature.trim();

  if (trimmed.length === 0) {
    throw new StellarKitError("signature cannot be empty.", 400);
  }

  // Stellar signatures are base64 encoded
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(trimmed)) {
    throw new StellarKitError("signature must be valid base64.", 400);
  }

  // Minimum reasonable signature size (even a complex signature is < 200 bytes)
  if (trimmed.length < 4) {
    throw new StellarKitError("signature appears too short to be valid.", 400);
  }

  return true;
}

/**
 * POST /signatures/verify
 *
 * Verifies whether a signature over a message matches a Stellar public key.
 * Follows SEP-53 message prefixing and hashing.
 *
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md
 */
router.post("/verify", async (req, res, next) => {
  try {
    const { publicKey, message, signature } = req.body;

    // Validate required fields
    validatePublicKey(publicKey);
    decodeMessage(message);
    validateSignature(signature);

    // Decode message (we already validated, but need the buffer)
    const { data: messageData, isBase64 } = decodeMessage(message);
    const signatureBuffer = Buffer.from(signature.trim(), "base64");

    // SEP-53: prepend the message prefix and hash
    // The prefix is treated as bytes and prepended to the message before hashing
    const prefixedMessage = Buffer.concat([
      Buffer.from(SEP53_MESSAGE_PREFIX, "utf8"),
      messageData
    ]);

    // Hash the prefixed message using SHA-256 (as per SEP-53)
    const hashedMessage = require("crypto").createHash("sha256").update(prefixedMessage).digest();

    // Verify the signature against the hashed message
    let valid = false;
    try {
      valid = verifyMessage(hashedMessage, signatureBuffer, publicKey.trim());
    } catch (verifyError) {
      // verifyMessage throws on invalid key format
      valid = false;
    }

    res.json(
      success({
        valid,
        publicKey: publicKey.trim(),
        messageLength: messageData.length,
        encoding: isBase64 ? "base64" : "utf8",
      })
    );
  } catch (error) {
    next(error);
  }
});

module.exports = router;