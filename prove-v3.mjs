// SemVer Bond v3 live proof (steward fix 2, 2026-12-20):
// Content-hash binding: challenge() must revert when a registered URL serves
// different content than the registered docs_sha256, and classify normally
// when the content is unchanged.
// Modes (CONTRACT_V3=0x... required except setup, which deploys):
//   setup    — deploy v3, open bond, register releases, additive challenge
//              (2.0.0 -> 2.1.0, expect ADDITIVE, no slash)
//   attack   — challenge 2.0.0 -> 2.1.0 while the registered URL serves
//              MUTATED content; expect REVERT and bond unchanged
//   breaking — challenge 2.0.0 -> 2.2.0 on restored content;
//              expect BREAKING, slash paid
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createAccount, createClient, isSuccessful } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';

const GEN = 10n ** 18n;
const RAW = 'https://raw.githubusercontent.com/Duniakinky/semver-bond-genlayer/main/fixtures';
const RPC = 'https://studio.genlayer.com/api';
const MODE = process.env.MODE || 'setup';
const sha = f => createHash('sha256').update(readFileSync(new URL('./fixtures/' + f, import.meta.url))).digest('hex');

const providerKey = readFileSync(process.env.HOME + '/workspace/genlayer-portal/agent_wallet_key', 'utf8').trim();
const provider = createAccount(providerKey.startsWith('0x') ? providerKey : '0x' + providerKey);
const providerClient = createClient({ chain: studionet, account: provider });
const challenger = createAccount(readFileSync(new URL('./.challenger.key', import.meta.url), 'utf8').trim());
const challengerClient = createClient({ chain: studionet, account: challenger });
console.log('mode:', MODE, 'provider:', provider.address, 'challenger:', challenger.address);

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
  for (let i = 0; i < 200; i++) {
    tx = await client.getTransaction({ hash: txId });
    if (tx.statusName === 'FINALIZED') break;
    await new Promise(r => setTimeout(r, 15000));
  }
  console.log(functionName, 'status:', tx.statusName, 'exec:', tx.txExecutionResultName, 'successful:', isSuccessful(tx));
  if (!isSuccessful(tx)) throw new Error(functionName + ' failed: ' + tx.statusName + '/' + tx.txExecutionResultName);
  return txId;
}
async function read(functionName, args = []) {
  const v = await providerClient.readContract({ address: ADDRESS, functionName, args });
  console.log(functionName, '=>', String(v)); return v;
}
function parseBond(s) {
  const amount = s.match(/amount_wei: (\d+)/)?.[1];
  const challenges = s.match(/challenges: (\d+)/)?.[1];
  const breaches = s.match(/breaches: (\d+)/)?.[1];
  return { amount, challenges, breaches };
}
async function getBond() {
  const s = String(await read('get_bond', [0n]));
  return parseBond(s);
}

if (process.env.CONTRACT_V3) { ADDRESS = process.env.CONTRACT_V3; console.log('CONTRACT_V3', ADDRESS); }
else {
  const code = new Uint8Array(readFileSync(new URL('./contracts/semver_bond.py', import.meta.url)));
  const est = await providerClient.estimateTransactionFees();
  const deployTx = await providerClient.deployContract({ code, args: [],
    fees: { distribution: est.distribution, feeValue: est.feeValue } });
  console.log('deploy tx:', deployTx);
  // Poll for finalization directly: waitForFinalization's default timeout is
  // too short for Studio consensus; the tx may finalize after it gives up.
  let dtx;
  for (let i = 0; i < 200; i++) {
    dtx = await providerClient.getTransaction({ hash: deployTx });
    if (dtx.statusName === 'FINALIZED') break;
    await new Promise(r => setTimeout(r, 15000));
  }
  ADDRESS = dtx.txDataDecoded?.contractAddress ?? dtx.recipient;
  console.log('deploy status:', dtx.statusName, 'successful:', isSuccessful(dtx));
  console.log('CONTRACT_V3', ADDRESS);
  if (!isSuccessful(dtx)) throw new Error('deploy failed');
}

if (MODE === 'setup') {
  if (await balance(challenger.address) < GEN / 10n) {
    const f = await providerClient.transfer({ to: challenger.address, value: GEN / 5n });
    console.log('fund challenger:', f.transactionHash ?? f.hash);
    await new Promise(r => setTimeout(r, 20000));
  }
  await write(providerClient, 'open_bond', ['InvoiceHub API',
    'No breaking changes in minor or patch releases; breaking changes only in a new major version.',
    2500n, 2n, 86400n], GEN / 10n);
  for (const [ver, file] of [['2.0.0', 'invoicehub-api-v2-0.md'],
                             ['2.1.0', 'invoicehub-api-v2-1-additive.md'],
                             ['2.2.0', 'invoicehub-api-v2-2-breaking.md']]) {
    await write(providerClient, 'register_release', [0n, ver, `${RAW}/${file}`, sha(file)]);
    await read('get_release_record', [0n, ver]);
  }
  const before = await getBond();
  console.log('bond_before_additive:', JSON.stringify(before));
  // Unchanged content must classify normally: 2.0.0 -> 2.1.0 additive.
  await write(challengerClient, 'challenge', [0n, '2.0.0', `${RAW}/invoicehub-api-v2-0.md`,
    '2.1.0', `${RAW}/invoicehub-api-v2-1-additive.md`, 2n], GEN / 100n);
  await read('get_latest_challenge');
  const after = await getBond();
  console.log('bond_after_additive:', JSON.stringify(after));
  console.log('SETUP_DONE contract:', ADDRESS);
}

if (MODE === 'attack') {
  const before = await getBond();
  const challBefore = await balance(challenger.address);
  console.log('bond_before_attack:', JSON.stringify(before));
  console.log('challenger_wei_before_attack:', challBefore.toString());
  let reverted = false;
  try {
    await write(challengerClient, 'challenge', [0n, '2.0.0', `${RAW}/invoicehub-api-v2-0.md`,
      '2.1.0', `${RAW}/invoicehub-api-v2-1-additive.md`, 2n], GEN / 100n);
    console.log('ATTACK_UNEXPECTEDLY_SUCCEEDED');
  } catch (e) {
    reverted = true;
    console.log('ATTACK_REVERTED:', String(e.message || e).slice(0, 500));
  }
  const after = await getBond();
  const challAfter = await balance(challenger.address);
  console.log('bond_after_attack:', JSON.stringify(after));
  console.log('challenger_wei_after_attack:', challAfter.toString());
  const unchanged = reverted && before.amount === after.amount && before.challenges === after.challenges && before.breaches === after.breaches;
  console.log(unchanged ? 'ATTACK_PROOF_PASS: reverted, bond unchanged, no slash, no payout' : 'ATTACK_PROOF_FAIL: revert=' + reverted + ' bond changed');
  if (!unchanged) process.exitCode = 1;
}

if (MODE === 'breaking') {
  const before = await getBond();
  console.log('bond_before_breaking:', JSON.stringify(before));
  await write(challengerClient, 'challenge', [0n, '2.0.0', `${RAW}/invoicehub-api-v2-0.md`,
    '2.2.0', `${RAW}/invoicehub-api-v2-2-breaking.md`, 2n], GEN / 100n);
  await read('get_latest_challenge');
  const after = await getBond();
  console.log('bond_after_breaking:', JSON.stringify(after));
  console.log('BREAKING_DONE contract:', ADDRESS);
}
