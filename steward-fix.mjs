// Steward fix proof 2026-12-15: deploy v2 (authenticated release binding),
// open InvoiceHub bond, register releases, then:
//  2) unrelated WeatherKit breaking docs, major 2 <= stored major 2 -> REVERT
//  3) correct minor 2.1.0 additive, bound -> ADDITIVE, no false slash
//  4) bound breaking 2.2.0 -> BREAKING, slash paid
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createAccount, createClient, isSuccessful } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';

const GEN = 10n ** 18n;
const RAW = 'https://raw.githubusercontent.com/Duniakinky/semver-bond-genlayer/main/fixtures';
const RPC = 'https://studio.genlayer.com/api';
const sha = f => createHash('sha256').update(readFileSync(new URL('./fixtures/' + f, import.meta.url))).digest('hex');

const providerKey = readFileSync(process.env.HOME + '/workspace/genlayer-portal/agent_wallet_key', 'utf8').trim();
const provider = createAccount(providerKey.startsWith('0x') ? providerKey : '0x' + providerKey);
const providerClient = createClient({ chain: studionet, account: provider });
const challenger = createAccount(readFileSync(new URL('./.challenger.key', import.meta.url), 'utf8').trim());
const challengerClient = createClient({ chain: studionet, account: challenger });
console.log('provider:', provider.address, 'challenger:', challenger.address);

async function balance(addr) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [addr, 'latest'] }) });
  return BigInt((await r.json()).result);
}
let ADDRESS;
async function write(client, functionName, args, value = 0n) {
  const estimate = await client.estimateTransactionFeesForWrite({ address: ADDRESS, functionName, args, value });
  const txId = await client.writeContract({ address: ADDRESS, functionName, args, value,
    fees: { distribution: estimate.distribution, feeValue: estimate.feeValue } });
  console.log(functionName, 'tx:', txId);
  let tx;
  for (let i = 0; i < 100; i++) {
    tx = await client.getTransaction({ hash: txId });
    if (tx.statusName === 'FINALIZED') break;
    await new Promise(r => setTimeout(r, 15000));
  }
  console.log(functionName, 'status:', tx.statusName, 'exec:', tx.txExecutionResultName, 'successful:', isSuccessful(tx));
  if (!isSuccessful(tx)) throw new Error(functionName + ' failed');
  return txId;
}
async function read(functionName, args = []) {
  const v = await providerClient.readContract({ address: ADDRESS, functionName, args });
  console.log(functionName, '=>', String(v)); return v;
}

// Deploy v2 (or resume with CONTRACT_V2 env)
if (process.env.CONTRACT_V2) { ADDRESS = process.env.CONTRACT_V2; console.log('CONTRACT_V2', ADDRESS); }
else {
const code = new Uint8Array(readFileSync(new URL('./contracts/semver_bond.py', import.meta.url)));
const est = await providerClient.estimateTransactionFees();
const deployTx = await providerClient.deployContract({ code, args: [],
  fees: { distribution: est.distribution, feeValue: est.feeValue } });
console.log('deploy tx:', deployTx);
const dtx = await providerClient.waitForFinalization({ hash: deployTx });
ADDRESS = dtx.txDataDecoded?.contractAddress ?? dtx.recipient;
console.log('deploy status:', dtx.statusName, 'successful:', isSuccessful(dtx));
console.log('CONTRACT_V2', ADDRESS);
}
// Fund challenger if low
if (await balance(challenger.address) < GEN / 10n) {
  const f = await providerClient.transfer({ to: challenger.address, value: GEN / 5n });
  console.log('fund challenger:', f.transactionHash ?? f.hash);
  await new Promise(r => setTimeout(r, 20000));
}

// 1) Bond + authenticated records
await write(providerClient, 'open_bond', ['InvoiceHub API',
  'No breaking changes in minor or patch releases; breaking changes only in a new major version.',
  2500n, 2n, 86400n], GEN / 10n);
for (const [ver, file] of [['2.0.0', 'invoicehub-api-v2-0.md'],
                           ['2.1.0', 'invoicehub-api-v2-1-additive.md'],
                           ['2.2.0', 'invoicehub-api-v2-2-breaking.md']]) {
  await write(providerClient, 'register_release', [0n, ver, `${RAW}/${file}`, sha(file)]);
  await read('get_release_record', [0n, ver]);
}
await read('get_bond', [0n]);
console.log('challenger_wei_before_attack:', (await balance(challenger.address)).toString());

// 2) Steward attack: unrelated WeatherKit breaking docs, major 2 <= stored 2.
// Expect revert at fee estimation (binding check before classification).
try {
  await write(challengerClient, 'challenge', [0n, '1.2.0', `${RAW}/weatherkit-api-v1.md`,
    '2.1.0', `${RAW}/weatherkit-api-v1-4-breaking.md`, 2n], GEN / 100n);
  console.log('ATTACK_UNEXPECTEDLY_SUCCEEDED');
} catch (e) {
  console.log('ATTACK_REVERTED:', String(e.message || e).slice(0, 500));
}
await read('get_bond', [0n]);
console.log('challenger_wei_after_attack:', (await balance(challenger.address)).toString());

// 3) Correct minor, bound: 2.0.0 -> 2.1.0 additive
await write(challengerClient, 'challenge', [0n, '2.0.0', `${RAW}/invoicehub-api-v2-0.md`,
  '2.1.0', `${RAW}/invoicehub-api-v2-1-additive.md`, 2n], GEN / 100n);
await read('get_latest_challenge'); await read('get_bond', [0n]);

// 4) Bound breaking: 2.0.0 -> 2.2.0
await write(challengerClient, 'challenge', [0n, '2.0.0', `${RAW}/invoicehub-api-v2-0.md`,
  '2.2.0', `${RAW}/invoicehub-api-v2-2-breaking.md`, 2n], GEN / 100n);
await read('get_latest_challenge'); await read('get_bond', [0n]);
console.log('provider_wei_end:', (await balance(provider.address)).toString());
console.log('challenger_wei_end:', (await balance(challenger.address)).toString());
