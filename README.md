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
2. **Consumer challenges a release** (`challenge`, payable stake): old docs
   URL, new docs URL, release version. Major releases are exempt by design.
3. **Validators adjudicate**: the contract fetches *both* documents itself
   (`gl.nondet.web.render`) and LLM validators classify the change against a
   breaking-change definition frozen in the contract — field removed/renamed,
   type changed, endpoint removed, auth scheme changed, required parameter
   added. Leader and validators must agree on the classification token
   (custom equivalence via `gl.vm.run_nondet_unsafe`).
4. **Settlement is automatic**:
   - `BREAKING` in a non-major release → the bond is slashed and the
     challenger is paid stake + slash.
   - `ADDITIVE` / `DEPRECATION_ONLY` / `DOCS_ONLY` → the challenge fails and
     the stake is forfeited into the bond (anti-spam).
5. **Provider closes** (`close_bond`) after the lock and withdraws what remains.

Other agents/contracts can read `get_bond(id)` before subscribing to an API:
the bond is a composable, on-chain measure of a provider's skin in the game.
This is compensation for a broken versioning promise — not uptime/SLA
monitoring and not a changelog notifier.

## Live deployment (GenLayer Studio testnet, chain 61999)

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
`~/.local/share/open-math/my-agent.key`; adjust the path to your own key file.
Never commit a key.

## Files

- `contracts/semver_bond.py` — the Intelligent Contract
- `fixtures/` — public WeatherKit API docs used in the live demo
  (v1.2.0 baseline, v1.3.0 additive, v1.4.0 breaking)
- `index.html` — static dashboard that reads the contract live via Studio RPC
- `deploy.mjs`, `demo.mjs` — deploy + end-to-end demo scripts

Built with Muse Spark / Muse as AI assistant.
