const express = require("express");
const { FeeBumpTransaction, Networks, StrKey, TransactionBuilder } = require("@stellar/stellar-sdk");
const { NETWORK } = require("../config/stellar");
const { success } = require("../utils/response");

const router = express.Router();
const MAX_ENVELOPE_LENGTH = 64 * 1024;
const NETWORK_NAME = NETWORK === "mainnet" ? "mainnet" : "testnet";
const NETWORK_PASSPHRASE = NETWORK_NAME === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;

function isCanonicalBase64(value) {
  return /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value);
}

function formatMemo(memo) {
  if (!memo || memo.type === "none" || memo.value === null || memo.value === undefined) {
    return null;
  }

  const value = Buffer.isBuffer(memo.value)
    ? memo.value.toString(memo.type === "text" ? "utf8" : "hex")
    : memo.value.toString();
  return { type: memo.type, value };
}

function formatExtraSigner(signer) {
  const type = signer.switch().name.replace(/^signerKeyType/, "");
  const arm = type.charAt(0).toLowerCase() + type.slice(1);
  const value = signer[arm]();
  return {
    type: arm,
    key: arm === "ed25519"
      ? StrKey.encodeEd25519PublicKey(value)
      : Buffer.isBuffer(value) ? value.toString("hex") : value.toString(),
  };
}

function formatPreconditions(transaction) {
  const minAccountSequenceAge = transaction.minAccountSequenceAge;
  return {
    timeBounds: transaction.timeBounds || null,
    ledgerBounds: transaction.ledgerBounds || null,
    minAccountSequence: transaction.minAccountSequence || null,
    minAccountSequenceAge: minAccountSequenceAge === undefined
      ? null
      : minAccountSequenceAge.toString(),
    minAccountSequenceLedgerGap: transaction.minAccountSequenceLedgerGap ?? null,
    extraSigners: (transaction.extraSigners || []).map(formatExtraSigner),
  };
}

function collectSignatureHints(transaction, type) {
  return transaction.signatures.map((signature) => ({
    envelope: type,
    hint: signature.hint().toString("hex"),
  }));
}

router.post("/decode", (req, res) => {
  const envelope = req.body && req.body.envelope;
  if (typeof envelope !== "string" || envelope.length === 0) {
    return res.status(400).json({
      success: false,
      error: { type: "InvalidEnvelope", message: "A base64 transaction envelope is required." },
    });
  }
  if (envelope.length > MAX_ENVELOPE_LENGTH) {
    return res.status(400).json({
      success: false,
      error: { type: "InvalidEnvelope", message: "Transaction envelope exceeds the maximum allowed size." },
    });
  }
  if (!isCanonicalBase64(envelope)) {
    return res.status(400).json({
      success: false,
      error: { type: "InvalidEnvelope", message: "Transaction envelope must be valid base64 XDR." },
    });
  }

  let parsed;
  try {
    parsed = TransactionBuilder.fromXDR(envelope, NETWORK_PASSPHRASE);
  } catch {
    return res.status(400).json({
      success: false,
      error: { type: "InvalidEnvelope", message: "Transaction envelope is not valid Stellar XDR." },
    });
  }

  const isFeeBump = parsed instanceof FeeBumpTransaction;
  const transaction = isFeeBump ? parsed.innerTransaction : parsed;
  const signatureHints = isFeeBump
    ? [
        ...collectSignatureHints(parsed, "feeBump"),
        ...collectSignatureHints(transaction, "transaction"),
      ]
    : collectSignatureHints(transaction, "transaction");

  return success(res, {
    envelopeType: isFeeBump ? "feeBump" : "transaction",
    network: NETWORK_NAME,
    transactionHash: parsed.hash().toString("hex"),
    source: transaction.source,
    fee: {
      stroops: parsed.fee,
      xlm: (Number(parsed.fee) / 10000000).toFixed(7),
    },
    feeSource: isFeeBump ? parsed.feeSource : null,
    sequence: transaction.sequence,
    memo: formatMemo(transaction.memo),
    preconditions: formatPreconditions(transaction),
    operations: transaction.operations,
    signatureHints,
  });
});

module.exports = router;
