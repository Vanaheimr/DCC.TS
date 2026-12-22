# DCC audit signatures and packages v1

[English walkthrough](README.md) · [Deutsche Prüfanleitung](README.de.md)

This is the DCC.TS application profile for transporting audit evidence. It
leaves DCC-XML, mCBOR-DCC and the report v1 JSON and CBOR encodings unchanged.
The media types below identify this profile. They are local identifiers.

## Roles and verification order

The laboratory signs the certificate. Reviewers attest to the bytes of a
particular verification report, including calculations and negative results.
Maintain separate authorizations for both roles. The application supplies
both `DCCTrustProfile` objects independently. Each configuration contains
the ID, revision, policy and the ordered key IDs, algorithms and SHA-256
fingerprints of public DER SPKIs. Neither private keys nor a mechanism for
authorizing a new trust anchor are included. Keep approved public keys and
any historical authorization evidence available offline.

1. For a standalone proof, independently reconstruct the report, then call
   `DCCAuditSignature.verify(report, proof, reviewers)`.
2. For a package, use `DCCAuditPackage.open(packet, { trust, reviewers })`
   to verify the two public configurations, manifest, reviewer signatures
   and policy. On success the source and AAD are available for inspection.
   The original DCC verdict has not yet been reproduced.
3. Re-evaluate the certificate with local settings. Independently establish
   that the AAD belongs to the expected transaction. Recompute any application
   calculations from verified inputs using the approved rule and model.
4. Call `DCCAuditPackage.verify(packet, { trust, reviewers }, settings)`
   with those settings including `calculations`. This also works directly
   when they are already known. It repeats step 2, verifies the original bytes
   with the supplied trust and compares the deterministic report byte for byte.
   Evaluate `review.authenticated` separately from `report.data.result`.
   Inspect the latter's `allValid`, `authenticated`, `schema`, `schematron`
   and `policyStatus` against the intended use.

The verifier rejects an unknown version, malformed or noncanonical envelope,
unexpected headers, missing signers, key or policy mismatch, or replay
difference. `ERR_AUDIT_REPLAY_MISMATCH` can indicate different settings or
calculation inputs. A successful replay can still confirm a failed DCC.
A signed record alone cannot prove the adequacy of the calculations,
freshness, legal validity or the signing time. Protect confidential material
during storage and transport. Packages always contain the original bytes,
even when report evidence is limited to digests.

## Detached proof

All CBOR uses the same deterministic encoding as report v1. Byte strings
contain exact bytes, without Base64 or an outer self-described CBOR tag.
The proof is RFC 9052 COSE_Sign, tag 98, over a four-item array.

| Index | Content |
| --- | --- |
| 0 | Byte string of the protected body map |
| 1 | Empty unprotected map |
| 2 | CBOR null for a detached payload |
| 3 | Array of signature tuples in the reviewer configuration's key order |

The protected body map has exactly two entries.

- Integer label 3 holds the text `application/vnd.vanaheimr.dcc-audit-report-v1+cbor` or `application/vnd.vanaheimr.dcc-audit-manifest-v1+cbor`.
- Text label `reviewers-sha256` holds the lowercase hexadecimal SHA-256 of the UTF-8 compact sorted JSON configuration, identical to `reviewers.sha256`.

Each signature tuple contains the encoded protected signer map as a byte
string, an empty unprotected map and the signature byte string. Protected
label 1 uses the [DCC COSE algorithm mapping](../../src/mcbor/cose.ts).
Label 4 is the exact UTF-8 key ID as a byte string. The application reconstructs
both protected maps from the local profile and compares the encoded bytes.
All listed reviewers must sign, including when the policy additionally
requires post-quantum or hybrid protection. Use a dedicated profile with
exactly the intended signers. Signatures are over the CBOR array
`["Signature", bodyProtected, signerProtected, h'', payload]`.
The payload is the deterministic CBOR report or manifest. The reviewer
external AAD is always empty. Original certificate AAD is a package component.

## Package layout

The package is a single deterministic CBOR array of exactly eleven items.
No compression, path resolution or executable model is involved.

| Index | Type | Value or manifest entry name |
| --- | --- | --- |
| 0 | text | `DCC-Audit-Package` |
| 1 | integer | 1 |
| 2 | text | `DCC-XML` or `mCBOR-DCC` |
| 3 | bytes | `source` — original UTF-8 XML or COSE envelope |
| 4 | bytes | `externalAad` — empty for XML |
| 5 | bytes | `report` — report v1 CBOR |
| 6 | bytes | `certificateTrust` — deterministic CBOR configuration |
| 7 | bytes | `reviewerTrust` — deterministic CBOR configuration |
| 8 | bytes | `reportSignature` — detached report proof |
| 9 | bytes | Deterministic CBOR manifest |
| 10 | bytes | Detached manifest proof |

The manifest is a map containing integer `version` 1, the exact `format`
from item 2 and `entries` in order of items 3 through 8. Each entry is a map
containing text `name`, integer byte `length` and lowercase hex `sha256` of the
component bytes. The verifier regenerates the manifest. The signed manifest
binds the detached report proof itself. The distinct protected content types
prevent substitution of a report proof for a manifest proof.

Limits are 64 MiB per package, 32 MiB for report bytes, 4 MiB per detached
proof, 4096 bytes for the manifest and 1–32 reviewer keys. Applications may
lower `maxPackageBytes`. XML, CBOR and full-evidence budgets still apply to
the independent replay. The encoding is deterministic for fixed bytes.
Some signing algorithms generate different valid signatures on repeated runs.

## Reproducible examples

Run `npm run build` then `npm run audit:offline`. The two packages in
[tests/assets/audit](../../tests/assets/audit/) use the lab profile from the
walkthrough and a separate Ed25519 reviewer named `reviewer` in profile
`independent-review`, revision `1`. Both profiles use `RequireAllPresentValid`.
The example contains only public keys.

| Fixture | SHA-256 |
| --- | --- |
| `reviewer.spki` | `bc8500e5849941d2acaa49fe3ae453a61cce73d3b577ec91c981ad5fb649a9f9` |
| `voltage.xml.audit.cbor` | `0a5185fe89d74e3be172549a8252e8a7bf5a01fd41014ef7a7b8eeed80d537d0` |
| `voltage.cbor.audit.cbor` | `e317821680dc1b1e45d1c7cf25be53063178f9ddca3cb86a4855c8f8e7c7bf3a` |
