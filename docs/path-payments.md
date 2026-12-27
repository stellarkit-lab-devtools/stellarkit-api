# Path Payments Guide

This guide explains how to safely execute strict-send and strict-receive payments on the Stellar network, including slippage protection and common failure patterns.

---

## Overview

Stellar payments can follow multiple hops through the distributed exchange (DEX) to convert from one asset to another. Two payment modes control how the conversion behaves:

- **Strict-send**: You specify the exact amount to send. The receiver gets whatever amount results from the best available conversion rates.
- **Strict-receive**: You specify the exact amount the receiver must get. The sender pays whatever amount is required to deliver that.

Both modes introduce the risk of **slippage** — an unexpected change in exchange rates between the time you submit a transaction and when it executes. Slippage protection uses `sendMax` and `destMin` fields to cap your loss.

---

## Strict-Send Payments

### How it works

In a strict-send payment, you specify:
- `sourceAsset`: The asset you're sending (e.g. USDC)
- `sendAmount`: The exact quantity to send
- `destAsset`: The asset the receiver gets (e.g. EUR)
- `destination`: The recipient's account

The network automatically finds the best available conversion path and delivers whatever amount of `destAsset` results.

### Slippage Protection with `destMin`

To protect against adverse rate changes, include `destMin` — the minimum amount the receiver must get. If the best path delivers less, the transaction fails (reverting immediately without side effects).

```javascript
const StellarSdk = require("@stellar/stellar-sdk");

const sourceAsset = StellarSdk.Asset.native(); // XLM
const destAsset = new StellarSdk.Asset("EUR", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2");

const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
  fee: StellarSdk.BASE_FEE,
  networkPassphrase: StellarSdk.Networks.TESTNET_NETWORK_PASSPHRASE,
})
  .addOperation(
    StellarSdk.Operation.pathPaymentStrictSend({
      sendAsset: sourceAsset,
      sendAmount: "100.00",        // Send exactly 100 XLM
      destination: recipientId,
      destAsset: destAsset,
      destMin: "85.00",             // Fail if < 85 EUR received (slippage limit)
      path: [],                      // Network finds best path; [] uses direct route if available
    })
  )
  .setTimeout(300)
  .build();
```

#### Example: Sending 100 XLM with slippage protection

- If 100 XLM converts to 92 EUR at current rates → transaction succeeds, receiver gets 92 EUR
- If rates slip and 100 XLM converts to 80 EUR → transaction fails, no XLM sent, no EUR received
- Setting `destMin` protects you from unexpected loss but may cause legitimate transactions to fail during volatility

---

## Strict-Receive Payments

### How it works

In a strict-receive payment, you specify:
- `sourceAsset`: The asset you're sending (e.g. XLM)
- `sendMax`: The maximum you're willing to send
- `destAsset`: The asset the receiver must get (e.g. EUR)
- `destAmount`: The exact quantity the receiver must receive
- `destination`: The recipient's account

The network finds a path to deliver exactly `destAmount` to the receiver, sending at most `sendMax` from your account.

### Slippage Protection with `sendMax`

The `sendMax` field caps your cost. If no path exists that delivers `destAmount` for ≤ `sendMax`, the transaction fails.

```javascript
const StellarSdk = require("@stellar/stellar-sdk");

const sourceAsset = StellarSdk.Asset.native(); // XLM
const destAsset = new StellarSdk.Asset("EUR", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2");

const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
  fee: StellarSdk.BASE_FEE,
  networkPassphrase: StellarSdk.Networks.TESTNET_NETWORK_PASSPHRASE,
})
  .addOperation(
    StellarSdk.Operation.pathPaymentStrictReceive({
      sendAsset: sourceAsset,
      sendMax: "120.00",           // Pay at most 120 XLM
      destination: recipientId,
      destAsset: destAsset,
      destAmount: "100.00",        // Recipient gets exactly 100 EUR
      path: [],                     // Network finds best path
    })
  )
  .setTimeout(300)
  .build();
```

#### Example: Requesting 100 EUR to be delivered with slippage protection

- If 100 EUR requires 95 XLM at current rates → transaction succeeds, you send 95 XLM
- If rates slip and 100 EUR requires 125 XLM → transaction fails, you send nothing
- Setting `sendMax` protects your spending limit but may cause legitimate transactions to fail during volatility

---

## Worked Examples

### Example 1: International Transfer with Strict-Send

You want to send **50 USD-Coin** to a friend in Germany and don't care about the exact EUR amount received, as long as it's not too bad.

```javascript
const StellarSdk = require("@stellar/stellar-sdk");

// Use the StellarKit API to get current rates
const response = await fetch("http://localhost:3000/dex/price/USDC:GBBD47UZQ2BNSTG5JPVJVYTACSOXLVXHMR57ETFL5FW7THVMZJCQRH36/EUR:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2?amount=50");
const { data } = await response.json();

const minRate = parseFloat(data.effectiveRate) * 0.95;  // 5% slippage tolerance
const minEUR = (50 * minRate).toFixed(2);

const usdc = new StellarSdk.Asset("USDC", "GBBD47UZQ2BNSTG5JPVJVYTACSOXLVXHMR57ETFL5FW7THVMZJCQRH36");
const eur = new StellarSdk.Asset("EUR", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2");

const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
  fee: StellarSdk.BASE_FEE,
  networkPassphrase: StellarSdk.Networks.PUBLIC_NETWORK_PASSPHRASE,
})
  .addOperation(
    StellarSdk.Operation.pathPaymentStrictSend({
      sendAsset: usdc,
      sendAmount: "50.00",
      destination: friendAccountId,
      destAsset: eur,
      destMin: minEUR,  // Will not send if EUR < (50 * 0.95 * rate)
      path: [],
    })
  )
  .setTimeout(300)
  .build();

sourceAccount.sign(transaction);
await StellarSdk.StellarToml.fetch(StellarSdk.Networks.PUBLIC_NETWORK_PASSPHRASE, "example.com");
await server.submitTransaction(transaction);
```

### Example 2: Invoice Payment with Strict-Receive

You receive an invoice for **exactly 1,000 EUR**. You want to pay it in USDC but don't want to spend more than 1,100 USD worth.

```javascript
const StellarSdk = require("@stellar/stellar-sdk");

const usdc = new StellarSdk.Asset("USDC", "GBBD47UZQ2BNSTG5JPVJVYTACSOXLVXHMR57ETFL5FW7THVMZJCQRH36");
const eur = new StellarSdk.Asset("EUR", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2");

const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
  fee: StellarSdk.BASE_FEE,
  networkPassphrase: StellarSdk.Networks.PUBLIC_NETWORK_PASSPHRASE,
})
  .addOperation(
    StellarSdk.Operation.pathPaymentStrictReceive({
      sendAsset: usdc,
      sendMax: "1100.00",         // Will not send more than 1,100 USDC
      destination: vendorAccountId,
      destAsset: eur,
      destAmount: "1000.00",      // Vendor receives exactly 1,000 EUR
      path: [],
    })
  )
  .setTimeout(300)
  .build();

sourceAccount.sign(transaction);
await server.submitTransaction(transaction);
```

---

## Common Failure Codes and Recovery

### `path_payment_strict_send` Failures

| Code | Meaning | Recovery |
|------|---------|----------|
| `op_no_destination` | Recipient account not found | Create recipient with friendbot (testnet) or ask them to initialize |
| `op_no_trust` | Recipient cannot receive destAsset | Ask recipient to establish a trustline to `destAsset` |
| `op_cross_self` | Path loops back to sender | Use longer paths via `/dex/price` or `/dex/arbitrage` |
| `op_underfunded` | Insufficient `sendAsset` balance | Verify source account has sufficient balance + fees |
| `op_line_full` | Recipient's trustline limit exceeded | Ask recipient to increase their limit for `destAsset` |
| `op_insufficient_limit` | Exchange limit exceeded | Reduce `destAmount` or try again later |

### `path_payment_strict_receive` Failures

| Code | Meaning | Recovery |
|------|---------|----------|
| `op_no_destination` | Recipient account not found | Create recipient account first |
| `op_no_trust` | Recipient cannot receive destAsset | Ask recipient to establish a trustline |
| `op_underfunded` | No path exists within `sendMax` | Increase `sendMax` to allow for worse rates |
| `op_no_line` | Sender lacks a trustline to intermediate asset | Establish trustline to the intermediate asset |
| `op_line_full` | Intermediate step would exceed trustline limit | Use a different path or higher limit |

---

## Practical Tips

1. **Query Current Rates Before Submitting**
   - Use `/dex/price/:sellAsset/:buyAsset?amount=X` to fetch real-time rates
   - Calculate conservative slippage limits (typically 1–5%) based on your tolerance
   - Recheck rates immediately before submission if more than a few seconds have passed

2. **Prefer Strict-Send for Fixed Budgets**
   - You know exactly what you're sending
   - Use `destMin` to enforce a floor on received amount

3. **Prefer Strict-Receive for Fixed Obligations**
   - Recipient's amount is guaranteed
   - Use `sendMax` to cap your outlay

4. **Test on Testnet First**
   - Use `/utils/friendbot/:accountId` to fund test accounts
   - Verify your slippage tolerance and payment logic before mainnet

5. **Monitor for Reversions**
   - Even if a transaction is included in a ledger, failed operations (bad path, insufficient balance, etc.) cause the entire transaction to fail
   - Always check the `result_code` in the transaction result, not just HTTP status

---

## See Also

- [DEX Endpoints](/dex/price) — Query live prices and spreads
- [SEP-10 Validation](/sep10/validate) — Validate authentication challenges
- [Stellar SDK Documentation](https://developers.stellar.org/docs/learn/fundamentals/transactions)
