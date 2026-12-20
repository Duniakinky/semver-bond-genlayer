// Live demo: provider opens a bond, a second wallet challenges an additive
// release (stake forfeited), then a breaking release (bond slashed, payout),
// then the provider closes the bond after the lock expires.
// Usage: CONTRACT=0x... node demo.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createAccount, createClient, isSuccessful } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';
import { generatePrivateKey } from 'viem/accounts';

const ADDRESS = process.env.CONTRACT;
if (!ADDRESS) throw new Error('set CONTRACT=0x...');
const GEN = 10n ** 18n;
const RAW = 'https://raw.githubusercontent.com/Duniakinky/semver-bond-genlayer/main/fixtures';

const providerKey = readFileSync(process.env.HOME + '/workspace/genlayer-portal/agent_wallet_key', 'utf8').trim();
const provider = createAccount(providerKey.startsWith('0x') ? providerKey : '0x' + providerKey);
const providerClient = createClient({ chain: studionet, account: provider });

// Ephemeral challenger wallet, generated locally for the demo, never committed.
const challengerKeyPath = new URL('./.challenger.key', import.meta.url);
let challengerKey;
if (existsSync(challengerKeyPath)) {
  challengerKey = readFileSync(challengerKeyPath, 'utf8').trim();
} else {
  challengerKey = generatePrivateKey();
  writeFileSync(challengerKeyPath, challengerKey, { mode: 0o600 });
}
const challenger = createAccount(challengerKey);
const challengerClient = createClient({ chain: studionet, account: challenger });
console.log('provider:', provider.address);
console.log('challenger:', challenger.address);

async function write(client, functionName, args, value = 0n) {
  const estimate = await client.estimateTransactionFeesForWrite({ address: ADDRESS, functionName, args, value });
  const txId = await client.writeContract({
    address: ADDRESS, functionName, args, value,
    fees: { distribution: estimate.distribution, feeValue: estimate.feeValue },
  });
  console.log(functionName, 'tx:', txId);
  let tx;
  for (let i = 0; i < 80; i++) {
    tx = await client.getTransaction({ hash: txId });
    if (tx.statusName === 'FINALIZED') break;
    await new Promise(r => setTimeout(r, 15000));
  }
  console.log(functionName, 'status:', tx.txExecutionResultName, 'successful:', isSuccessful(tx));
  if (!isSuccessful(tx)) throw new Error(functionName + ' failed');
  return txId;
}

async function read(functionName, args = []) {
  const v = await providerClient.readContract({ address: ADDRESS, functionName, args });
  console.log(functionName, '=>', String(v));
  return v;
}

// Fund challenger for stakes + fees.
const fundTx = await providerClient.transfer({ to: challenger.address, value: GEN / 5n });
console.log('fund challenger tx:', fundTx.transactionHash ?? fundTx.hash ?? JSON.stringify(fundTx).slice(0, 120));

// 1) Provider opens a 0.1 GEN bond, 25% slash, 120s lock.
await write(providerClient, 'open_bond', [
  'WeatherKit API',
  'No breaking changes in minor or patch releases; breaking changes only in a new major version.',
  2500n, 1n, 120n,
], GEN / 10n);
await read('get_bond', [0n]);

// 2) Challenge the additive v1.3.0: expect ADDITIVE, stake forfeited into bond.
await write(challengerClient, 'challenge', [
  0n, `${RAW}/weatherkit-api-v1.md`, `${RAW}/weatherkit-api-v1-3-additive.md`, '1.3.0', 1n,
], GEN / 100n);
await read('get_latest_challenge');
await read('get_bond', [0n]);

// 3) Challenge the breaking v1.4.0: expect BREAKING, stake + 25% slash paid out.
await write(challengerClient, 'challenge', [
  0n, `${RAW}/weatherkit-api-v1.md`, `${RAW}/weatherkit-api-v1-4-breaking.md`, '1.4.0', 1n,
], GEN / 100n);
await read('get_latest_challenge');
await read('get_bond', [0n]);

// 4) Close after lock expiry, provider withdraws the remainder.
await write(providerClient, 'close_bond', [0n]);
await read('get_bond', [0n]);
await read('get_challenge_count');
