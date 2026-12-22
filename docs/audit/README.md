# Offline audit of a digital calibration certificate

[Deutsch](README.de.md) · [Requirements matrix](traceability.json) · [Executable example](../../scripts/audit-offline.mjs)

This walkthrough checks one synthetic voltage measurement in two signed formats.
It answers three separate questions. Which bytes were signed? Which independently
trusted key verified them? Which decision follows from the measurement and the
agreed rule?

Use the [offline CLI](cli.md) for your own XML, COSE or signed reviewer packages.
The installed `dcc-audit verify` command returns a JSON or CBOR decision.
`dcc-audit create` signs a report and replays its package before saving.
The demo policy returns `REVIEW_REQUIRED` for a bare certificate.

## 1. Prepare and replay

Use a clean checkout of an independently authenticated revision, including the
lockfile and [fixtures](../../tests/assets/audit/). Use Node.js 24.11.0 with npm 11
or a supported newer build environment. Before disconnecting, prime the npm cache
with `npm ci --no-audit --no-fund` on the same OS, architecture and toolchain.
Transfer the cache with the checkout or retain the installed dependencies.
Run from the repository root in an isolated environment with networking disabled.
Skip the `npm ci` line if already provisioned. It replaces `node_modules`.
A cache miss requires provisioning the missing locked package before continuing.

```sh
git rev-parse HEAD
git status --short
node --version
npm --version
npm ci --offline --no-audit --no-fund
npm run verify
npm run audit:offline -- --write audit-run
npm run audit:offline -- --check audit-run
```

`verify` builds both package entry points and runs the test suite, including
the four fixed output digests in [offlineAudit.test.ts](../../tests/offlineAudit.test.ts).
For a shorter replay with installed dependencies, run `npm run build` then
`npm run audit:offline`. No browser downloads, signing credentials, Python or
external schema services are needed.

`--write` requires a new directory. It creates `xml.report.json`,
`xml.report.cbor`, `cbor.report.json` and `cbor.report.cbor`. The first component
identifies the input. The extension identifies the report encoding. Transfer the
unchanged directory for a second reviewer to run `--check` against the same
authenticated revision. Both runs print SHA-256 digests and should report
`authenticated, XSD and Schematron valid, conditionalPass` twice. Missing input,
invalid signatures, failed assertions or even an extra newline in a saved report
cause a nonzero exit. Preserve the originals and investigate differences before
accepting a new baseline.

## 2. Establish trust and follow the bytes

| File under `tests/assets/audit/` | SHA-256 of original bytes |
| --- | --- |
| `voltage.xml` | `5a1f9f328a29e6a50e554b323531d288331da535517ea21377c8bf81c8c4d702` |
| `voltage.cbor` | `b604fad17ebc64765a65e5568e036698921f79d67e7917c199875cf561df35a3` |
| `lab.spki` | `e2da7c657a060eb5e0692bde1504e30be3f9a0d02f1c0df6bb61b2170683670a` |

1. Start with the original UTF-8 bytes or the binary COSE envelope. Preserve any
   BOM, whitespace and external authenticated data (AAD). Check `source.length`
   and `source.sha256`. Re-encoding a parsed object can change these bytes.
2. The example pins an Ed25519 public key in DER SubjectPublicKeyInfo form. It
   builds `DCCTrustProfile` with ID `audit-demo`, revision `1`, key ID `lab` and
   policy `RequireAllPresentValid`. The private key is absent. In production,
   authenticate the policy and authorized keys independently. Use
   `DCCTrustProfile.bind` to rebind an approved configuration and compare
   `trust.sha256`. Never promote a key or configuration from an untrusted
   certificate or report to a trust anchor.
3. For XML, `DCCAuditReport.verifyXml` verifies the original document. Compare
   SHA-256 of the transformed canonical `payload` to both Base64 reference
   digests in `signers[0].xmlReference`. The signature covers canonical
   `SignedInfo` in `signedInput`. External references are rejected.
4. For mCBOR-DCC v1, `verifyMcbor` verifies the outer COSE_Sign (Tag 98).
   Inspect the original body and signer protected headers, `externalAad`
   (empty here), payload and resulting `Sig_structure` in `signedInput`.
   An embedded XML signature would need a separate XML verification.
   For an inline X.509 chain the audit requires a protected signer `x5chain`
   or a protected `x5t` matching the DER leaf. The latter covers only the leaf.
   The audit checks the signing key against the trust profile. It does not
   validate certificate paths. See [X.509 binding](../cose.md#x509-signer-binding).
5. The script rechecks both signature values with Node crypto against the pinned
   key and the evidence bytes. This independently checks the signature operation.
   The library supplies the canonicalization and COSE reconstruction.
   See [audit.test.ts](../../tests/audit.test.ts) for digest, header and AAD tests.

## 3. Read the result before evaluating the measurement

`report.result.accepted` requires authentication, a satisfied signature policy and successful XSD and Schematron checks. The stored v1 evidence in `report.data.result` stays unchanged.

| Evidence | Decision |
| --- | --- |
| `signers[].attempts`, `integrity`, `keyTrust`, `authenticated` | Check each attempt and pin. A valid signature under a supplied embedded key alone establishes no trusted identity. |
| `checks`, `result.policyStatus`, `result.allValid` | Confirm the required policy and checks were selected and passed. Require `authenticated` separately. |
| `schemas`, `result.schema`, `result.schematron`, `findings` | Compare schema hashes. Require both statuses to be `valid` here. Inspect severity, code and path even on success. |
| `calculations` | Recompute with approved external parameters and the authenticated reading. The certificate signature does not cover this added record. |

The example enables both validations explicitly. DCC 3.4.0-rc.4 and D-SI 2.3.0
structure is checked against bundled schemas. The additional Vanaheimr profile
checks semantics. `notChecked` is insufficient. Use `parseValidated` for the
original XML. Model serialization can hide duplicate fields. `parseAuto` alone
never authenticates a COSE envelope.

The sole signed reading is **0.900 V** with expanded uncertainty **0.20 V**,
coverage factor 2. The reviewer supplies the upper tolerance **1.000 V** and
the guard multiplier **0.5**. The guard is **0.100 V**, so the upper acceptance
limit is **0.900 V**. At this exact inner edge the selected `nonBinary` rule
returns **conditionalPass**. The binary rule would return **pass**. Preserve
decimal scales, units and the convention. Keep the original samples, covariance,
sensitivities, rounding, model revision, seed and trial budget for any additional
GUM or Monte Carlo analysis. A seed alone cannot reproduce a changed model.

## 4. Verify the reviewers and reproduce a package

Certificate signatures and detached reviewer proofs share the [COSE implementation](../cose.md).
The verifier reconstructs each protected header from the local reviewer profile and the proof purpose.
It checks the original report or manifest bytes without re-encoding them.

The offline script also checks two [signed packages](package-v1.md) using
the separately pinned `reviewer.spki`. Each package binds the original
certificate, external AAD, deterministic CBOR report, both trust configurations
and the detached report signature through a signed manifest. The test verifies
the reviewer and repeats the DCC checks and voltage calculation. The four
files produced by `--write` remain the original report encodings.

Keep the approved reviewer profile independent of the laboratory profile.
`DCCAuditPackage.open` verifies reviewer evidence. `DCCAuditPackage.verify`
also reproduces the certificate decision with locally supplied settings and
calculations. A reviewer may attest to a negative result. Check both verdicts.

## 5. Apply an independent acceptance policy

The offline script loads [voltage.policy.json](../../tests/assets/audit/voltage.policy.json)
and checks its normalized SHA-256 against
`46f9a2d76c4f6ab4973a0141f2a10e4cb068c4ef798f1e50253c86c7f618a430`.
It prints a local decision for each package. Both examples require a separate
reviewer, successful schema and semantic checks and at least one authorized
Ed25519 laboratory key. The policy explicitly accepts the conditional pass
at 0.900 V. A policy with `acceptConditionalPass` set to false and a new
revision rejects the same report with `DECISION_DENIED`.

Use an independently approved policy and digest in your own deployment.
Check `decision.accepted` and retain `decision.reasons` alongside the original
evidence. The decision is outside the signed report. See the [v1 profile](policy-v1.md)
for the configuration, transaction AAD and error handling.

## 6. Trace the implementation and record limits

```sh
npm run check:traceability
node -e "const m=require('./docs/audit/traceability.json'); console.log([...m.requirements,...m.rules].filter(r=>['ILAC-01','COV-PSD'].includes(r.id)))"
npm test -- tests/metrology/decisionRule.test.ts tests/schemas/schematronReference.test.ts
```

[Matrix v1](traceability.json) maps stable IDs to scoped requirements,
implementation declarations and named tests. `full` refers only to the stated
behavior. `partial` and `unsupported` include limitations and tests for the
implemented boundary. For each of the 98 rules, inspect the context, predicate,
role and active Saxon/C vectors with and without a finding. An informational
report can be expected on valid data. The full verification run requires all
603 vectors and every linked test to execute successfully. A reference link
does not prove test adequacy or complete standards conformance. Cross-library
comparisons belong to [DCCConformanceTests](https://github.com/Vanaheimr/DCCConformanceTests).

Archive the revision, lockfile, tool versions, original bytes, trusted policy,
key authorization evidence, parameters, logs and outputs together. Protect
the archive independently. Standalone report files carry no embedded signature. Full evidence can contain
confidential certificate data. The defaults cap input at 32 MiB and cumulative
full evidence at 16 MiB. Treat exhausted limits as an incomplete audit.
Key pinning alone says nothing about revocation, signing time, laboratory
accreditation or the suitability of the agreed decision rule.
