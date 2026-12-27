/**
 * transaction-search-demo.ts — TypeScript counterpart of examples/transaction-search-demo.js
 *
 * Demonstrates GET /account/:id/transactions/search using the SDK response types.
 *
 * Usage:
 *   npx tsx examples/ts/transaction-search-demo.ts <ACCOUNT_ID> <MEMO> [MEMO_TYPE]
 *
 * Examples:
 *   npx tsx examples/ts/transaction-search-demo.ts GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7 invoice-123
 */

import axios from "axios";
import type { ApiError, StellarPublicKey, TransactionRecord, TransactionSearchParams } from "../../types";

interface SearchTransactionRecord extends TransactionRecord {
    feeSummary: {
        chargedInXLM: string;
        chargedInStroops: string;
        perOperationInXLM: string;
    };
}

interface TransactionSearchSuccess {
    success: true;
    data: SearchTransactionRecord[];
    meta: {
        count: number;
        limit: number;
        order: 'asc' | 'desc';
        searchQuery: { memo: string; memoType: string };
        nextCursor: string | null;
        hasMore: boolean;
    };
}

type TransactionSearchApiResponse = TransactionSearchSuccess | ApiError;

const API_BASE_URL = process.env.API_URL || "http://localhost:3000";

async function searchTransactionsByMemo(
    accountId: StellarPublicKey,
    memo: string,
    memoType: TransactionSearchParams["memo_type"] | null = null
): Promise<void> {
    try {
        console.log(`\n🔍 Searching transactions for account: ${accountId}`);
        console.log(`📝 Memo: "${memo}"`);
        if (memoType) {
            console.log(`🏷️  Memo Type: ${memoType}`);
        }
        console.log();

        const params: TransactionSearchParams = { memo };
        if (memoType) {
            params.memo_type = memoType;
        }

        const response = await axios.get<TransactionSearchApiResponse>(
            `${API_BASE_URL}/account/${accountId}/transactions/search`,
            { params }
        );

        if (!response.data.success) {
            console.error('❌ Error:', response.data.error);
            return;
        }

        const transactions = response.data.data;
        const meta = response.data.meta;

        console.log(`📊 Found ${meta.count} matching transaction(s)\n`);

        if (transactions.length === 0) {
            console.log('ℹ️  No transactions found matching the search criteria.');
            return;
        }

        transactions.forEach((tx, index) => {
            console.log(`\n${'='.repeat(80)}`);
            console.log(`Transaction #${index + 1}`);
            console.log(`${'='.repeat(80)}`);
            console.log(`Hash: ${tx.hash}`);
            console.log(`Ledger: ${tx.ledger}`);
            console.log(`Created: ${tx.createdAt}`);
            console.log(`Source Account: ${tx.sourceAccount}`);

            console.log(`\n💰 Fee:`);
            console.log(`   Charged: ${tx.feeSummary.chargedInXLM} XLM (${tx.feeSummary.chargedInStroops} stroops)`);
            console.log(`   Per Operation: ${tx.feeSummary.perOperationInXLM} XLM`);

            console.log(`\n📝 Memo:`);
            console.log(`   Type: ${tx.memoType}`);
            console.log(`   Value: ${tx.memo || '(none)'}`);

            console.log(`\n📈 Details:`);
            console.log(`   Operations: ${tx.operationCount}`);
            console.log(`   Successful: ${tx.successful ? '✅ Yes' : '❌ No'}`);
            console.log(`   Fee Account: ${tx.fee.account}`);
        });

        console.log(`\n${'='.repeat(80)}\n`);

        if (meta.hasMore) {
            console.log(`📄 More results available. Use cursor: ${meta.nextCursor}`);
            console.log(`   To fetch next page, add: &cursor=${meta.nextCursor}\n`);
        }

        console.log(`📋 Search Summary:`);
        console.log(`   Query: "${meta.searchQuery.memo}"`);
        console.log(`   Memo Type Filter: ${meta.searchQuery.memoType}`);
        console.log(`   Results: ${meta.count} of ${meta.limit} max`);
        console.log(`   Order: ${meta.order}`);
        console.log();

    } catch (error) {
        if (axios.isAxiosError(error)) {
            if (error.response) {
                const body = error.response.data as ApiError;
                console.error('❌ API Error:', body.error);
                if (body.error.message) {
                    console.error('   Message:', body.error.message);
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

const accountId = process.argv[2];
const memo = process.argv[3];
const rawMemoType = process.argv[4];
const memoType = (rawMemoType || null) as TransactionSearchParams["memo_type"] | null;

if (!accountId || !memo) {
    console.error('❌ Error: Please provide account ID and memo value');
    console.log('\nUsage:');
    console.log('  npx tsx examples/ts/transaction-search-demo.ts <ACCOUNT_ID> <MEMO> [MEMO_TYPE]');
    console.log('\nExamples:');
    console.log('  npx tsx examples/ts/transaction-search-demo.ts GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7 invoice-123');
    console.log('  npx tsx examples/ts/transaction-search-demo.ts GAAZI4... 12345 id');
    console.log('  npx tsx examples/ts/transaction-search-demo.ts GAAZI4... "payment ref" text');
    console.log('\nValid memo types: text, id, hash, return');
    process.exit(1);
}

if (memoType && !['text', 'id', 'hash', 'return'].includes(memoType)) {
    console.error(`❌ Error: Invalid memo type "${memoType}"`);
    console.log('Valid memo types: text, id, hash, return');
    process.exit(1);
}

searchTransactionsByMemo(accountId, memo, memoType);
