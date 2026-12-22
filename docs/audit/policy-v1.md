# DCC audit policy v1

[English walkthrough](README.md) · [Deutsche Prüfanleitung](README.de.md) ·
[Example policy](../../tests/assets/audit/voltage.policy.json) · [Package layout](package-v1.md)

A relying party approves a policy and its fingerprint independently of the
certificate and reviewers. It decides which checks to perform and which
outcomes are acceptable. A package carries evidence. It cannot choose the
policy, keys, transaction context or acceptance rule used to judge it.

## Loading a policy

`DCCAuditPolicy.create(configurationOrTextOrBytes, expectedSha256)` accepts
a typed configuration, JSON text or canonical CBOR. Supply the approved digest
in production. Omitting it is useful for policy authoring. Obtain the expected
digest over a separately authenticated channel. The digest itself provides
no authorization, expiry check or protection against selection of an old policy.

`configuration` is an immutable snapshot. The policy's `sha256` hashes the
UTF-8 bytes of `toJsonText()`, compact JSON with object names sorted by UTF-16
code unit. Formats and algorithms are sorted sets. Decision order is significant.
Decimal scale is retained. The hash of an indented file can differ from the
policy hash. `toCbor()` uses the deterministic report encoding. CBOR input
must reproduce those exact bytes. Unknown versions, missing, duplicate or
additional fields, inconsistent rules and invalid fingerprints are rejected.
The encoded policy limit is 64 KiB.

All fields are required. The following table describes the complete v1 object.

| Field | Meaning |
| --- | --- |
| `version` | Integer 1, identifying the policy format. |
| `id`, `revision` | Nonempty strings. Allocate a new revision whenever approved content changes. |
| `formats` | Nonempty subset of `DCC-XML` and `mCBOR-DCC`. |
| `schemas` | Exact `dccVersion`, `siVersion`, `dccSha256`, `siSha256`, `xmlDsigSha256` and `schematronSha256`. For authoring, inspect `await DCCAuditPolicy.bundledSchemas()` on the approved build. |
| `trustSha256` | Lowercase SHA-256 of an independently authorized laboratory trust profile, including its signature policy. |
| `reviewersSha256` | Independent reviewer profile fingerprint for package acceptance. Use null for direct verification without reviewer approval. |
| `algorithms` | Allowed certificate signature profiles from `DCCSignatureAlgorithm`. Every verified signature must use one of them. |
| `minimumSigners` | Integer 1–32. Count distinct verified public-key fingerprints, not signature occurrences. |
| `validateSchematron` | Enable the Vanaheimr semantic profile in addition to mandatory XSD validation. |
| `rejectWarnings` | Reject a warning from an enabled check. Information findings are allowed. |
| `evidence` | `digests` or `full`. Must match the signed report when replaying a package. |
| `decisions` | Ordered array of at most 64 rules. An empty array checks documents only. |

## Decision rules

Each rule requires a unique `id` and a `quantityId`. Use a DCC quantity's
exact XML ID, or null only for a certificate with exactly one quantity.
The selected value must be a D-SI real and its `unit` must match the policy
literally. No position-based fallback, implicit prefix conversion or unit
guessing is performed.

`lower` and `upper` are ordered tolerance limits. Use null for an open side.
At least one bound is required. `expandedMultiplier` is null for simple
acceptance, or a nonnegative multiplier of the reading's expanded uncertainty.
With a multiplier, the reading must provide `expandedMU`. Decimal inputs
are strings of at most 128 characters with an optional leading minus and
optional fractional digits after a decimal point. JSON numbers and exponential
notation are invalid for these parameters.

`mode` selects `binary` or `nonBinary`. A pass is acceptable. A conditional
pass is acceptable only in non-binary mode with `acceptConditionalPass` set
to true. All rules must succeed. Additional unselected quantities are outside
the claim. In the example, 0.900 V at the inner guard boundary yields
`conditionalPass`. Changing only acceptance and revision changes the verdict
and policy fingerprint while preserving the original evidence.

## Executing and retaining the decision

- Use `verifyXml(originalBytes, trust)` for the original XML or
  `verifyMcbor(envelope, trust, expectedAad)` for COSE. Non-null
  `reviewersSha256` forces a direct decision to include `REVIEW_REQUIRED`.
  The resulting report can still be submitted for review.
- Use `verifyPackage(packet, { trust, reviewers }, expectedAad)` with a
  non-null reviewer pin. Laboratory and reviewer SPKIs must be disjoint.
  Both signatures, trust configurations and the manifest are checked.
  Supply the expected COSE external AAD from the transaction. It defaults
  to empty. A package cannot supply the expected value itself.
- Verification always requires authenticated signatures, the pinned trust
  profile's signature policy and successful XSD validation. Metrology uses
  verified source bytes only. The policy cannot execute scripts or import
  calculations from the report. It regenerates the exact report before
  comparing it to the signed bytes. Packages with different check settings,
  additional calculations or different decisions cannot be replayed by this
  profile. Use the lower-level package API for independently reproduced
  Type A, calibration, GUM or Monte Carlo traces.

On success the API returns `{ report, decision }`. Archive the normalized policy,
independently approved trust material, original evidence and decision. The
local decision is separate from the signed report. It includes version 1,
policy ID, revision and digest, source, CBOR report and optional package
SHA-256 values, `accepted` and an ordered array of reason codes with optional
`ruleId`. An accepted decision has no reasons. A failed document check,
disallowed algorithm, missing signer or failed rule is never offset by another
successful check.

Invalid policy input raises `ERR_AUDIT_POLICY_INVALID`. A wrong trust binding
raises `ERR_TRUST_PROFILE_INVALID`. Unexpected AAD or mismatching evidence
raises `ERR_AUDIT_REPLAY_MISMATCH`. Malformed inputs, bad reviewer proofs
and exhausted budgets can also stop execution with a typed error. An exception
is not an acceptance decision. The policy does not establish a trusted time,
key revocation status, authorization to perform a calibration or the legal
suitability of the chosen tolerance limits.
