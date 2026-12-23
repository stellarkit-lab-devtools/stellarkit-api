/**
 * spread-calculator-demo.ts — TypeScript counterpart of examples/spread-calculator-demo.js
 *
 * Demonstrates GET /dex/spread/:sellAsset/:buyAsset using the SDK response types.
 *
 * Usage:
 *   npx tsx examples/ts/spread-calculator-demo.ts <SELL_ASSET> <BUY_ASSET>
 *
 * Examples:
 *   npx tsx examples/ts/spread-calculator-demo.ts XLM:native USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
 */

import axios from "axios";
import type { ApiError, SpreadResponse } from "../../types";

type SpreadApiResponse = SpreadResponse | ApiError;
type Liquidity = SpreadResponse["data"]["liquidity"];

const API_BASE_URL = process.env.API_URL || "http://localhost:3000";

async function calculateSpread(sellAsset: string, buyAsset: string): Promise<void> {
    try {
        console.log(`\n📊 Calculating spread for trading pair:`);
        console.log(`   Sell: ${sellAsset}`);
        console.log(`   Buy:  ${buyAsset}`);
        console.log();

        const response = await axios.get<SpreadApiResponse>(
            `${API_BASE_URL}/dex/spread/${sellAsset}/${buyAsset}`
        );

        if (!response.data.success) {
            console.error('❌ Error:', response.data.error);
            return;
        }

        const data = response.data.data;

        console.log(`${'='.repeat(80)}`);
        console.log(`SPREAD ANALYSIS`);
        console.log(`${'='.repeat(80)}`);

        if (data.bestBid) {
            console.log(`\n💰 Best Bid (Highest Buy Order):`);
            console.log(`   Price:  ${data.bestBid.price}`);
            console.log(`   Amount: ${data.bestBid.amount}`);
        } else {
            console.log(`\n💰 Best Bid: None`);
        }

        if (data.bestAsk) {
            console.log(`\n💵 Best Ask (Lowest Sell Order):`);
            console.log(`   Price:  ${data.bestAsk.price}`);
            console.log(`   Amount: ${data.bestAsk.amount}`);
        } else {
            console.log(`\n💵 Best Ask: None`);
        }

        console.log(`\n📏 Spread:`);
        if (data.spreadAbsolute) {
            console.log(`   Absolute: ${data.spreadAbsolute}`);
            console.log(`   Percent:  ${data.spreadPercent}%`);
        } else {
            console.log(`   Not available (need both bid and ask)`);
        }

        if (data.midPrice) {
            console.log(`\n🎯 Mid Price: ${data.midPrice}`);
        }

        console.log(`\n💧 Liquidity: ${data.liquidity.toUpperCase()}`);

        const liquidityEmoji: Record<Liquidity, string> = {
            high: '🟢',
            medium: '🟡',
            low: '🔴'
        };

        console.log(`   ${liquidityEmoji[data.liquidity]} ${getLiquidityDescription(data.liquidity)}`);

        console.log(`\n📚 Order Book Depth:`);
        console.log(`   Bids:            ${data.orderBookDepth.bids} orders`);
        console.log(`   Asks:            ${data.orderBookDepth.asks} orders`);
        console.log(`   Total Bid Vol:   ${data.orderBookDepth.totalBidVolume}`);
        console.log(`   Total Ask Vol:   ${data.orderBookDepth.totalAskVolume}`);
        console.log(`   Total Volume:    ${data.orderBookDepth.totalVolume}`);

        console.log(`\n💡 Trading Insights:`);

        if (data.bestBid && data.bestAsk && data.spreadPercent) {
            const spreadPercent = parseFloat(data.spreadPercent);

            if (spreadPercent < 0.5) {
                console.log(`   ✅ Tight spread (${data.spreadPercent}%) - Good for trading`);
            } else if (spreadPercent < 2) {
                console.log(`   ⚠️  Moderate spread (${data.spreadPercent}%) - Acceptable for most trades`);
            } else {
                console.log(`   ❌ Wide spread (${data.spreadPercent}%) - Consider limit orders`);
            }
        }

        if (data.liquidity === 'high') {
            console.log(`   ✅ High liquidity - Large orders can be filled easily`);
        } else if (data.liquidity === 'medium') {
            console.log(`   ⚠️  Medium liquidity - Moderate-sized orders supported`);
        } else {
            console.log(`   ❌ Low liquidity - Large orders may impact price significantly`);
        }

        console.log(`\n${'='.repeat(80)}\n`);

    } catch (error) {
        if (axios.isAxiosError(error)) {
            if (error.response) {
                const body = error.response.data as ApiError;
                if (error.response.status === 404) {
                    console.error('❌ No order book exists for this trading pair');
                    console.error('   This pair may not be actively traded on the Stellar DEX');
                } else if (error.response.status === 400) {
                    console.error('❌ Invalid asset format:', body.error.message);
                    console.error('\n   Asset format should be: CODE:ISSUER');
                    console.error('   Examples:');
                    console.error('     - XLM:native');
                    console.error('     - USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN');
                } else {
                    console.error('❌ API Error:', body.error);
                }
            } else if (error.request) {
                console.error('❌ Network Error: Could not reach the API');
                console.error('   Make sure the API is running at:', API_BASE_URL);
            } else {
                console.error('❌ Error:', error.message);
            }
        } else {
            console.error('❌ Error:', error instanceof Error ? error.message : String(error));
        }
    }
}

function getLiquidityDescription(liquidity: Liquidity): string {
    const descriptions: Record<Liquidity, string> = {
        high: 'Excellent market depth (≥10,000 total volume)',
        medium: 'Moderate market depth (≥1,000 total volume)',
        low: 'Limited market depth (<1,000 total volume)'
    };
    return descriptions[liquidity] || 'Unknown';
}

const sellAsset = process.argv[2];
const buyAsset = process.argv[3];

if (!sellAsset || !buyAsset) {
    console.error('❌ Error: Please provide both sell and buy assets');
    console.log('\nUsage:');
    console.log('  npx tsx examples/ts/spread-calculator-demo.ts <SELL_ASSET> <BUY_ASSET>');
    console.log('\nAsset Format: CODE:ISSUER');
    console.log('\nExamples:');
    console.log('  npx tsx examples/ts/spread-calculator-demo.ts XLM:native USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN');
    console.log('  npx tsx examples/ts/spread-calculator-demo.ts USDC:GA5Z... EURC:GB...');
    process.exit(1);
}

const validateAssetFormat = (asset: string): void => {
    if (!asset.includes(':')) {
        console.error(`❌ Invalid asset format: "${asset}"`);
        console.error('   Expected format: CODE:ISSUER (e.g., XLM:native)');
        process.exit(1);
    }
};

validateAssetFormat(sellAsset);
validateAssetFormat(buyAsset);

calculateSpread(sellAsset, buyAsset);
