# Bob’s Big Brain consumer notice

This is a local supplement to the unmodified upstream audit-harness v2.0.0
payloads. It is not part of that upstream release. `BBB-SOURCE.json` records the
selected source commit, installer, observed archive digest, all 63 copied payload
hashes and generated output hashes. It separately inventories `SEMVER.md`,
added from the same pinned commit to resolve migration links omitted by the installer. The copied payloads were compared against
the pinned Git source; generated outputs came from an isolated installation.
These are author-recorded comparisons, not independent run attestations. These
co-located records are not an independent witness or a
signed attestation. A later installer invocation replaces the vendor directory;
regenerate and review these supplements when updating it.

The installer subset omits upstream `ci/` and `tests/`. Its package manifest
and upstream documents retain references to those files; running the upstream
package's full `check` script inside this subset is unsupported. Validate the
consumer using its owning repository checks and the recorded source inventory.

## Authority and limits

The stock README, schemas, changelog and `docs/**` describe the upstream project. Their
policy names, estate directives, partner/sponsorship links, CI gate descriptions
and historical release claims do not establish Bob’s Brain policy, sponsorship,
installed CI coverage, production status or adoption of additional contracts.
Bob’s Brain repository instructions and owning contracts remain authoritative.

Hash verification reports mismatch against the selected manifest when executed.
It does not prevent files, manifests or the verifier from being changed together,
or independently enforce review of a re-pin. This co-located manifest check does
not establish receipt ordering or independent rewrite detection. Brain receipt
properties belong to their owning runtime contracts, not this tooling update.
Historical upstream registry and Rekor wording is not a local Brain guarantee;
a local submission queue is distinct from a transparency log. Upstream absolute
registry/history wording is preserved as attributed third-party prose, not adopted
as a Brain audit claim.
The upstream CI commit wording refers to GitHub Actions pinned to full commit
SHAs; those pins provide no storage or audit-history guarantee.

Bundles, profiles and gate rows emitted by this tooling are upstream tool output;
they are not Brain governance receipts or authority over Brain releases. Output
and append options can write local artifact files when invoked. Upstream
fail-closed/release-blocking descriptions do not select Bob-owned release gates.

Marketplace conformance claims here are limited to the encoded structural checks;
this update does not establish complete semantic validation. The v0.10.0 evidence
snapshot and v0.11.0 authoring projection address separate upstream contracts.
Audit-profile gate resolution and a full timestamped profile are different:
no whole-profile byte determinism is asserted by this consumer. The snapshot’s
hash in upstream PROVENANCE is distinct from the consumer .harness-hash manifest.

## Reproduction and verification scope

From the consumer repository root, `scripts/audit-harness verify` checks only
that repository's `.harness-hash` policy entries. It does not check every vendored
payload or execute upstream `npm test` / `npm run check`.

Run the offline example in `docs/currency/README.md` from `.audit-harness/` so
its relative script, record and schema paths resolve to this selected subset.
Upstream development commands needing `ci/` or `tests/` instead require a full
checkout of `https://github.com/jeremylongshore/intent-audit-harness` at
`d2e78aa56de06dc837cf134d61f5235b14b4a4fb`, run from that checkout's root.

## Known upstream qualifications

Upstream release-history and allowed-tools prose contain inconsistencies; this
consumer does not choose one conflicting statement as policy. The source commit
and file hashes identify the selected bytes independently of those descriptions.
The selected installer includes upstream `docs/`, including
[the 2.0 migration guide](docs/migration-2.0.0.md). Fail-closed scanner failures
and default currency text changed; callers must preserve failure outcomes and
use structured output rather than parsing the previous prose.

The upstream credential gate detects configured values of at least eight
characters and its encoded pattern catalog. PASS means no covered leak was
detected, not proof that all secrets are absent. Truncated unkeyed fingerprints
can permit dictionary confirmation for low-entropy values; they are not a
confidentiality guarantee.

The promotion guide's claim that the classifier reads `tests/TESTING.md` to
promote gates is not implemented by this selected classifier. Its local overrides
can force advisory or disabled status; a blocking gate requires an appropriate
external profile. The guide does not authorize changing consumer acceptance gates.

The selected Node CLI supervises the POSIX process group or Windows process tree
when configured with a positive timeout. Deliberately detached processes remain
outside that guarantee; the migration guide describes cancellation limits.
No timeout supervision is claimed for the separate generated shell wrapper.

The zero-method CRAP correction prepared upstream for 3.0.0 is not in this
published 2.0.0 payload. Empty measurement output must not be cited as evidence
of measured Compiler quality; the Compiler's own coverage and complexity gates
remain its acceptance controls.
