# Changelog

All notable changes to `@vanaheimr/dcc` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Until 1.0.0 the public API may change in minor releases.

## [Unreleased]

## [0.7.0] - 2026-12-30

### Added

- `DCCGum.budget()` reports individual variance contributions and signed
  covariance terms. `budgetForProbability()` computes effective degrees of
  freedom and a coverage factor for a specified central probability.
  `DCCGum.studentFactor()` also exposes the Student-t factor directly.
- `encodeDccReading()` and `decodeDccReading()` exchange standalone D-SI
  readings as tag 44252 or a real map. `isDSINegativeZero()` exposes the sign
  of a zero reading.

### Fixed

- Preserve negative zero and its decimal scale in XML and mCBOR-DCC in
  Node.js and browsers, including complex lists and hybrid quantities.
  The binary real map carries signed zero as text at scales 0–28.
  Update older readers before exchanging these values. The tag-only
  encoder rejects negative zero because tag 44252 cannot retain its sign.

## [0.6.0] - 2026-12-29

Certificates that use deprecated D-SI elements now survive the round trip through
XML and mCBOR-DCC. Existing signatures and binary certificates remain readable.
0.5.0 rejects binary certificates with the new uncertainty kinds and ignores the
new field names, so update readers before writers. Lists that share metadata or
an uncertainty are encoded without repeating it on every row. Encoding such a
certificate again therefore yields different bytes than 0.5.0. Use a DCC.NET
build from commit `5eadf8e` or later to exchange these certificates.

### Added

- XMLDSig and COSE verification results expose `domainValidity` for the
  combined XSD and Schematron verdict and `accepted` for strict document
  acceptance. Acceptance requires authentication and a satisfied signature
  policy as well as valid domain checks. Audit reports derive both fields
  from existing evidence, preserving the version 1 encoding.
- The D-SI model exposes the historic forms it has read: `legacy` on expanded
  uncertainties, coverage intervals and covariance regions, `legacyUncertainty`
  on constants, `legacyRowWrapper` on `DSIReal`, `legacyDigit` and
  `legacyListUncertainty` on `DSIRealList` and `emptyListBivariateUnc` on
  `DSIComplexList`. All of them are optional when constructing a value.

### Changed

- Update `@vanaheimr/cose` to `^0.21.0` and `@vanaheimr/metrological-cbor` to `^0.16.0`.
- Apply structural limits to existing XML trees. Check nested COSE headers
  during inspection, both mJSON projection paths and the final signed envelope.
- Bound calibration tables, covariance dimensions and individual D-SI decimal
  tokens before expensive calculations.
- Uncertainty lists with a column of the wrong length, conflicting uncertainty
  elements or degrees of freedom below 1 are rejected instead of partly read.

### Fixed

- Preserve deprecated D-SI expanded uncertainties and coverage intervals in
  XML and mCBOR-DCC.
- Preserve historic covariance regions, the `uncertainty` field of constants,
  the row spelling `measurementUncertaintyUnivaraite` and the list spellings
  `listsignificantDigit`, `listUnivariateUnc` and `listBivariateUnc`.
- Retain both distribution parameters and degrees of freedom in uncertainty
  lists. Each column accepts either a shared value or one value per measurement.
- Write the quantity kind, unit PID and significant digits shared by a real list
  and the bivariate uncertainty shared by a complex list only once. Rows that
  override them keep their own value. Decoding mCBOR-DCC restores the shared
  values on each row, as reading XML does.

## [0.5.0] - 2026-12-22

Only COSE signatures with an X.509 certificate change. XML signatures, unsigned
binary certificates and COSE signatures without a certificate keep their format.
0.4.0 can verify the new signatures. To verify older signatures that carry a
certificate, including those from DCC.NET, set `allowLegacyUnprotectedCertificate`.
See [X.509 signer binding](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/cose.md#x509-signer-binding).

### Changed

- Update `@vanaheimr/cose` to `^0.20.0`.
- **Breaking for X.509 users:** Sign `x5chain` in the protected signer header by
  default. Use `certificateBinding: 'x5t'` for a signed SHA-256 leaf thumbprint.
  Verification rejects unbound chains unless `allowLegacyUnprotectedCertificate`
  is explicitly enabled. Set `requireProtectedCertificate` to require a bound
  certificate on every signer. Audit and co-signing reject unbound chains.
  Signatures without certificates retain their encoding.
- Signing rejects a `certificateDer` whose leaf key does not match the signing key.
- Update the bundled `@noble/curves` to 2.5.2 and `@noble/post-quantum` to 0.8.1.
  The `./crypto` bundle no longer contains a second copy of the Noble hash code.

## [0.4.0] - 2026-12-22

To upgrade from 0.3.0 you need Node.js 24.11.0 or newer. The package is ESM only,
and `@vanaheimr/cose` is a new runtime dependency. Existing XML signatures, binary
certificates and COSE signatures keep their format.

### Added

- The offline `dcc-audit` command verifies XML, COSE and reviewer packages with
  pinned policies and local trust profiles. It can sign and replay audit packages
  and emit JSON or CBOR decisions separately from v1 reports.
- Reproducible benchmarks compare twelve workloads for large certificates,
  classical, post-quantum and hybrid COSE, GUM and Monte Carlo. CI compares
  median time and peak RSS on one runner and retains both measurements.
- Versioned audit policies for independent XML, COSE and package verification.
  Pin schemas and trust profiles, enforce signer and warning requirements and
  recompute exact decision rules before issuing a separate acceptance verdict.
- Detached COSE_Sign reviewer signatures over deterministic audit reports and
  portable audit packages with original inputs, AAD, public trust configurations,
  a separately signed manifest and independent certificate replay.
- Machine-readable requirements matrix with implementation and executed test
  references, including both active outcomes for all 98 Schematron checks.
- English and German offline audit guides with signed XML and COSE fixtures,
  a pinned demo key, a guard-band decision and byte-exact JSON and CBOR replay.
- Versioned `DCCAuditReport` with deterministic JSON and CBOR, source and
  schema hashes, optional full XMLDSig and COSE evidence, and exact replay comparison.
- Versioned `DCCTrustProfile` configurations with stable key IDs, SHA-256
  SPKI pins, policy binding and ordered key attempts.
- `DCCMetrologyAudit` records for Type A statistics, GUM, scalar Monte Carlo,
  calibration and guarded MPE checks, and ILAC-G8 decisions.
- Separate integrity, key trust, authentication, policy, XSD and Schematron
  results for XMLDSig and COSE, with per-signer evidence and error codes.
- Limits for signed XML and binary inputs, signature counts, verification attempts,
  sample and simulation sizes, matrix computations and exact numeric tokens.
- Playwright CI tests of both ESM entry points in Chromium, Firefox and WebKit
  with P-384 and ML-DSA-44, embedded keys and tampered documents.
- `DigitalCalibrationCertificate.parseValidated` and strict XML parsing before model conversion, with optional Schematron checks.
- Structured XML, XSD and Schematron findings on `DCCValidationResult` and a typed `DCCValidationError` carrying the failing result.
- Offline differential tests for all 98 checks against 603 independent Saxon/C reference cases.
- `DCCJointConformity` and `DCCJointRegion` for correlated properties,
  joint decisions, item and process risks and DCC statements in Node and browsers.
- `DCCDecisionRule` for binary and non-binary ILAC-G8 decisions, reading-dependent
  guards and ordered DCC conformity statements in Node and browsers.
- `DCCConformity` for JCGM 106 decisions, item and process risks, D-SI readings,
  coverage interval bounds and measurement capability in Node and browsers.
- `DCCGum.validateWithMonteCarlo` for adaptive scalar GUM validation under
  JCGM 101 section 8 and `DCCGum.compareIntervals` for D-SI readings in Node and browsers.
- Joint Monte Carlo propagation under GUM Supplement 2 in Node and browsers,
  including adaptive stopping, empirical coverage regions, grid estimates
  and D-SI region export through `DCCMonteCarlo`.
- `DCCMonteCarlo` and `DCCMonteCarloSampler` for fixed and adaptive scalar
  GUM Supplement 1 propagation, correlated Gaussian sampling, empirical
  coverage intervals and D-SI export in Node and browsers.
- `DCCGum` for scalar and joint first-order uncertainty propagation from D-SI
  covariance matrices or standard uncertainties and correlations. Added
  `DCCCalibrationCurve.evaluateCorrelated` for Node and browsers.
- `DSICovarianceMatrix.isPositiveSemidefinite()` with exact arithmetic, support
  for singular matrices and an explicit indeterminate result. Compact XML
  now shares identical units within a covariance column.
- 35 metrological Schematron rules for D-SI intervals, series, uncertainties,
  correlations, covariance and hybrid representations in Node and browsers.
- Offline `DCCSchematron.validate` and `DigitalCalibrationCertificate.validateSchematron`
  for the bundled Vanaheimr 3.4.0-rc.4 profile, with rule IDs, roles, XML paths
  and messages in Node and browsers.

### Security

- Share namespace scopes between XML elements during parsing, exclusive canonicalization, serialization and mCBOR conversion. A document of less than 500 kB could previously exhaust a 2 GB heap within the default limits and before signature verification.
- Match repeated XSD content models and remove indentation in linear time. 5,000 repeated elements previously took more than 30 seconds to validate.

### Fixed

- Name the supported schema version and `allowFinalReleaseVersion` when XSD validation rejects `schemaVersion`. XML signatures now report the required version `3.4.0-rc.4` instead of `Expected DCC 3.4.0`.
- Treat only space, tab, carriage return and line feed as XML whitespace. Other Unicode spaces such as U+00A0 between elements are now XSD errors, and a syntax error outside the root element.
- Reject undeclared namespace prefixes that match `Object.prototype` members, such as `constructor`, and accept a declared `__proto__` prefix.
- Apply the same XSD 1.0 calendar checks in DCC, D-SI and XSD validation. Reject year zero, padded extended years, impossible dates, invalid offsets and non-zero fractions at 24:00:00.

### Changed

- Use `@vanaheimr/cose` `^0.19.0` for certificate and detached audit signatures.
  Preserve DCC v1 signing inputs, all 59 algorithm encodings, key providers and
  trust policies. Browser bundlers now also resolve the COSE dependency tree.
  Importing the core entry point loads COSE.TS and `@noble/*`, which takes about
  10 to 20 MiB of additional memory.
- **Breaking:** Publish ESM only. `dist/index.cjs` and `dist/crypto.cjs` are gone. Every supported Node.js version loads the ESM build with `require()`, and projects that used both builds had every class twice. TypeScript projects that compile to CommonJS need `module: node20` or `nodenext`. With `node16` and `node18` they failed with TS1479 before, too.
- Run the package smoke test in CI independently of the platform matrix, and enforce minimum coverage in the nightly run.
- Update `@vanaheimr/metrological-cbor` to `^0.15.0` and raise the Node.js runtime minimum to 24.11.0.
- Unify runtime error handling onto typed `DCCError` subclasses across XMLDSig/key handling (`DCCSignatureError`), COSE/mCBOR (`DCCMcborError`), and GUM/Monte Carlo/calibration/conformity (`DCCMetrologyError`), enforced by ESLint across `src/`.
- Evaluate the `REL-RATIO` Schematron rule (`src/schemas/schematron.ts` and `schemas/v3.4.0/dcc-3.4.0-rc.4.sch`) using exact arbitrary-exponent decimal arithmetic (`src/dsi/exact.ts`) supporting scientific notation (`1e-500`, `1e500000`) without power-of-ten zero expansion.
- Split `src/mcbor/codec.ts` into focused submodules, deduplicate shared exact-decimal helpers in `src/metrology/`, automatically prune unreachable internal `.d.ts` files during build, and omit duplicated inline `sourcesContent` from published sourcemaps (reducing unpacked tarball size by ~28% and `.tgz` size by ~30%).

### Documentation

- Restructure `README.md` with a table of contents, consistent lifecycle vs. metrology/conformity chapters, absolute repository links for npm rendering, and complete coverage of Schematron, `@vanaheimr/dcc/crypto`, `mCBOR-DCC (v1)`, GUM/Monte Carlo, calibration curves, and JCGM 106 / ILAC-G8 conformity; update `AGENTS.md` module map and invariants.
- Describe `src/audit/` and the release status in `README.md`, add COSE, mCBOR-DCC and audit evidence to the scope in `SECURITY.md`, and document the typed error and XML lexical rules in `CONTRIBUTING.md`.

## [0.3.0] - 2026-12-21

### Added

- Lossless `mCBOR-DCC` (v1) binary codec, `COSE_Sign` (CBOR Tag 98) multi-signatures, and XMLDSig bridge, including RFC 9881 `x5chain` exclusion on HashML-DSA and binding of `x5chain` leaf public keys to the `spki` header and verified signing key.
- Evaluate piecewise-linear calibration curves and maximum permissible errors
  from metrological readings or D-SI lists in Node and browsers. Compact
  uncertainty tables now preserve shared `NaN` probability tokens.
- HashML-DSA-44, -65 and -87 with SHA-512, standalone public keys, seed-based
  private keys and XML signatures in browsers and Node.js.
- All twelve RFC 9909 HashSLH-DSA profiles for key exchange, signing and
  XML signature verification in browsers and Node.js.

## [0.2.0] - 2026-12-19

### Added

- DCC XML signature creation, co-signing and verification with explicit trust and hybrid policies.
- Optional `@vanaheimr/dcc/crypto` entry for Node and browsers with WebCrypto, Noble, all 18 RFC 10073 profiles, SPKI and encrypted PKCS#8 support.
- TypeDoc API reference build (`npm run docs:api`, `typedoc.json`, `scripts/typedoc/`), integrated into `npm run verify` with strict `notExported` and `invalidLink` checks.
- RFC 10073 hybrid post-quantum + classical XMLDSig signing (`mldsa65-ecdsa-p384-sha512`) and `RequireHybrid` verification in the DC fast-charger calibration showcase (`examples/dc-charger-calibration.ts`).

### Documentation

- Add [`SECURITY.md`](https://github.com/Vanaheimr/DCC.TS/blob/master/SECURITY.md), [`CONTRIBUTING.md`](https://github.com/Vanaheimr/DCC.TS/blob/master/CONTRIBUTING.md), and [`CODE_OF_CONDUCT.md`](https://github.com/Vanaheimr/DCC.TS/blob/master/CODE_OF_CONDUCT.md).
- Link the cross-implementation conformance suite [`Vanaheimr/DCCConformanceTests`](https://github.com/Vanaheimr/DCCConformanceTests) (DCC.TS, DCC.NET, PTB `dcclib`, PTB `dcc-js`) from the README, including a CI badge.

## [0.1.0] - 2026-12-19

### Added

- **PTB Digital Calibration Certificate (DCC v3.4.0) Domain Model (`src/dcc/`):**
  - Complete strongly-typed immutable model, XML parser, and deterministic XML serializer for `<dcc:digitalCalibrationCertificate>` (`v3.4.0-rc.4` and optional `3.4.0` release flag), including `<dcc:reportTitle>`, `<dcc:administrativeData>` (order-independent `xs:all` parsing, `refTypeDefinition/release`, recursive `subItems`, `statements`), `<dcc:measurementResults>` (`measurands`, `@listDimension` tensor lists, `uncertainties` with `relativeUncertainty` & `formulaUncertainty`, `formulas`, `measuringEquipments`, `influenceConditions`), `<dcc:comment>`, `<dcc:document>` (pure-JS Base64), and `<ds:Signature>`.
- **PTB Digital System of Units (D-SI v2.3.0) Domain Model (`src/dsi/`):**
  - Full coverage of all 11 D-SI v2.3.0 quantity & list types (`DSIReal`, `DSIRealInterval`, `DSIConstant`, `DSIComplex`, `DSIHybrid`, `DSIRealList`, `DSIRealListXmlList`, `DSIRealIntervalXmlList`, `DSIComplexList`, `DSIComplexListXmlList`, `DSIList`) and all univariate, bivariate, and multivariate GUM uncertainty models (`DSIStandardMU`, `DSIExpandedMU`, `DSICoverageIntervalMU`, `DSIDependenciesMU`, `DSICovarianceMatrix`, `DSIRegionMU`, `DSIMultiDependenciesMU`), plus BIPM SIDF and QUDT v3 PIDs.
- **Zero-Dependency Offline XML Parser & XSD 1.0 Validator (`src/xml/`, `src/schemas/`):**
  - Security-hardened XML 1.0 parser (rejecting DTD/XXE/entity expansion with `ERR_XML_DTD_PROHIBITED` and enforcing depth/attribute/length limits) and deterministic XML writer.
  - Self-contained offline XSD 1.0 validator embedding `dcc.xsd` (`v3.4.0-rc.4`), `SI_Format.xsd` (`v2.3.0`), and `xmldsig-core-schema.xsd`.
- **`@vanaheimr/metrological-cbor` (IANA CBOR Tag 44252) & Eichrecht Integration (`src/metrology/`):**
  - Lossless arbitrary-precision `DecimalNumber` (`bigint`) conversion across all 50 standard units and 24 SI prefixes without binary floating-point rounding.
  - `toDSIHybridWithCoherentSI` pairing non-SI legal-metrology units (`kWh`, `Wh`, `MWh`, `Ah`, `mAh`, `t`, `l`, `min`, `h`, `d`) with coherent SI units.
  - Exact `bigint` GUM compatibility verification (`DSIReal.isCompatibleWith`) and Newton-Raphson Type A sample statistics (`computeExactSampleStatistics`, `samplesToDSIReal`).
  - Whole-certificate JSON and CBOR Tag 44252 projection (`projectCertificateToJson`, `encodeCertificateProjectionToMcbor`, `decodeCertificateProjectionFromMcbor`).
- **Dual Neutral Build & Verification Suite:**
  - Dual ESM (`dist/index.js`) + CommonJS (`dist/index.cjs`) + TypeScript declarations (`dist/index.d.ts`) running identically in Node.js `>= 22.18` and Browsers (verified inside a zero-Node-global V8 VM sandbox and `fast-check` property-based test suite).

[Unreleased]: https://github.com/Vanaheimr/DCC.TS/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/Vanaheimr/DCC.TS/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/Vanaheimr/DCC.TS/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Vanaheimr/DCC.TS/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Vanaheimr/DCC.TS/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Vanaheimr/DCC.TS/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Vanaheimr/DCC.TS/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Vanaheimr/DCC.TS/releases/tag/v0.1.0
