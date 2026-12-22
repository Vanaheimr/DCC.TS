# Security Policy

## Reporting a vulnerability

Please report security issues privately to
**achim.friedland@graphdefined.com**, or through GitHub's
[private vulnerability reporting](https://github.com/Vanaheimr/DCC.TS/security/advisories/new).

Do not open a public issue for a vulnerability.

We aim to acknowledge a report within three working days and to ship a fix or
a mitigation plan within 30 days.

## Supported versions

Until 1.0.0, only the latest version on npm receives fixes.

## How releases are made

For a package installed from a registry, the release path is part of the threat
model rather than a process note.

- **No credential that can publish this package exists in this repository.**
  There is no npm token among its secrets, and the workflow that runs on a tag
  ([`.github/workflows/tag.yml`](.github/workflows/tag.yml)) has
  `contents: read` and no secrets at all — it verifies a tagged commit and
  cannot publish one.
- **Publishing is a hand operation** from a maintainer's machine, with
  multi-factor authentication, uploading the inspected tarball built by
  `npm pack`. An automation token is a bearer secret that bypasses two-factor
  authentication by design; the trade-off is explained in
  [docs/releasing.md](docs/releasing.md).
- **Release tags are signed**, so which commit a published version was built
  from is a checkable claim rather than an assertion.
- **Runtime supply chain.** The core `@vanaheimr/dcc` entry point directly imports
  [`@vanaheimr/metrological-cbor`](https://github.com/Vanaheimr/MetrologicalCBOR.TS) and
  [`@vanaheimr/cose`](https://github.com/Vanaheimr/COSE.TS).
  COSE.TS also brings in `@noble/*` packages transitively. The XML and XSD
  parsers have no third-party parser dependencies. The optional
  `@vanaheimr/dcc/crypto` subpath bundles pinned `@noble/curves`,
  `@noble/hashes`, and `@noble/post-quantum` alongside WebCrypto.

Unsolicited offers to help maintain the project, to donate code, or to take
publishing off the maintainer's hands are a documented step in registry
supply-chain attacks, and are treated accordingly.

## What counts as a vulnerability here

This library parses, validates, and transforms untrusted input — Digital
Calibration Certificates (DCC) and D-SI measurement quantities that arrive over
networks and carry legally relevant calibration records. The following are
security issues, not merely bugs:

- **XML / XSD parser crashes, hangs, entity expansion, or unbounded resource
  use.** `parseXml` strictly prohibits `<!DOCTYPE` and `<!ENTITY` declarations
  (`ERR_XML_DTD_PROHIBITED`, zero external entity resolution) and bounds
  document size, nesting depth, and attribute counts. `DCCSchema.validate`
  operates completely offline with zero network requests. Processing cost must
  stay proportionate to the input within the default limits. Any bypass of these
  guards or algorithmic complexity blowup (ReDoS, billion-laughs-style
  amplification, infinite recursion) is a vulnerability.
- **Schema-validation bypasses.** Accepting an XML document as XSD-valid when
  it violates structural, facet, substitution-group, or `xs:ID` / `xs:IDREF`
  constraints of the bundled PTB DCC `v3.4.0-rc.4` or D-SI `v2.3.0` schemas.
- **Silent misinterpretation of a metrological value.** Decoding, converting,
  or serializing a calibration quantity with the wrong unit, wrong SI prefix
  scaling on exponentiated units (e.g. `\kilo\metre\tothe{2}`), or a silently
  rounded binary floating-point mantissa is worse than a parsing failure.
- **Loss of decimal scale.** `"800.00"` and `"800"` state different measurement
  resolutions. Anything that conflates them across XML, D-SI, or CBOR Tag 44252
  corrupts metrological data.
- **XML signature verification, canonicalization, or policy bypasses.**
  Accepting a modified, wrapped, or untrusted `<ds:Signature>` envelope in
  `DCCXmlSignature.verify`, bypassing `RequireHybrid` / `RequirePostQuantum`
  policies, mishandling exclusive canonicalization or enveloped/XPath Filter
  2.0 subtraction, or unsafe DER / SPKI / PKCS#8 key parsing in
  `@vanaheimr/dcc/crypto`.
- **`COSE_Sign` verification bypasses.** Accepting a modified or untrusted
  `COSE_Sign` (CBOR Tag 98) envelope in `DCCMcborSignature.verify`, ignoring
  external AAD, honoring algorithm or critical headers from the unprotected
  bucket, or accepting an `x5chain` leaf key that differs from the signing key.
- **mCBOR-DCC decoding defects.** Accepting non-deterministic or malformed CBOR
  as a valid certificate, exceeding `maxInputBytes`, `maxSignatures` or the
  decoder limits, or losing data between DCC-XML and mCBOR-DCC.
- **Confusing evidence with trust.** Reporting `authenticated` without a
  caller-supplied trusted key, or reporting a skipped check as `valid`.
- **Audit report, package, and policy bypasses.** Loading keys, trust profiles
  or policies from the evidence under review, accepting a package whose replay
  differs from the signed report, missing a required reviewer, or returning
  `accepted: true` in `DCCAuditPolicy` despite a failed check or decision rule.
- **Misencoding free text as metrological readings.** Projecting prose strings
  (such as `"1 h"` in a comment or description) into CBOR Tag 44252 readings
  during JSON/CBOR certificate projection.

## What is out of scope

- **X.509 certificate-chain, trust-anchor, and revocation validation.**
  `DCCKey.fromTrustedCertificate` extracts a SubjectPublicKeyInfo (SPKI) key
  from an already-trusted X.509 certificate and performs no chain, expiry, or
  CRL/OCSP checks. Establishing trust in signer keys and protecting stored key
  files belong to the surrounding PKI / application layer.
- **Upstream PTB DCC and D-SI specification errata.** Please report questions
  or defects in the upstream PTB XML schemas as ordinary public issues.
