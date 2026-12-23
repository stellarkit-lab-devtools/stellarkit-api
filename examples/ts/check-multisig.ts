/**
 * check-multisig.ts — TypeScript counterpart of examples/check-multisig.js
 *
 * Checks the multisig configuration of a Stellar account via
 * GET /account/:id/multisig-info and prints a human-readable summary.
 *
 * Usage:
 *   npx tsx examples/ts/check-multisig.ts <STELLAR_ADDRESS>
 *
 * Example:
 *   npx tsx examples/ts/check-multisig.ts GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7
 *
 * Set API_URL to target a different StellarKit instance (default: localhost:3000).
 */

import https from "https";
import http from "http";
import type { ApiError, Signer, StellarPublicKey } from "../../types";

interface MultisigInfoData {
  accountId: StellarPublicKey;
  isMultisig: boolean;
  masterWeight: number;
  thresholds: { low: number; medium: number; high: number };
  signers: Signer[];
  signerCount: number;
}

type MultisigInfoResponse = { success: true; data: MultisigInfoData } | ApiError;
type ThresholdLevel = "low" | "medium" | "high";

const API_BASE_URL = process.env.API_URL || "http://localhost:3000";

function getJSON<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const transport = url.startsWith("https") ? https : http;

    transport
      .get(url, (res) => {
        let raw = "";

        res.on("data", (chunk) => {
          raw += chunk;
        });

        res.on("end", () => {
          try {
            resolve(JSON.parse(raw) as T);
          } catch (e) {
            reject(new Error(`Failed to parse JSON response: ${(e as Error).message}`));
          }
        });
      })
      .on("error", (err) => {
        reject(err);
      });
  });
}

function divider(char = "─", width = 70): string {
  return char.repeat(width);
}

function friendlySignerType(type: string): string {
  const labels: Record<string, string> = {
    ed25519_public_key: "Ed25519 public key  (standard G... address)",
    hash_x:             "Hash(x)             (SHA-256 pre-image signer)",
    pre_auth_tx:        "Pre-auth TX         (pre-authorized transaction)",
  };
  return labels[type] || type;
}

function thresholdLabel(level: ThresholdLevel): string {
  const labels: Record<ThresholdLevel, string> = {
    low:  "Low   (allow-trust, bump-sequence)",
    medium: "Med   (payments, offers, trustlines, ...)",
    high: "High  (set-options, account-merge)",
  };
  return labels[level] || level;
}

async function checkMultisig(address: StellarPublicKey): Promise<void> {
  const url = `${API_BASE_URL}/account/${address}/multisig-info`;

  console.log(`\n${divider("═")}`);
  console.log(`  StellarKit — Multisig Configuration Check`);
  console.log(`${divider("═")}`);
  console.log(`  Account : ${address}`);
  console.log(`  API     : ${API_BASE_URL}`);
  console.log(`${divider()}\n`);

  let body: MultisigInfoResponse;
  try {
    body = await getJSON<MultisigInfoResponse>(url);
  } catch (err) {
    console.error(`❌  Network error: ${(err as Error).message}`);
    console.error(`    Make sure the StellarKit API is running at: ${API_BASE_URL}`);
    console.error(`    Start it with: npm run dev\n`);
    process.exit(1);
  }

  if (!body.success) {
    const error = body.error || {};
    console.error(`❌  API error (${error.type || "Unknown"}): ${error.message || "No message"}`);
    if ("suggestion" in error && error.suggestion) {
      console.error(`    Suggestion: ${error.suggestion}`);
    }
    console.log();
    process.exit(1);
  }

  const {
    accountId,
    isMultisig,
    masterWeight,
    thresholds,
    signers,
    signerCount,
  } = body.data;

  const statusIcon = isMultisig ? "🔐" : "🔓";
  const statusText = isMultisig
    ? "MULTISIG  — multiple signatures may be required"
    : "SINGLE-SIG — the master key is the sole signer";

  console.log(`  ${statusIcon}  Status : ${statusText}`);
  console.log(`  Account ID : ${accountId}`);
  console.log(`  Signers registered : ${signerCount}`);
  console.log();

  console.log(`${divider()}`);
  console.log(`  Signature Thresholds`);
  console.log(`${divider()}`);

  const levels: ThresholdLevel[] = ["low", "medium", "high"];
  for (const level of levels) {
    const value = thresholds[level];
    const met = value <= masterWeight ? " ← master key alone is sufficient" : "";
    console.log(`  ${thresholdLabel(level).padEnd(44)} weight needed: ${value}${met}`);
  }

  console.log(`\n  Master key weight : ${masterWeight}`);
  console.log();

  console.log(`${divider()}`);
  console.log(`  Registered Signers  (${signerCount} total)`);
  console.log(`${divider()}`);

  signers.forEach((signer, index) => {
    const isMaster = signer.key === accountId;
    const masterTag = isMaster ? "  [master key]" : "";

    console.log(`\n  Signer ${index + 1}${masterTag}`);
    console.log(`    Key    : ${signer.key}`);
    console.log(`    Weight : ${signer.weight}`);
    console.log(`    Type   : ${friendlySignerType(signer.type)}`);
  });

  console.log(`\n${divider()}`);
  console.log(`\n  Summary`);
  console.log(`${divider()}`);

  if (!isMultisig) {
    console.log(`  This account has a standard single-signer setup.`);
    console.log(`  The master key can authorise all operations independently.`);
  } else {
    const totalWeight = signers.reduce((sum, s) => sum + s.weight, 0);
    console.log(`  Combined signer weight : ${totalWeight}`);

    const unreachable: ThresholdLevel[] = [];
    if (totalWeight < thresholds.low) unreachable.push("low");
    if (totalWeight < thresholds.medium) unreachable.push("medium");
    if (totalWeight < thresholds.high) unreachable.push("high");

    if (unreachable.length > 0) {
      console.log(`\n  ⚠️  WARNING: The following thresholds CANNOT be met with`);
      console.log(`     the currently registered signers:`);
      unreachable.forEach((t) => {
        console.log(`       - ${t} threshold (requires ${thresholds[t]}, available ${totalWeight})`);
      });
    } else {
      console.log(`  All thresholds can be met by the registered signers.`);
    }
  }

  console.log(`\n${divider("═")}\n`);
}

const address = process.argv[2];

if (!address) {
  console.error("❌  Error: Please provide a Stellar account address.\n");
  console.log("Usage:");
  console.log("  npx tsx examples/ts/check-multisig.ts <STELLAR_ADDRESS>\n");
  console.log("Example:");
  console.log(
    "  npx tsx examples/ts/check-multisig.ts GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7\n",
  );
  process.exit(1);
}

checkMultisig(address).catch((err: Error) => {
  console.error(`\n❌  Unexpected error: ${err.message}\n`);
  process.exit(1);
});
