# SemVer Bond

**API providers put GEN behind their versioning promise. Consumers get paid when the promise breaks.**

Every API consumer has been burned by a "minor" release that renamed a field,
removed an endpoint, or changed auth. SemVer Bond makes the promise
enforceable: a provider locks a GEN bond in an Intelligent Contract on
GenLayer behind a written promise — *no breaking changes in minor or patch
releases* — and anyone can challenge a release against the public docs.

## How it works

1. **Provider opens a bond** (`open_bond`, payable): API name, the promise,
   slash percentage (bps), current major version, lock duration. The GEN is
   held by the contract; the provider cannot withdraw until the lock expires.
2. **Provider registers authenticated release records** (`register_release`,
   provider-only, immutable per version): version + docs snapshot URL +
   sha256 of the snapshot, for the bonded API.
3. **Consumer challenges a release** (`challenge`, payable stake): old/new
   versions and docs URLs. Before any classification, both snapshots and
   the target version must match the provider's registered records —
   unrelated or unregistered docs revert with no slash and no payout.
   Major releases are exempt by design.
4. **Validators adjudicate**: the contract fetches *both* documents itself
   (`gl.nondet.web.render`) and LLM validators classify the change against a
   breaking-change definition frozen in the contract — field removed/renamed,
   type changed, endpoint removed, auth scheme changed, required parameter
   added. Leader and validators must agree on the classification token
   (custom equivalence via `gl.vm.run_nondet_unsafe`).
5. **Settlement is automatic**:
   - `BREAKING` in a non-major release → the bond is slashed and the
     challenger is paid stake + slash.
   - `ADDITIVE` / `DEPRECATION_ONLY` / `DOCS_ONLY` → the challenge fails and
     the stake is forfeited into the bond (anti-spam).
6. **Provider closes** (`close_bond`) after the lock and withdraws what remains.

Other agents/contracts can read `get_bond(id)` before subscribing to an API:
the bond is a composable, on-chain measure of a provider's skin in the game.
This is compensation for a broken versioning promise — not uptime/SLA
monitoring and not a changelog notifier.

## Live deployment (GenLayer Studio testnet, chain 61999)

### v3 — content-hash binding (current)

- Contract: `0x436582CDBaeF2968899FA5cf7aE37d4ca2405317`
- Explorer: https://explorer-studio.genlayer.com/address/0x436582CDBaeF2968899FA5cf7aE37d4ca2405317
- Deploy: `0x9c2cfd97c6a3aeb2927673832cabc9a5fc9123d881f666233f9d47cc98994122` (deployed code verified byte-identical to `contracts/semver_bond.py`)

v2 only string-matched the challenger URLs against the registered records:
a URL is only an address, and the document behind it can change after
registration (the demo URLs are branch-tracking `raw.githubusercontent.com`
links, mutable on every push to `main`). A challenger could submit the
matching versions and URLs while the URLs served different, unregistered
content — a BREAKING verdict on that content would slash the bond and pay
the challenger. v3 closes it: before classification, `challenge()` fetches
the RAW bytes of both docs (`gl.nondet.web.get`) and requires
`sha256(raw)` to equal the registered `docs_sha256`. Raw bytes determine
the rendered text, so a matching hash proves the judged document IS the
registered document. Mismatch / unavailable / oversized docs return a
`HASH_MISMATCH` / `DOCS_UNAVAILABLE` token and the challenge reverts
before any state change: no slash, no payout, stake never leaves the
challenger. Registration (sha256 of raw fixture bytes) is unchanged.

| Step | Result | Tx |
|---|---|---|
| Deploy v3 (code verified byte-identical on-chain) | FINALIZED, successful | `0x9c2cfd97c6a3aeb2927673832cabc9a5fc9123d881f666233f9d47cc98994122` |
| Open 0.1 GEN InvoiceHub bond, major 2, 25% slash | bond #0 OPEN | `0x45ba73e808a35334ea42795ef6c29baab012051910e21b97aacdc535eb7c33b3` |
| Register records 2.0.0 / 2.1.0 / 2.2.0 | immutable, provider-only | `0xbed36749bb79696ef5627695d405b68b9978ba883eae84a2e3cfaedc77e478fd`, `0x8c392a400bd5ba2edf72a0ed5b834f5d4c60cb0e71fa5bdb651854eb07dc489d`, `0x3006fedbf0726803be712eadbe36165fdd4bdb95832bae191cae433c15bef834` |
| Unchanged content: bound additive 2.1.0 challenge | ADDITIVE, payout 0, bond 0.11 GEN — hash gate passes | `0xf397921887261780bc5217ad9e9253bad27c6666336d405650882e928b224f49` |
| Attack: 2.1.0 fixture mutated on `main` (served sha changed, breaking-looking content) | reverted at fee estimation, bond intact 0.11 GEN, challenger balance unchanged — no slash, no payout | — (fee-estimation revert) |
| Restored fixture, bound breaking 2.2.0 challenge | BREAKING, payout 0.0375 GEN, bond 0.0825 GEN | `0x68cd2053761d2ff778e34f9d8b17ad573083482873402d559622ff7370a26301` |

Proof script: `prove-v3.mjs` (`MODE=setup|attack|breaking`, `CONTRACT_V3=0x...`).
The mutation/restore of the 2.1.0 fixture is in git history (commits
`8e807a3` and `715a632`) — the attack deliberately used the live mutable-URL
property the steward flagged.

### v2 — authenticated release binding (superseded)

- Contract: `0xD8AbF772CF53DA7735941F8C448c7e3EDBF16eE0`
- Explorer: https://explorer-studio.genlayer.com/address/0xD8AbF772CF53DA7735941F8C448c7e3EDBF16eE0
- Deploy: `0x14db49d66c9f30e1b346148c9ba4726b662b0067bfcfda4acab8acc5806d6fd7`

v1 let a challenger point at any docs: correctly-classified BREAKING docs
from an unrelated API could slash a compliant provider's bond (reproduced
live, tx `0xd64e784e01006111f9ea58f47699ecd935703a6e9906e336af3686fe1bbaf795`).
v2 requires both snapshots and the target version to match provider-registered
release records before classification; unbound challenges revert.

| Step | Result | Tx |
|---|---|---|
| Open 0.1 GEN InvoiceHub bond, major 2, 25% slash | bond #0 OPEN | `0xf3b6cdae531dbc929c813ae3ad195780e869b08bab352bdde4ae9e8337431d43` |
| Register records 2.0.0 / 2.1.0 / 2.2.0 | immutable, provider-only | `0x356e36b22eca39fbaba3e9fcde11ff3c00dee7336d0579a61d455fb5b1612fc2`, `0xe48cf1c51d42ab57ab6e17e80fbe76e73ac92d361695252aa19a4c48b44ab053`, `0x63e1eb5b19538f85710a2da43708e675ec583442a63eaf72408e889a15df8438` |
| Attack: unrelated WeatherKit breaking docs, major 2 | reverted before classification, bond intact 0.1 GEN, challenger unchanged | — (fee-estimation revert) |
| Bound additive 2.1.0 challenge | ADDITIVE, payout 0, no false slash, bond 0.11 GEN | `0x96cf7f8da5e5095635deacb5560c6e261eadfba1a1123269e43a97fe046332d2` |
| Bound breaking 2.2.0 challenge | BREAKING, payout 0.0375 GEN, bond 0.0825 GEN | `0xb17ce0dc58905b1591f2b996e0309a2d8db9e7adee25a89dc1428630fd704d85` |

### v1 (superseded)

- Contract: `0x1bef21A35ECb8dA3770A5730a6a49920Ae53FB65`
- Explorer: https://explorer-studio.genlayer.com/address/0x1bef21A35ECb8dA3770A5730a6a49920Ae53FB65
- Dashboard: https://duniakinky.github.io/semver-bond-genlayer/

Demo transactions (provider and challenger are separate wallets; the API docs
are public fixtures in [`fixtures/`](fixtures/) so the demo is reproducible):

| Step | Result | Tx |
|---|---|---|
| Deploy | FINALIZED, successful | `0xf6d6192c4031b1952094ed797f702f44440e4636c0c11565df2d62316e6f1012` |
| Open 0.1 GEN bond, 25% slash | bond #0 OPEN, 0.1 GEN | `0x220d065494068d71d4422818e353b66e84db61213e98000000c61acdb15f914d` |
| Challenge v1.3.0, 0.01 GEN stake | ADDITIVE, payout 0, stake forfeited, bond 0.11 GEN | `0x29ddbaf072cce4e207b3625ab50085b972e48afca109415bdd1dae14b58eaa1e` |
| Challenge v1.4.0, 0.01 GEN stake | BREAKING, payout 0.0375 GEN (stake + 25% slash), bond 0.0825 GEN | `0x0961e9ddff4c606e829ec3a2d33721c8e51507727a9c3559d20ea6a27c92cf88` |
| Close bond after lock | CLOSED, 0.0825 GEN remainder withdrawn | `0x836f7b218c0fa1d4bbfd9a896f89f2fa2725dc09eb00832f8a7d41a969752342` |

## Run it yourself

```bash
npm install
node deploy.mjs                 # deploy contracts/semver_bond.py
CONTRACT=0x... node demo.mjs    # full bond/challenge/settle demo
```

`deploy.mjs`/`demo.mjs` read the deployer key from
`~/workspace/genlayer-portal/agent_wallet_key`; adjust the path to your own
key file. Never commit a key.

## Files

- `contracts/semver_bond.py` — the Intelligent Contract
- `fixtures/` — public WeatherKit API docs used in the live demo
  (v1.2.0 baseline, v1.3.0 additive, v1.4.0 breaking)
- `index.html` — static dashboard that reads the contract live via Studio RPC
- `deploy.mjs`, `demo.mjs` — deploy + end-to-end demo scripts
- `prove-v3.mjs` — v3 live proof (setup / attack / breaking modes)
- `steward-fix.mjs` — v2 live proof (authenticated release binding)

Built with Muse Spark / Muse as AI assistant.
