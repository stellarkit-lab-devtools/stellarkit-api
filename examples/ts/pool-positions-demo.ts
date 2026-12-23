/**
 * pool-positions-demo.ts — TypeScript counterpart of examples/pool-positions-demo.js
 *
 * Demonstrates GET /account/:id/pool-positions using the SDK response types.
 *
 * Usage:
 *   npx tsx examples/ts/pool-positions-demo.ts <ACCOUNT_ID>
 *
 * Example:
 *   npx tsx examples/ts/pool-positions-demo.ts GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7
 */

import axios from "axios";
import type { ApiError, PoolPositionsResponse, StellarPublicKey } from "../../types";

type PoolPositionsApiResponse = PoolPositionsResponse | ApiError;

const API_BASE_URL = process.env.API_URL || "http://localhost:3000";

async function getPoolPositions(accountId: StellarPublicKey): Promise<void> {
    try {
        console.log(`\n🔍 Fetching pool positions for account: ${accountId}\n`);

        const response = await axios.get<PoolPositionsApiResponse>(
            `${API_BASE_URL}/account/${accountId}/pool-positions`
        );

        if (!response.data.success) {
            console.error('❌ Error:', response.data.error);
            return;
        }

        const positions = response.data.data;
        const meta = response.data.meta;

        console.log(`📊 Found ${meta.count} liquidity pool position(s)\n`);

        if (positions.length === 0) {
            console.log('ℹ️  This account has no liquidity pool positions.');
            return;
        }

        positions.forEach((position, index) => {
            console.log(`\n${'='.repeat(80)}`);
            console.log(`Position #${index + 1}`);
            console.log(`${'='.repeat(80)}`);
            console.log(`Pool ID: ${position.poolId}`);
            console.log(`\n💰 Your Position:`);
            console.log(`   Shares: ${position.shares}`);
            console.log(`   Share %: ${position.sharePercent}%`);
            console.log(`   Total Pool Shares: ${position.totalPoolShares}`);

            console.log(`\n🏦 Reserve A:`);
            console.log(`   Asset: ${position.reserveA.asset}`);
            console.log(`   Your Amount: ${position.reserveA.equivalentAmount}`);
            console.log(`   Total Pool Amount: ${position.reserveA.totalAmount}`);

            console.log(`\n🏦 Reserve B:`);
            console.log(`   Asset: ${position.reserveB.asset}`);
            console.log(`   Your Amount: ${position.reserveB.equivalentAmount}`);
            console.log(`   Total Pool Amount: ${position.reserveB.totalAmount}`);

            console.log(`\n📈 Pool Stats:`);
            console.log(`   Fee: ${position.feeBp} basis points (${(position.feeBp / 100).toFixed(2)}%)`);
            console.log(`   Total Trustlines: ${position.totalTrustlines}`);
            console.log(`   Last Modified Ledger: ${position.lastModifiedLedger}`);

            const totalValueInReserveA = parseFloat(position.reserveA.equivalentAmount);
            const totalValueInReserveB = parseFloat(position.reserveB.equivalentAmount);

            console.log(`\n💵 Position Value:`);
            console.log(`   ${totalValueInReserveA.toFixed(7)} ${position.reserveA.asset.split(':')[0] || 'XLM'}`);
            console.log(`   + ${totalValueInReserveB.toFixed(7)} ${position.reserveB.asset.split(':')[0] || 'XLM'}`);
        });

        console.log(`\n${'='.repeat(80)}\n`);

    } catch (error) {
        if (axios.isAxiosError(error)) {
            if (error.response) {
                const data = error.response.data as ApiError;
                console.error('❌ API Error:', data.error);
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

const accountId = process.argv[2];

if (!accountId) {
    console.error('❌ Error: Please provide a Stellar account ID');
    console.log('\nUsage:');
    console.log('  npx tsx examples/ts/pool-positions-demo.ts <ACCOUNT_ID>');
    console.log('\nExample:');
    console.log('  npx tsx examples/ts/pool-positions-demo.ts GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7');
    process.exit(1);
}

getPoolPositions(accountId);
