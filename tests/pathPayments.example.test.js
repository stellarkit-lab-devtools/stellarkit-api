/**
 * Test that the path payments example from docs works as expected.
 * This runs the runnable testnet-safe JavaScript example from docs/path-payments.md
 */

const StellarSdk = require("@stellar/stellar-sdk");

describe("Path Payments Documentation Example", () => {
  it("constructs a strict-send payment transaction", () => {
    // Example from docs: International Transfer with Strict-Send
    const sourceAccountId = "GBUQWP3BOUZX34ULNQG23RQ6F4YUSXHTWEAKO2QHJ2I4VGED6M5D34Z2";
    const friendAccountId = "GBUYUZGUYNQE4ZCVMQKZ7RRPPIHPJGXDZN6TQJJZS6Z4IZA6CSHX2BYU";

    const sourceAccount = new StellarSdk.Account(sourceAccountId, "123");
    const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: StellarSdk.Networks.TESTNET_NETWORK_PASSPHRASE,
    })
      .addOperation(
        StellarSdk.Operation.pathPaymentStrictSend({
          sendAsset: new StellarSdk.Asset("USDC", "GBBD47UZQ2BNSTG5JPVJVYTACSOXLVXHMR57ETFL5FW7THVMZJCQRH36"),
          sendAmount: "50.00",
          destination: friendAccountId,
          destAsset: new StellarSdk.Asset("EUR", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2"),
          destMin: "47.50",
          path: [],
        })
      )
      .setTimeout(300)
      .build();

    expect(transaction).toBeDefined();
    expect(transaction.operations.length).toBe(1);
    expect(transaction.operations[0].type).toBe("pathPaymentStrictSend");
    expect(transaction.operations[0].sendAmount).toBe("50.00");
    expect(transaction.operations[0].destMin).toBe("47.50");
  });

  it("constructs a strict-receive payment transaction", () => {
    // Example from docs: Invoice Payment with Strict-Receive
    const sourceAccountId = "GBUQWP3BOUZX34ULNQG23RQ6F4YUSXHTWEAKO2QHJ2I4VGED6M5D34Z2";
    const vendorAccountId = "GBZYFBXMZAXV5YQFVFXTCUUYICR5OW3GHFZCJ5XYQLQPYLKXLK5ZCXJF";

    const sourceAccount = new StellarSdk.Account(sourceAccountId, "456");
    const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: StellarSdk.Networks.TESTNET_NETWORK_PASSPHRASE,
    })
      .addOperation(
        StellarSdk.Operation.pathPaymentStrictReceive({
          sendAsset: new StellarSdk.Asset("USDC", "GBBD47UZQ2BNSTG5JPVJVYTACSOXLVXHMR57ETFL5FW7THVMZJCQRH36"),
          sendMax: "1100.00",
          destination: vendorAccountId,
          destAsset: new StellarSdk.Asset("EUR", "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2"),
          destAmount: "1000.00",
          path: [],
        })
      )
      .setTimeout(300)
      .build();

    expect(transaction).toBeDefined();
    expect(transaction.operations.length).toBe(1);
    expect(transaction.operations[0].type).toBe("pathPaymentStrictReceive");
    expect(transaction.operations[0].sendMax).toBe("1100.00");
    expect(transaction.operations[0].destAmount).toBe("1000.00");
  });

  it("demonstrates slippage calculation logic", () => {
    // Show the slippage calculation pattern from the docs
    const currentRate = 0.95;  // 1 USDC = 0.95 EUR
    const sendAmount = 50;
    const slippageTolerance = 0.95;  // 5% slippage tolerance

    const minRate = currentRate * slippageTolerance;
    const minEUR = (sendAmount * minRate).toFixed(2);

    expect(parseFloat(minEUR)).toBeCloseTo(45.125, 2);
  });
});
