# DCC v1 signature compatibility

Both the attached mCBOR-DCC certificate and the detached audit proofs use
[`@vanaheimr/cose`](https://github.com/Vanaheimr/COSE.TS) 0.20.0 or a compatible
patch. Its public API provides `CoseHeaders`, `CoseSignature`, `CoseSign` and
`CoseSign.toBeSigned`. The latter constructs the RFC 9052 `Sig_structure` from
the original protected byte strings, the payload and the external AAD.

## Profile matrix

The [machine-readable matrix](../tests/assets/audit/cose-profiles-v1.json)
records the exact protected `alg`, signing input digest and envelope digest for
each of the 59 DCC profiles. The following groups cover every row.

| Family | Profiles | Protected alg written by DCC v1 |
| --- | ---: | --- |
| ECDSA P-256, P-384, P-521 | 3 | −7, −35, −36 |
| Ed25519, Ed448 | 2 | −8 for both |
| RSA PKCS#1 v1.5 with SHA-256, SHA-384, SHA-512 | 3 | −257, −258, −259 |
| RSA-PSS with SHA-256, SHA-384, SHA-512 | 3 | −37, −38, −39 |
| ML-DSA-44, ML-DSA-65, ML-DSA-87 | 3 | −48, −49, −50 |
| SLH-DSA | 12 | DCC profile name as text |
| HashML-DSA | 3 | DCC profile name as text |
| HashSLH-DSA | 12 | DCC profile name as text |
| Composite ML-DSA | 18 | DCC profile name as text |

The [DCC adapter](../src/mcbor/cose.ts) reads the protected label directly
so it can distinguish integer and text values. The shared EdDSA identifier
uses signature length and, when present, SPKI length to distinguish the two
curves. Certificate verification also accepts the provisional integer `-58`
for `mldsa44-ed25519-sha512`. New signatures keep the original text spelling.
Audit proofs require the exact headers reconstructed from the reviewer profile.

## Verification boundaries

- [Certificates](../src/mcbor/signatures.ts) require Tag 98, an attached
  payload and the protected media type `application/vnd.ptb.dcc+cbor`.
  DCC applies strict CBOR limits to the outer object, protected headers and
  payload. Parsing signer slots individually preserves evidence for other
  signers if one slot is malformed. Co-signing retains the original protected
  bytes and requires explicit opt-in.
- [Audit proofs](../src/audit/signature.ts) use a detached payload, empty
  unprotected headers and a purpose-specific protected media type. DCC checks
  the protected bytes against the local reviewer profile before COSE parses
  them. A report proof cannot stand in for a manifest proof.
- DCC retains asynchronous signing and verification providers, SPKI and
  certificate matching, trusted-key selection, resource budgets and policy
  decisions. Parsing a certificate alone never authenticates it.

## X.509 signer binding

With `certificateDer`, the [DCC writer](../src/mcbor/certificates.ts) implements
two bindings from [RFC 9360 section 2](https://www.rfc-editor.org/rfc/rfc9360#section-2).
Supply the leaf certificate first. Its DER SubjectPublicKeyInfo must match the signing
key, even if `includeSpki` is false.

| `certificateBinding` | Protected signer header | Unprotected signer header | What the signature binds |
| --- | --- | --- | --- |
| `'x5chain'` (default) | 33, one DER byte string or an ordered array | Optional SPKI | Every certificate and its position |
| `'x5t'` | 34, `[-16, SHA-256(leaf DER)]` | 33, original chain and optional SPKI | The exact leaf certificate. Intermediates can change. |

```ts
const bytes = await certificate.signToMcborBytes({
    signingKey, certificateDer: [leafDer, issuerDer], includeSpki: false,
});
const result = await DCCMcborSignature.verify(bytes, {
    trustedKeys: [trustedKey], requireProtectedCertificate: true,
});
```

Verification accepts protected SHA-256, SHA-384 or SHA-512 thumbprints with
an inline chain. It checks every supplied binding. A different DER leaf with
the same public key fails. A shared body header cannot identify a signer.
An unprotected thumbprint, an orphan thumbprint or duplicate chain is invalid.

By default, verification accepts signatures without certificates. Set
`requireProtectedCertificate: true` to require a binding on **every** signer.
This also rejects a bare SPKI or a signature from which an old unprotected
chain was removed. Use successive `sign` calls with `allowCoSigning: true` to
supply a certificate per signer. Co-signing checks existing header consistency
and preserves the old bytes. It does not verify prior signatures.

### Migration from DCC.TS 0.4.0

An old unprotected `x5chain` without a signed thumbprint is rejected by default.
Only direct `DCCMcborSignature.verify` calls can set
`allowLegacyUnprotectedCertificate: true` to use it as a public-key hint.
Anyone can substitute another certificate for the same key in that format.
Do not attribute its subject to the signer. The required-certificate option
takes precedence. Audits and co-signing always reject this legacy form.
Re-sign the source to establish a binding. Existing signatures without X.509
material retain their original encoding.

### Interoperability with DCC.NET

DCC.NET writes and checks the same two bindings (`DCCMcborSignature.SignWithCertificateChain`).
For the same certificate, key and payload both implementations produce identical
headers and can verify the embedded leaf without a separate `spki` hint. The
[interop suite](https://github.com/Vanaheimr/DCCConformanceTests/blob/master/mcbor_suite.py)
checks the exact order of certificates and tests trusted and embedded keys separately.

Earlier DCC.NET builds, up to commit `5c8d702` of 22 December 2026, wrote
unprotected `x5chain` headers without a thumbprint and ignore protected `x5chain`
when reading. Without the `spki` header they need a trusted key or
`certificateBinding: 'x5t'`. Apply the migration guidance above
(`allowLegacyUnprotectedCertificate: true`, without attributing the subject to
the signer) to existing signatures; for those older readers a successful
signature check alone provides no evidence that the reader checked a certificate
binding. Signatures without a certificate are unaffected.

### Path validation

DCC checks the leaf key against the verifying key. Certificate path, issuer,
validity period and revocation checks remain the caller's responsibility.
Embedded keys alone never establish trust. The [binding tests](../tests/coseCertificates.test.ts)
also exercise COSE.TS 0.20.0 `verifyWithCertificateChain` for P-384. For Ed25519
that API expects the fully specified algorithm −19 from the X.509 public key,
while DCC v1 retains the shared EdDSA identifier −8. Verify DCC signatures
through the DCC profile and evaluate the certificate path separately.

## Regression evidence

[The profile tests](../tests/cose.test.ts) compare SHA-256 digests captured
with the pre-migration DCC implementation (commit `59668c2` with
`@vanaheimr/metrological-cbor` 0.15.0). The input is the attached payload of
[`voltage.cbor`](../tests/assets/audit/voltage.cbor), UTF-8 `kid` of
`profile-v1`, external AAD `0001ff` and no embedded SPKI. The test double
returns SHA-512 of the signing input, padded with trailing zeros to 114 bytes
for Ed448. This isolates wire compatibility from provider randomness.

As a one-time migration check, all 59 profiles also used freshly generated
keys. The old implementation signed the fixture payload with embedded SPKI.
The new verifier authenticated each resulting certificate. Replaying each
signature through the new writer reproduced the complete old envelope after
checking equality of the signing inputs. Reusing the signature here controls
for randomized algorithms.

Separate tests generate real keys for the 14 integer profiles and use
`CoseSign.verifyAll` with both correct and missing AAD. A COSE.TS Ed25519
signature is co-signed by DCC with P-384. [Audit tests](../tests/auditPackage.test.ts)
verify detached proofs with both COSE.TS and Node crypto. Run `npm run verify`
for the complete suite and `npm run audit:offline` to replay the audit fixtures.
