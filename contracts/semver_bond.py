# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
from genlayer import *
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib

# SemVer Bond
# -----------
# An API provider locks a GEN bond behind a written semantic-versioning
# promise: "no breaking changes in minor or patch releases". Any consumer
# can challenge a release by staking GEN and pointing at the old and new
# public API docs. The contract fetches BOTH documents itself and a panel
# of LLM validators classifies the change against a breaking-change
# definition frozen in this contract (field removed/renamed, type changed,
# endpoint removed, auth scheme changed, required parameter added).
#
#   BREAKING in a non-major release -> bond is slashed (slash_bps) and the
#       challenger is paid stake + slash. Consumers are compensated, not
#       just notified.
#   ADDITIVE / DEPRECATION_ONLY / DOCS_ONLY -> challenge fails and the
#       challenger's stake is forfeited into the bond (anti-spam).
#
# Authenticated release binding (v2, steward fix): before any classification,
# BOTH snapshots and the target version must match release records the bond's
# provider registered on-chain for that bonded API (register_release, provider
# only, immutable per version: version + docs URL + sha256 of the snapshot).
# A challenge pointing at unrelated docs, an unregistered version, or a URL
# that differs from the registered snapshot reverts before classification:
# no slash, no payout, stake never leaves the challenger. This closes the
# v1 hole where correctly-classified BREAKING docs from a different API could
# slash a compliant provider's bond.
#
# Content-hash binding (v3, steward fix 2): a URL is only an address — the
# document behind it can change after registration (the demo's own URLs are
# branch-tracking raw.githubusercontent.com links, mutable on every push).
# So before classification, classify() fetches the RAW bytes of both docs
# (gl.nondet.web.get) and requires sha256(raw) to equal the registered
# docs_sha256. Raw bytes determine the rendered text, so a matching hash
# proves the judged document IS the registered document. Mismatch (or
# unavailable/oversized docs) returns a HASH_MISMATCH / DOCS_UNAVAILABLE
# token and the challenge reverts in the main body before any state change:
# no slash, no payout, stake never leaves the challenger.
#
# The provider can only withdraw the remaining bond after the lock expires.
# Other contracts/agents can read get_bond() before subscribing to an API:
# the bond is a composable, on-chain measure of a provider's skin in the
# game, adjudicated by subjective consensus over real documents.
#
# Equivalence: leader and validators each fetch both docs and classify.
# They must agree on the classification token; the free-text reason may
# differ, so only the token is compared (custom validator).


@gl.evm.contract_interface
class _Recipient:
    class View:
        pass

    class Write:
        pass


@allow_storage
@dataclass
class Bond:
    provider: Address
    api_name: str
    promise: str
    amount: u256
    slash_bps: u256
    current_major: u256
    lock_until: u64
    status: str  # OPEN | CLOSED
    challenges: u256
    breaches: u256


@allow_storage
@dataclass
class ReleaseRecord:
    bond_id: u256
    version: str
    docs_url: str
    docs_sha256: str


class SemVerBond(gl.Contract):
    bonds: TreeMap[u256, Bond]
    records: TreeMap[str, ReleaseRecord]
    next_id: u256
    challenge_bonds: DynArray[u256]
    challengers: DynArray[Address]
    releases: DynArray[str]
    classifications: DynArray[str]
    reasons: DynArray[str]
    payouts: DynArray[u256]

    def __init__(self):
        self.next_id = u256(0)

    @gl.public.write.payable
    def open_bond(
        self,
        api_name: str,
        promise: str,
        slash_bps: u256,
        current_major: u256,
        lock_seconds: u64,
    ) -> u256:
        amount = gl.message.value
        if int(amount) == 0:
            raise gl.vm.UserError("bond must be funded with GEN")
        if len(api_name.strip()) == 0 or len(api_name) > 80:
            raise gl.vm.UserError("api_name must be 1-80 characters")
        if len(promise.strip()) == 0 or len(promise) > 300:
            raise gl.vm.UserError("promise must be 1-300 characters")
        if int(slash_bps) == 0 or int(slash_bps) > 10000:
            raise gl.vm.UserError("slash_bps must be 1-10000")
        now = int(datetime.now(timezone.utc).timestamp())
        bond_id = self.next_id
        self.bonds[bond_id] = Bond(
            provider=gl.message.sender_address,
            api_name=api_name.strip(),
            promise=promise.strip(),
            amount=amount,
            slash_bps=slash_bps,
            current_major=current_major,
            lock_until=u64(now + int(lock_seconds)),
            status="OPEN",
            challenges=u256(0),
            breaches=u256(0),
        )
        self.next_id = u256(int(bond_id) + 1)
        return bond_id

    def _record_key(self, bond_id: u256, version: str) -> str:
        return str(int(bond_id)) + "|" + version.strip()

    @gl.public.write
    def register_release(
        self,
        bond_id: u256,
        version: str,
        docs_url: str,
        docs_sha256: str,
    ) -> str:
        """Provider-authenticated release record for the bonded API.

        Only the bond's provider can register, records are immutable (a
        version can be registered once), and challenges must match them.
        """
        if bond_id not in self.bonds:
            raise gl.vm.UserError("bond not found")
        bond = self.bonds[bond_id]
        if bond.provider != gl.message.sender_address:
            raise gl.vm.UserError("only the bond provider can register releases")
        if bond.status != "OPEN":
            raise gl.vm.UserError("bond is not open")
        version = version.strip()
        if len(version) == 0 or len(version) > 20:
            raise gl.vm.UserError("version must be 1-20 characters")
        if not (docs_url.startswith("https://") or docs_url.startswith("http://")):
            raise gl.vm.UserError("docs url must start with http:// or https://")
        digest = docs_sha256.strip().lower()
        if len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
            raise gl.vm.UserError("docs_sha256 must be 64 hex characters")
        key = self._record_key(bond_id, version)
        if key in self.records:
            raise gl.vm.UserError("release already registered: records are immutable")
        self.records[key] = ReleaseRecord(
            bond_id=bond_id, version=version, docs_url=docs_url.strip(), docs_sha256=digest
        )
        return key

    @gl.public.view
    def get_release_record(self, bond_id: u256, version: str) -> str:
        key = self._record_key(bond_id, version)
        if key not in self.records:
            raise gl.vm.UserError("no authenticated release record for this bond and version")
        r = self.records[key]
        return r.version + " | " + r.docs_url + " | sha256:" + r.docs_sha256

    @gl.public.write.payable
    def challenge(
        self,
        bond_id: u256,
        old_version: str,
        old_docs_url: str,
        release: str,
        new_docs_url: str,
        new_major: u256,
    ) -> str:
        stake = gl.message.value
        if int(stake) == 0:
            raise gl.vm.UserError("challenge must stake GEN")
        if bond_id not in self.bonds:
            raise gl.vm.UserError("bond not found")
        bond = self.bonds[bond_id]
        if bond.status != "OPEN":
            raise gl.vm.UserError("bond is not open")
        if int(new_major) > int(bond.current_major):
            raise gl.vm.UserError("major release: breaking changes are allowed")
        for url in (old_docs_url, new_docs_url):
            if not (url.startswith("https://") or url.startswith("http://")):
                raise gl.vm.UserError("docs urls must start with http:// or https://")
        if len(release.strip()) == 0 or len(release) > 20:
            raise gl.vm.UserError("release must be 1-20 characters")
        # Authenticated binding, checked BEFORE classification: both
        # snapshots and the target version must match release records the
        # provider registered for this bonded API. Unrelated docs, an
        # unregistered version, or a mismatched snapshot URL revert here:
        # no classification, no slash, no payout.
        old_key = self._record_key(bond_id, old_version)
        new_key = self._record_key(bond_id, release)
        if old_key not in self.records or new_key not in self.records:
            raise gl.vm.UserError(
                "unbound challenge: both versions need authenticated release records for this bond"
            )
        if self.records[old_key].docs_url != old_docs_url.strip():
            raise gl.vm.UserError("unbound challenge: old snapshot does not match the registered record")
        if self.records[new_key].docs_url != new_docs_url.strip():
            raise gl.vm.UserError("unbound challenge: new snapshot does not match the registered record")
        target_major = release.strip().split(".")[0]
        if not target_major.isdigit() or int(target_major) != int(new_major):
            raise gl.vm.UserError("unbound challenge: target version major does not match new_major")

        def classify() -> str:
            # Content-hash binding (v3): prove the fetched documents ARE the
            # registered snapshots before any classification. Raw bytes
            # determine the rendered text, so sha256(raw) == registered
            # docs_sha256 proves the judged document is the registered one.
            # Runs in leader and validators alike; any failure returns a
            # binding token and the main body reverts before state changes.
            for url, key in ((old_docs_url, old_key), (new_docs_url, new_key)):
                raw = gl.nondet.web.get(
                    url, headers={"User-Agent": "semver-bond-genlayer"}
                )
                if raw.status != 200 or not isinstance(raw.body, bytes):
                    return "DOCS_UNAVAILABLE|registered docs unavailable"
                if len(raw.body) > 65536:
                    return "DOCS_UNAVAILABLE|registered docs oversized"
                if hashlib.sha256(raw.body).hexdigest() != self.records[key].docs_sha256:
                    return "HASH_MISMATCH|fetched docs do not match the registered sha256"
            old_text = gl.nondet.web.render(old_docs_url, mode="text")[:6000]
            new_text = gl.nondet.web.render(new_docs_url, mode="text")[:6000]
            prompt = f"""You are a strict API compatibility reviewer. Below are the OLD and NEW
public docs of an API. Classify the change from old to new.

Frozen definition - BREAKING if any of these happen:
- a response/request field is removed or renamed
- a field type changes
- an endpoint is removed or its path changes
- the authentication scheme changes
- a new required parameter is added
ADDITIVE: only new optional fields/endpoints are added, existing behavior unchanged.
DEPRECATION_ONLY: something is marked deprecated but still works as before.
DOCS_ONLY: wording/examples change, the API surface is identical.

OLD DOCS:
\"\"\"
{old_text}
\"\"\"

NEW DOCS:
\"\"\"
{new_text}
\"\"\"

Decide ONLY from the two documents. Reply with JSON only:
{{"classification": "BREAKING" | "ADDITIVE" | "DEPRECATION_ONLY" | "DOCS_ONLY", "reason": "<one short sentence naming the decisive change>"}}"""
            result = gl.nondet.exec_prompt(prompt, response_format="json")
            token = str(result.get("classification", "DOCS_ONLY")).strip().upper()
            if token not in ("BREAKING", "ADDITIVE", "DEPRECATION_ONLY", "DOCS_ONLY"):
                token = "DOCS_ONLY"
            reason = str(result.get("reason", ""))[:280]
            return token + "|" + reason

        def validator(leader_result) -> bool:
            if not isinstance(leader_result, gl.vm.Return):
                return False
            leader_token = str(leader_result.calldata).split("|")[0]
            own_token = classify().split("|")[0]
            return leader_token == own_token

        outcome = gl.vm.run_nondet_unsafe(classify, validator)
        classification, _, reason = outcome.partition("|")

        # Content-hash binding (v3): a failed binding reverts here, before
        # any state change — no slash, no payout, stake never leaves the
        # challenger.
        if classification in ("HASH_MISMATCH", "DOCS_UNAVAILABLE"):
            raise gl.vm.UserError(
                "content hash binding: fetched docs do not match the registered record"
            )

        challenger = gl.message.sender_address
        amount = int(bond.amount)
        payout = 0
        breaches = int(bond.breaches)
        if classification == "BREAKING":
            slash = amount * int(bond.slash_bps) // 10000
            amount -= slash
            payout = int(stake) + slash
            breaches += 1
        else:
            amount += int(stake)  # failed challenge: stake forfeited into bond

        self.bonds[bond_id] = Bond(
            provider=bond.provider,
            api_name=bond.api_name,
            promise=bond.promise,
            amount=u256(amount),
            slash_bps=bond.slash_bps,
            current_major=bond.current_major,
            lock_until=bond.lock_until,
            status=bond.status,
            challenges=u256(int(bond.challenges) + 1),
            breaches=u256(breaches),
        )
        self.challenge_bonds.append(bond_id)
        self.challengers.append(challenger)
        self.releases.append(release.strip())
        self.classifications.append(classification)
        self.reasons.append(reason)
        self.payouts.append(u256(payout))

        if payout > 0:
            _Recipient(challenger).emit_transfer(value=u256(payout))
        return classification

    @gl.public.write
    def close_bond(self, bond_id: u256) -> u256:
        if bond_id not in self.bonds:
            raise gl.vm.UserError("bond not found")
        bond = self.bonds[bond_id]
        if bond.provider != gl.message.sender_address:
            raise gl.vm.UserError("only the provider can close the bond")
        if bond.status != "OPEN":
            raise gl.vm.UserError("bond is not open")
        now = int(datetime.now(timezone.utc).timestamp())
        if now < int(bond.lock_until):
            raise gl.vm.UserError("bond is still locked")
        amount = int(bond.amount)
        self.bonds[bond_id] = Bond(
            provider=bond.provider,
            api_name=bond.api_name,
            promise=bond.promise,
            amount=u256(0),
            slash_bps=bond.slash_bps,
            current_major=bond.current_major,
            lock_until=bond.lock_until,
            status="CLOSED",
            challenges=bond.challenges,
            breaches=bond.breaches,
        )
        if amount > 0:
            _Recipient(bond.provider).emit_transfer(value=u256(amount))
        return u256(amount)

    @gl.public.view
    def get_bond_count(self) -> u256:
        return self.next_id

    @gl.public.view
    def get_bond(self, bond_id: u256) -> str:
        if bond_id not in self.bonds:
            raise gl.vm.UserError("bond not found")
        b = self.bonds[bond_id]
        return (
            b.status
            + " | api: " + b.api_name
            + " | amount_wei: " + str(int(b.amount))
            + " | slash_bps: " + str(int(b.slash_bps))
            + " | challenges: " + str(int(b.challenges))
            + " | breaches: " + str(int(b.breaches))
            + " | promise: " + b.promise
        )

    @gl.public.view
    def get_challenge_count(self) -> u256:
        return u256(len(self.classifications))

    @gl.public.view
    def get_challenge(self, index: u256) -> str:
        i = int(index)
        if i < 0 or i >= len(self.classifications):
            raise gl.vm.UserError("index out of range")
        return (
            self.classifications[i]
            + " | bond: " + str(int(self.challenge_bonds[i]))
            + " | release: " + self.releases[i]
            + " | payout_wei: " + str(int(self.payouts[i]))
            + " | reason: " + self.reasons[i]
        )

    @gl.public.view
    def get_latest_challenge(self) -> str:
        if len(self.classifications) == 0:
            return "no challenges yet"
        return self.get_challenge(u256(len(self.classifications) - 1))
