# Digital Calibration Certificates for TypeScript

[![CI](https://github.com/Vanaheimr/DCC.TS/actions/workflows/ci.yml/badge.svg?branch=master&event=push)](https://github.com/Vanaheimr/DCC.TS/actions/workflows/ci.yml)
[![Nightly](https://github.com/Vanaheimr/DCC.TS/actions/workflows/nightly.yml/badge.svg)](https://github.com/Vanaheimr/DCC.TS/actions/workflows/nightly.yml)
[![Conformance CI](https://img.shields.io/github/actions/workflow/status/Vanaheimr/DCCConformanceTests/ci.yml?branch=master&label=Conformance%20CI)](https://github.com/Vanaheimr/DCCConformanceTests/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@vanaheimr/dcc.svg)](https://www.npmjs.com/package/@vanaheimr/dcc)

Pure TypeScript implementation of the **PTB Digital Calibration Certificate (DCC v3.4.0)** and **Digital System of Units (D-SI v2.3.0)** standards — supporting both standard **DCC-XML (W3C XMLDSig)** and **100% lossless deterministic binary `mCBOR-DCC (v1)` (RFC 9052 `COSE_Sign` CBOR Tag `98`)** tightly integrated with [`@vanaheimr/metrological-cbor`](https://github.com/Vanaheimr/MetrologicalCBOR.TS) (**IANA CBOR Tag 44252**).

This package is the TypeScript counterpart of [`Vanaheimr/DCC.NET`](https://github.com/Vanaheimr/DCC.NET) (.NET), running identically in **Node.js `>= 24.11.0`** and **modern Browsers / Web Workers / Edge runtimes** without any Node built-in dependencies or third-party XML/XSD parsers.

Cross-implementation interoperability is checked continuously by [`Vanaheimr/DCCConformanceTests`](https://github.com/Vanaheimr/DCCConformanceTests): `@vanaheimr/dcc`, [`DCC.NET`](https://github.com/Vanaheimr/DCC.NET), PTB [`dcclib`](https://gitlab1.ptb.de/d-ptb/dcc/dcclib) (lxml XSD validation), and PTB [`dcc-js`](https://gitlab1.ptb.de/d-ptb/dcc/development/dcc-js) validate shared positive and negative DCC 3.4.0-rc.4 test vectors, and every writer's serialized certificates are read back by the other implementations and re-validated against the PTB XSD.

> **Release status:** This README describes version `0.7.0`. It is ESM only and requires Node.js `>= 24.11.0`.
> The [changelog](https://github.com/Vanaheimr/DCC.TS/blob/master/CHANGELOG.md) lists what changed since `0.6.0`.
> The bundled PTB schema is the release candidate `3.4.0-rc.4`.

## Contents

- [Highlights](#highlights)
- [Installation](#installation)
- [Quick Start](#quick-start)
  1. [Validate an Existing DCC XML Document Offline (XSD and Schematron)](#1-validate-an-existing-dcc-xml-document-offline-xsd-and-schematron)
  2. [Build an Eichrecht DC Fast-Charger Calibration Certificate with `MetrologicalCBOR`](#2-build-an-eichrecht-dc-fast-charger-calibration-certificate-with-metrologicalcbor)
  3. [Sign and Verify a DCC in Node or Browsers](#3-sign-and-verify-a-dcc-in-node-or-browsers)
  4. [Lossless `mCBOR-DCC (v1)`, `COSE_Sign` (Tag `98`), and XMLDSig Preservation](#4-lossless-mcbor-dcc-v1-cose_sign-tag-98-and-xmldsig-preservation)
  5. [Bound Work on Incoming Documents and Simulations](#5-bound-work-on-incoming-documents-and-simulations)
  6. [Reproduce a Verification Report Offline](#6-reproduce-a-verification-report-offline)
- [Metrology, Uncertainty Propagation, and Conformity Assessment](#metrology-uncertainty-propagation-and-conformity-assessment)
  1. [Check a Covariance Matrix for Positive Semidefiniteness](#1-check-a-covariance-matrix-for-positive-semidefiniteness)
  2. [Evaluate a Piecewise-Linear Calibration Curve and Maximum Permissible Error](#2-evaluate-a-piecewise-linear-calibration-curve-and-maximum-permissible-error)
  3. [Propagate Correlated Measurement Uncertainties (First-Order GUM)](#3-propagate-correlated-measurement-uncertainties-first-order-gum)
  4. [Scalar Monte Carlo Uncertainty Propagation (GUM Supplement 1)](#4-scalar-monte-carlo-uncertainty-propagation-gum-supplement-1)
  5. [Validate a Scalar GUM Prediction with Adaptive Monte Carlo](#5-validate-a-scalar-gum-prediction-with-adaptive-monte-carlo)
  6. [Multivariate Monte Carlo Propagation of Multiple Outputs (GUM Supplement 2)](#6-multivariate-monte-carlo-propagation-of-multiple-outputs-gum-supplement-2)
  7. [Assess Conformity and Decision Risks (JCGM 106)](#7-assess-conformity-and-decision-risks-jcgm-106)
  8. [Issue and Verify DCC Conformity Statements (ILAC-G8 and JCGM 106)](#8-issue-and-verify-dcc-conformity-statements-ilac-g8-and-jcgm-106)
  9. [Joint Multivariate Conformity Assessment](#9-joint-multivariate-conformity-assessment)
- [Package Architecture](#package-architecture)
- [Development and Verification](#development-and-verification)
- [License](#license)

---

## Highlights

- **Complete PTB DCC v3.4.0 Domain Model (`src/dcc/`)**
  - Strongly-typed immutable classes and lossless XML parser/serializer covering all five root DCC sections:
    - `<dcc:reportTitle>` *(ISO/IEC 17025 report title, new in v3.4.0)*
    - `<dcc:administrativeData>` *(order-independent `xs:all` parsing, canonical PTB serialization, `dcc:release` on `refTypeDefinition`, recursive `subItems`, `statements`)*
    - `<dcc:measurementResults>` *(v3.4.0 `measurands`, `informationSources`, `measurandSpecifications`, `@listDimension` tensor lists, `uncertainties` with `relativeUncertainty` & `formulaUncertainty`, `usedMethods`, `measuringEquipments`, `influenceConditions`)*
    - `<dcc:comment>` *(unregulated `xs:any` extensibility)*
    - `<dcc:document>` *(embedded Base64 binary files such as PDF/HTML without `Buffer`)*
    - `<ds:Signature>` *(W3C XMLDSig envelopes)*
- **Complete PTB D-SI v2.3.0 Domain Model (`src/dsi/`)**
  - All 11 D-SI quantity & list types: `DSIReal`, `DSIRealInterval`, `DSIConstant`, `DSIComplex` (Cartesian & Polar), `DSIHybrid`, `DSIRealList`, `DSIRealListXmlList`, `DSIRealIntervalXmlList`, `DSIComplexList`, `DSIComplexListXmlList`, and recursive `DSIList`.
  - Complete GUM uncertainty model: `DSIStandardMU`, `DSIExpandedMU`, `DSICoverageIntervalMU`, `DSIDependenciesMU`, `DSICovarianceMatrix` (including exact positive-semidefiniteness checking via `isPositiveSemidefinite()`), `DSIRegionMU` (ellipsoidal & rectangular), and `DSIMultiDependenciesMU`.
  - BIPM SIDF & QUDT v3 persistent identifier (PID) support (`DSIUnitPid`, `DSIQuantityKindPid`), including automatic disambiguation of active (`W`), apparent (`VA`), and reactive (`var`) electric power.
- **Zero-Float Arbitrary-Precision Metrology**
  - Every numeric value, interval bound, covariance entry, and uncertainty magnitude is backed by `@vanaheimr/metrological-cbor` `DecimalNumber` (`bigint` mantissa + exact base-10 exponent).
  - Trailing significant zeros (`"800.00"` vs `"800"`) and 20+ digit mantissas survive `CBOR Tag 44252 ⇄ MetrologicalValue ⇄ D-SI XML ⇄ DCC` completely intact.
  - Division-free / `Math.sqrt`-free `bigint` GUM compatibility checks (`DSIReal.isCompatibleWith`) and pure `bigint` Newton-Raphson Type A sample statistics (`computeExactSampleStatistics`, `samplesToDSIReal`).
- **Self-Contained Offline XSD 1.0 & Schematron Validation (`DCCSchema`, `DCCSchematron`)**
  - Embeds the official PTB `dcc.xsd` (`v3.4.0-rc.4`), `SI_Format.xsd` (`v2.3.0`), W3C `xmldsig-core-schema.xsd`, and the 98-rule Vanaheimr `dcc-3.4.0-rc.4.sch` semantic & metrological Schematron profile.
  - Validates element sequences, choices, `xs:all` groups, substitution groups (`si:quantityType`, `si:unitPid`), regex/numeric facets, list types, wildcards (`strict` vs `lax`), document-wide `xs:ID` / `xs:IDREF` / `xs:IDREFS` integrity, D-SI intervals/lists/uncertainties/covariance matrices, and administrative cross-references completely offline (`0` network requests, `0` dynamic XPath evaluation).
  - Hardened XML 1.0 parser prohibiting `<!DOCTYPE>` / `<!ENTITY>` (`ERR_XML_DTD_PROHIBITED`, immune to XXE and Billion Laughs attacks).
- **W3C XMLDSig & Post-Quantum / Hybrid Cryptography (`src/signatures/`, `@vanaheimr/dcc/crypto`)**
  - Policy-driven XMLDSig creation, co-signing, and verification (`DCCXmlSignature`, `RequireAllPresentValid`, `RequirePostQuantum`, `RequireHybrid`) interoperable with `DCC.NET`.
  - Optional `@vanaheimr/dcc/crypto` entry (`DCCKey`) combining WebCrypto and `@noble/*` across **all 59 `DCCSignatureAlgorithm` identifiers** (11 classical ECDSA/EdDSA/RSA profiles, 3 pure ML-DSA, 3 NIST HashML-DSA, 12 pure SLH-DSA, 12 RFC 9909 HashSLH-DSA, and all 18 RFC 10073 Atomic Composites) plus dual classical + post-quantum hybrid co-signing.
- **100% Lossless Binary `mCBOR-DCC (v1)` & RFC 9052 `COSE_Sign` Multi-Signatures (`src/mcbor/`)**
  - Byte-for-byte wire-identical with `DCC.NET` using RFC 8949 §4.2.1 deterministic CBOR (`#6.55799(DccRootMap)`), descriptive `camelCase` text keys (`toMcborJson` / `toMcborJsonText`), and native **CBOR Tag `44252`** scalar readings (`toMcborBytes`, `fromMcborBytes`, `parseAuto`, `toCanonicalXmlString`).
  - Native **RFC 9052 `COSE_Sign` (CBOR Tag `98`)** multi-signatures (`signToMcborBytes`, `signHybridDualToMcborBytes`, `DCCMcborSignature.sign`, `signMulti`, `appendSignature`, `verify`) across all 59 standalone/composite signature algorithms and dual classical + PQ hybrids in Node.js and Browsers.
  - Zero-duplication W3C XMLDSig preservation (`"xmlSignatures"`): `Signed Canonical XML -> COSE_Sign mCBOR -> Standard XML` preserves and re-validates all original XMLDSig signatures without duplicating XML payload bytes.
- **Reproducible Audit Reports, Signed Packages & Acceptance Policies (`src/audit/`)**
  - Deterministic JSON and CBOR verification reports with source and schema hashes, per-signer evidence and exact replay comparison (`DCCAuditReport`), bound to pinned keys (`DCCTrustProfile`).
  - Detached reviewer signatures (`DCCAuditSignature`) and portable evidence packages (`DCCAuditPackage`, [wire format v1](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/package-v1.md)).
  - Independently approved policies that recompute decision rules from the signed readings before accepting a certificate (`DCCAuditPolicy`, [policy v1](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/policy-v1.md)).
- **GUM, Monte Carlo (Supplements 1 & 2), Calibration Curves & Conformity Assessment (`src/metrology/`)**
  - Correlated first-order GUM propagation (`DCCGum`, JCGM 100 & JCGM 102), fixed and adaptive scalar/multivariate Monte Carlo propagation (`DCCMonteCarlo`, JCGM 101 & JCGM 102), and adaptive scalar GUM validation (`DCCGum.validateWithMonteCarlo`, JCGM 101 §8).
  - Piecewise-linear calibration curve interpolation, correlated curve evaluation, and maximum permissible error (MPE) checks (`DCCCalibrationCurve`).
  - Scalar and multivariate conformity decisions, specific/global producer and consumer risks, ILAC-G8 / JCGM 106 guard bands, and verifiable `<dcc:statementMetaData>` generation (`DCCConformity`, `DCCDecisionRule`, `DCCJointConformity`, `DCCJointRegion`).
- **First-Class `@vanaheimr/metrological-cbor` & Legal Metrology (Eichrecht) Bridge (`src/metrology/`)**
  - Bidirectional mapping across all **50 standard mCBOR units** and all **24 SI prefixes** (`\quecto` $10^{-30}$ to `\quetta` $10^{30}$), safely handling `\kilogram` and exponentiated units (`m²`, `m³`).
  - `toDSIHybridWithCoherentSI(...)` pairs legal-metrology units with coherent SI units (`kWh ⇄ MJ`, `Wh ⇄ J`, `MWh ⇄ GJ`, `Ah/mAh ⇄ C`, `t ⇄ kg`, `l ⇄ m³`, `min/h/d ⇄ s`).
  - Whole-certificate projection to JSON and binary CBOR Tag 44252 (`projectCertificateToJson`, `encodeCertificateProjectionToMcbor`, `decodeCertificateProjectionFromMcbor`) using schema-aware reading detection.

---

## Installation

```bash
npm install @vanaheimr/dcc @vanaheimr/metrological-cbor
```

- **Entry points:**
  - `@vanaheimr/dcc` — core DCC/D-SI domain model, XML/XSD/Schematron validators, `DCCXmlSignature` & `DCCMcborSignature` signers/verifiers, `mCBOR-DCC` codec, and GUM/Monte Carlo/calibration/conformity/Eichrecht metrology (direct dependencies `@vanaheimr/metrological-cbor` `^0.16.0` and `@vanaheimr/cose` `^0.21.0`).
  - `@vanaheimr/dcc/crypto` — optional key generation, SPKI/PKCS#8/encrypted PEM import & export, and cryptographic providers (`DCCKey`) backed by standard WebCrypto and bundled `@noble/curves`, `@noble/hashes`, and `@noble/post-quantum`.
- **Module format:** ESM (`dist/index.js`, `dist/crypto.js`) with TypeScript declarations. CommonJS code can load it with `require()`. TypeScript projects that compile to CommonJS need `module: node20` or `nodenext`.
- **Environments:** Node.js `>= 24.11.0`, Browsers, Web Workers, Deno, Cloudflare Workers (`platform: "neutral"`).

---

## Quick Start

### 1. Validate an Existing DCC XML Document Offline (XSD and Schematron)

#### Structural XSD 1.0 Validation and Domain Parsing

Validate the source before model conversion. An invalid input can contain two
`si:value` children in one `si:real`. The unvalidated parser can retain only the
first, and `certificate.validate()` then checks the reconstructed model.

```ts
import { DigitalCalibrationCertificate, DCCValidationError } from '@vanaheimr/dcc';

try {
    const cert = DigitalCalibrationCertificate.parseValidated(dccXmlString);
    console.log(cert.administrativeData.coreData.uniqueIdentifier);
} catch (error) {
    if (error instanceof DCCValidationError) {
        console.error(error.result.findings);
    }
    throw error;
}
```

`parseValidated` requires XSD success. Set `schematron: true` to also require the
Vanaheimr rc.4 profile. XML syntax and limit failures throw `DCCXmlError`.
Domain constraints can still reject an XSD-valid document. Check signatures
separately on the original input.

`parse(xml, { strict: true })` enables the same XSD check. This also applies to
`tryParse` and the XML path of `parseAuto(input, { xml: { strict: true } })`.
Plain `parse` keeps its existing structural behaviour. The XSD option
`allowFinalReleaseVersion: true` accepts `schemaVersion="3.4.0"` against the
bundled rc.4 schema. The separate rc.4 profile and XML signatures still require
`3.4.0-rc.4`.

For diagnostics without constructing a model, use
`DCCSchema.validate(xml, { schematron: true })`. Validation stops at the first
failed stage (XML, XSD, Schematron). Each immutable finding includes `source`,
`code`, `severity` and `message`. Paths use expanded names and one-based indexes.
Source coordinates and expected or actual values are included when available.
The `errors` and `warnings` arrays retain their string format. Informational
reports appear only in `findings`.

#### Semantic and Metrological Schematron Profile (`dcc-3.4.0-rc.4.sch`)

```ts
import { DCCSchema, DCCSchematron } from '@vanaheimr/dcc';

const xsd = DCCSchema.validate(xml);
const semantic = DCCSchematron.validate(xml);
for (const { id, role, location, message } of semantic.findings) {
    console.log(id, role, location, message);
}
const accepted = xsd.isValid && semantic.isValid;
```

In Node and browsers the validator runs offline using the 98 rules of the
[Vanaheimr profile](https://github.com/Vanaheimr/DCC.TS/blob/master/schemas/v3.4.0/dcc-3.4.0-rc.4.sch). The predicates are
implemented in TypeScript. The embedded profile supplies messages, roles,
code lists and spacing selectors. `DCCSchematron.getProfileSource()` returns
the source for independent validation. Only errors make `isValid` false.
The profile is specific to rc.4 and does not execute user-supplied XPath.

Metrology checks cover interval boundaries, coverage, real and complex lists,
uncertainty contributions, correlations, covariance matrices and hybrid units.
The validator uses exact decimal comparisons for finite values and checks
the entire covariance matrix for positive semidefiniteness.
Use original XML to diagnose empty or reversed intervals. Parsing them as
typed quantities already throws `ERR_DSI_QUANTITY_INVALID`.

Pass original XML for lexical checks, or an `XmlDocument` for an existing tree.
`certificate.validateSchematron()` checks the current model's serialized form.
Malformed XML, DTDs and foreign roots throw. Use the existing XSD validator
separately for structure and datatypes. A Schematron verdict alone cannot
establish XSD validity, signature validity or PTB certification.

---

### 2. Build an Eichrecht DC Fast-Charger Calibration Certificate with `MetrologicalCBOR`

```ts
import { parseDecimal, uncertainty } from '@vanaheimr/metrological-cbor';
import {
    DCCData,
    DCCIdentification,
    DCCItem,
    DCCMeasurementResult,
    DCCQuantity,
    DCCResult,
    DCCSoftware,
    DigitalCalibrationCertificate,
    encodeCertificateProjectionToMcbor,
    kilowattHours,
    samplesToDSIReal,
    toDSIHybridWithCoherentSI,
    volts,
} from '@vanaheimr/dcc';

// Exact decimal Eichrecht energy reading: (50.000 +/- 0.025) kWh, k=2, p=0.95
const energyReading = kilowattHours('50.000', {
    uncertainty: uncertainty({
        magnitude:           parseDecimal('0.025'),
        coverageFactor:      parseDecimal('2'),
        coverageProbability: parseDecimal('0.95'),
        distribution:        'normal',
    }),
});

// Coherent SI + legal unit <si:hybrid>: [180.000 MJ, 50.000 kWh]
const hybridEnergy = toDSIHybridWithCoherentSI(energyReading);

// GUM Type A statistical evaluation from repeated 800 V measurements (pure BigInt arithmetic)
const certifiedVoltage = samplesToDSIReal(
    ['800.01', '799.99', '800.00', '800.02', '799.98'],
    '\\volt',
    { decimalPlaces: 4, coverageFactor: '2', coverageProbability: '0.95' },
);

const cert = new DigitalCalibrationCertificate({
    reportTitle: { de: 'Kalibrierschein', en: 'Calibration Certificate' },
    administrativeData: {
        dccSoftware: [new DCCSoftware({ name: '@vanaheimr/dcc', release: '0.7.0' })],
        coreData: {
            countryCodeISO3166_1:      'DE',
            usedLangCodeISO639_1:      ['de', 'en'],
            mandatoryLangCodeISO639_1: ['de'],
            uniqueIdentifier:          'DCC-VANAHEIMR-2026-0042',
            beginPerformanceDate:      '2026-12-19',
            endPerformanceDate:        '2026-12-19',
            performanceLocation:       'laboratory',
        },
        items: [
            new DCCItem({
                name:            '400 kW DC Fast Charger',
                identifications: [new DCCIdentification({ issuer: 'manufacturer', value: 'HPC-400-42' })],
            }),
        ],
        calibrationLaboratory: {
            contact: { name: 'GraphDefined Metrology Lab', location: { city: 'Jena', countryCode: 'DE' } },
        },
        respPersons: [{ person: { name: 'Dr.-Ing. Metrologe' }, mainSigner: true }],
        customer:    { name: 'EV Operator GmbH', location: { city: 'Berlin', countryCode: 'DE' } },
    },
    measurementResults: [
        new DCCMeasurementResult({
            name:    'DC Calibration',
            results: [
                new DCCResult({
                    name: '800 V Load Point',
                    data: new DCCData([
                        new DCCQuantity({ id: 'q_u', name: 'DC Voltage', value: certifiedVoltage }),
                        new DCCQuantity({ id: 'q_e', name: 'Transferred Energy', value: hybridEnergy }),
                    ]),
                }),
            ],
        }),
    ],
});

// 1. Offline PTB XSD 1.0 validation
console.log(cert.validate().isValid); // true

// 2. Deterministic XML 1.0 output
const xml = cert.toXmlString();

// 3. Compact binary CBOR Tag 44252 projection
const mcborBytes = encodeCertificateProjectionToMcbor(cert);

// 4. Exact BigInt GUM compatibility check against a live charger reading
const liveVoltage = volts('800.01', { uncertainty: uncertainty({ magnitude: parseDecimal('0.01') }) });
console.log(certifiedVoltage.isCompatibleWith(liveVoltage)); // true
```

This short example is XSD-valid. It does not satisfy the stricter Vanaheimr
Schematron profile, which also expects a software release such as `v0.7.0`
and `usedMethods` and `influenceConditions` for each quantity. Call
`cert.validate({ schematron: true })` to list the findings.

---

### 3. Sign and Verify a DCC in Node or Browsers

The XML signature API is part of the core entry point. Import `@vanaheimr/dcc/crypto` when you need
key generation, import, export or the bundled signature providers. Use a
secure browser context (HTTPS or localhost) with WebCrypto.

```ts
import { DCCXmlSignature, DigitalCalibrationCertificate } from '@vanaheimr/dcc';
import { DCCKey } from '@vanaheimr/dcc/crypto';

async function signAndCheck(xml: string) {
    const certificate = DigitalCalibrationCertificate.parse(xml);
    const signingKey = await DCCKey.generateKey('mldsa44-ecdsa-p256-sha256');
    try {
        const trustedKey = await DCCKey.importSubjectPublicKeyInfo(
            signingKey.algorithm, signingKey.exportSubjectPublicKeyInfo()
        );
        const signed = await certificate.signToXmlString({ signingKey });
        const result = await DCCXmlSignature.verify(signed, {
            trustedKeys: [trustedKey], policy: 'RequireHybrid'
        });
        if (!result.allValid || !result.authenticated) throw Error(result.errors.join(', '));
        return signed;
    } finally {
        signingKey.destroy();
    }
}
```

In a receiving application, obtain trusted keys independently of the XML.
`verify` fails without a key. Passing `importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo`
explicitly enables an integrity check using the embedded SPKI. It cannot
establish the signer's identity. An explicit `trustedKeys` list always takes
precedence, including an empty list. `fromTrustedCertificate` extracts SPKI
from an already trusted X.509 certificate and performs no chain checks.

Both verifiers return independent evidence. For strict document acceptance,
require `result.accepted` and request the full profile. For example, pass
`{ trustedKeys, policy: 'RequireHybrid', validateSchematron: true }`.

| Field | Interpretation |
| --- | --- |
| `integrity` | `valid` if every signature verified, `invalid` on a failed check, `unsigned` for a recognized unsigned document, otherwise `notChecked`. |
| `keyTrust` | `trusted` after verification with the supplied keys, `untrusted` for embedded-only verification, otherwise `notEstablished`. |
| `authenticated` | All signatures verified with caller-trusted keys. Can be true even if a policy or validation check failed. |
| `policyStatus` | Result of the selected signature policy after successful signature verification. |
| `schema`, `schematron` | XSD runs by default for XML and on request for COSE. `validateSchematron: true` requests both in order. A skipped check is `notChecked`. |
| `domainValidity` | `valid` after both XSD and Schematron succeed, `invalid` on either failure, otherwise `notChecked`. |
| `accepted` | Strict document verdict requiring `allValid`, `authenticated` and valid domain checks. The instrument decision remains separate. |
| `signers`, `errorCodes`, `validation` | Evidence in signature order, zero-based trusted key indexes, diagnostic codes and structured validation findings. |
| `allValid` | Compatibility verdict for signatures, policy and requested validation. With embedded keys alone this can be true even when `authenticated` is false. |

The semantic profile checks document rules. Applications still decide whether
the calibration, uncertainty and decision rule are appropriate for the intended use.
A COSE result may expose a decoded certificate even if verification failed.
Check the verdict before using it. To authenticate XML signatures carried inside
a verified COSE payload, verify the restored signed XML separately.

Verify the **original XML string** before parsing or reformatting it. The
supported profile uses one whole-document reference, exclusive canonicalization
without comments, and either the enveloped transform or the fixed XPath Filter
2.0 subtraction of root signatures used by DCC.NET. Schema validation is on by
default. General XPath, external references, nested signatures and processing
instructions are unsupported.

- Use `DCCXmlSignature.sign(xml, { signingKey })` to preserve the input XML.
  To co-sign, set `allowCoSigning: true` on both calls and pass the first
  signed XML directly to the second call. Verify all signatures afterwards.
- Use `certificate.signHybridDualToXmlString(classicalKey, pqKey)` for two
  signatures. `RequireHybrid` accepts a classical plus post-quantum pair or
  one atomic composite. `RequirePostQuantum` also accepts a single PQ key.
  The default `RequireAllPresentValid` accepts any nonempty set of valid signatures.
- `DCCSignatureAlgorithm` lists ECDSA P-256/384/521, Ed25519, Ed448, RSA
  PKCS#1 v1.5 and PSS, ML-DSA-44/65/87, HashML-DSA-44/65/87 with SHA-512,
  twelve pure SLH-DSA variants,
  twelve HashSLH-DSA variants and all
  18 [RFC 10073](https://www.rfc-editor.org/rfc/rfc10073.html) composites.
  The XML binding follows the DCC.NET interoperability profile.
- Use `HashMLDsaAlgorithm` from `@vanaheimr/dcc/crypto` or
  `await DCCKey.generateKey('hash-ml-dsa-65-with-sha512')`. Pass the original
  message and the same optional context to `sign` and `verify`. The library
  applies SHA-512 internally. The DCC.NET/DCC.TS profile uses a `urn:oid:`
  SignatureMethod with the [NIST HashML-DSA OID](https://csrc.nist.gov/projects/computer-security-objects-register/algorithm-registration)
  and a standalone SubjectPublicKeyInfo. Certificate import is excluded for
  these profiles in line with [RFC 9881 §8.3](https://www.rfc-editor.org/rfc/rfc9881.html#section-8.3).
- Use `HashSlhDsaAlgorithm` from `@vanaheimr/dcc/crypto` to select an
  [RFC 9909](https://www.rfc-editor.org/rfc/rfc9909.html) prehash profile,
  for example `await DCCKey.generateKey('hash-slh-dsa-sha2-128f-with-sha256')`.
  Pass the original message and optional FIPS 205 context to `sign` and
  `verify`. XML signatures prehash canonical SignedInfo with an empty
  context. The DCC.NET/DCC.TS profile uses the HashSLH-DSA OID as a
  `urn:oid:` SignatureMethod and SHA-512 for the XML reference digest.
- Automatic selection uses WebCrypto for RSA and NIST ECDSA, and bundled
  Noble code for EdDSA and post-quantum signatures. RSA composites also
  require WebCrypto. Use `DCCKey.fromCryptoKeyPair` for application-held
  WebCrypto keys, including non-extractable private keys. Custom providers
  can implement `DCCSigningKey` and `DCCVerificationKey` directly.
- Exportable keys support raw bytes, SPKI, PKCS#8 and PEM. Use
  `exportEncryptedPkcs8PrivateKeyPem(password)` and
  `DCCKey.importFromPem(algorithm, pem, password)` for password-protected
  private keys (PBES2, PBKDF2-HMAC-SHA256, AES-256-CBC). Protect the
  integrity of stored key files separately. `destroy()` disables a handle
  and clears owned buffers on a best-effort basis.

---

### 4. Lossless `mCBOR-DCC (v1)`, `COSE_Sign` (Tag `98`), and XMLDSig Preservation

For a standalone `DSIReal`, use `encodeDccReading` and `decodeDccReading`.
These functions preserve negative zero at scales 0–28 using a D-SI map with
a text value such as `"-0.00"`. The tag-only `encodeDSIRealToMcbor` rejects
this case. Use `isDSINegativeZero(real.value)` to inspect the sign and
`formatDSIDecimal(real.value)` to recover the signed decimal text. Pass a
string to preserve fractional zeros in both Node.js and the browser.

[`@vanaheimr/cose`](https://github.com/Vanaheimr/COSE.TS) handles COSE headers, envelopes and `Sig_structure` for certificates and detached audit proofs. DCC keeps its [59 signature profiles](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/cose.md), asynchronous key providers and trust policies. Browser builds must resolve both direct dependencies and the transitive `@noble/*` imports of COSE.TS.

With `certificateDer`, DCC signs the entire X.509 chain by default. Choose `certificateBinding: 'x5t'` to bind just the DER leaf by SHA-256. Set `requireProtectedCertificate: true` to require a certificate for every signer. Older unprotected chains now require explicit opt-in. See [X.509 binding and migration](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/cose.md#x509-signer-binding).

```ts
import { DCCMcborSignature, DCCXmlSignature, DigitalCalibrationCertificate } from '@vanaheimr/dcc';
import { DCCKey } from '@vanaheimr/dcc/crypto';

async function bridgeXmlAndMcbor(unsignedXml: string) {
    const cert       = DigitalCalibrationCertificate.parse(unsignedXml);
    const labKey     = await DCCKey.generateKey('mldsa65-ecdsa-p256-sha512');
    const gatewayKey = await DCCKey.generateKey('p256');
    try {
        // 1. Laboratory signs in Canonical DCC-XML Profile
        const signedXml = await cert.signToXmlString({ signingKey: labKey });

        // 2. Convert to deterministic mCBOR-DCC (preserving "xmlSignatures" with 0 duplicated payload bytes)
        //    and wrap inside an RFC 9052 COSE_Sign (CBOR Tag 98) binary envelope
        const parsedSigned = DigitalCalibrationCertificate.parse(signedXml);
        const coseBytes    = await parsedSigned.signToMcborBytes({ signingKey: gatewayKey, kid: 'gw-1' });

        // 3. Verify outer COSE_Sign binary envelope
        const gatewayPub = await DCCKey.importSubjectPublicKeyInfo('p256', gatewayKey.exportSubjectPublicKeyInfo());
        const coseCheck  = await DCCMcborSignature.verify(coseBytes, { trustedKeys: [gatewayPub] });
        if (!coseCheck.allValid || !coseCheck.authenticated || !coseCheck.certificate) throw Error(coseCheck.errors.join(', '));

        // 4. Reconstruct Standard XML and verify the original laboratory XMLDSig signature!
        const reconstructedXml = coseCheck.certificate.toCanonicalXmlString();
        const labPub = await DCCKey.importSubjectPublicKeyInfo(labKey.algorithm, labKey.exportSubjectPublicKeyInfo());
        const xmlCheck = await DCCXmlSignature.verify(reconstructedXml, {
            trustedKeys: [labPub],
            policy:      'RequireHybrid',
        });
        if (!xmlCheck.allValid || !xmlCheck.authenticated) throw Error(xmlCheck.errors.join(', '));
        return coseBytes;
    } finally {
        labKey.destroy();
        gatewayKey.destroy();
    }
}
```

### 5. Bound Work on Incoming Documents and Simulations

| Operation | Default budget and controls |
| --- | --- |
| XML | 16,777,216 UTF-16 code units, depth 128, 250,000 elements, 128 attributes per element. Use `limits` on `parseXml` or `DigitalCalibrationCertificate.parse`, and `xmlLimits` on validation, automatic detection, signing and verification. |
| Binary input | `maxInputBytes` defaults to 32 MiB. CBOR `limits` apply per decoded object, including protected headers and the inner payload. Embedded XML signatures use `xmlLimits` per fragment. For `certificateToMcborJson` and `certificateToMcborJsonText`, place `maxInputBytes`, `maxSignatures`, `xmlLimits` and `limits` under `cbor`. |
| Signatures | `maxSignatures` defaults to 32 per signature list. `maxKeyAttempts` defaults to 256 verification calls across all signers in one verification. |
| Simulation and sample assessment | `limits.maxTrials` defaults to 1,000,000 and `limits.maxValues` to 2,000,000 scalar values, counting all coordinates and both members of paired samples. |
| Matrix and exact arithmetic | Matrix computations and joint outputs support up to 64 dimensions. D-SI decimal and Schematron year tokens may contain up to 4,096 characters each. Calibration tables support 1,000,000 points. |

Structural XML limits apply to prebuilt trees as well as strings. Only
the original source has a measurable input length. COSE signing checks
the encoded envelope as well as its payload. The CBOR defaults are depth
64, 1,000,000 items per object and 16 MiB per text or byte string.

Adaptive simulations reserve the full batch budget before running. For
vector models the first draw determines the actual width. Raise limits only
for workloads you can accommodate. These are operation counts and size
bounds, not timeouts for application-supplied callbacks.
Limit errors use `ERR_XML_LIMIT_EXCEEDED`, `ERR_MCBOR_LIMIT_EXCEEDED`,
`ERR_SIGNATURE_LIMIT_EXCEEDED` or `ERR_METROLOGY_LIMIT_EXCEEDED`.
Verification returns diagnostics in `errorCodes`. Parsing and simulation throw
typed errors.

### 6. Reproduce a Verification Report Offline

For a complete worked example, see the offline audit guides
([English](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/README.md)
and [Deutsch](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/README.de.md))
and the [machine-readable requirements matrix](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/traceability.json).
Run `npm run build` and `npm run audit:offline` in a provisioned checkout.

For your own certificates the installed [offline CLI](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/cli.md)
provides `dcc-audit verify` and `dcc-audit create`. Both require an independently
approved policy fingerprint and local public keys. Run `dcc-audit --help` for
arguments and exit codes. A bare certificate under a policy requiring reviewer
signatures returns `REVIEW_REQUIRED`.

To compare local builds, see the [benchmark guide](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/benchmarks.md).
Run `npm run bench -- --quick` after building to exercise all twelve workloads.

Use `report.result` for the derived `domainValidity` and `accepted` fields.
The serialized version 1 evidence in `report.data.result` stays unchanged.
When using `DCCAuditPolicy`, check `decision.accepted` for the policy verdict.
For example, a valid, authenticated document can satisfy `report.result.accepted`
while the policy rejects a conditional pass or requires reviewer signatures.

Use `DCCAuditReport.verifyXml` with the original UTF-8 bytes, including any
BOM and line endings. A string is hashed as UTF-8. For binary certificates
use `DCCAuditReport.verifyMcbor` with the original COSE envelope and any
external AAD. Keep the originals and the independently trusted configuration.

```ts
import {
    DCCAuditReport, DCCMetrologyAudit, DCCTrustProfile,
    type DCCVerificationKey
} from '@vanaheimr/dcc';

async function audit(original: Uint8Array, labKey: DCCVerificationKey) {
    const keys = [{ id: 'lab-signing-7', key: labKey }];
    const trust = await DCCTrustProfile.create({
        id: 'calibration-lab', revision: '7', policy: 'RequireAllPresentValid', keys
    });
    const calculations = [
        DCCMetrologyAudit.typeA('voltage-1', '\\volt', ['800.00', '800.02'], 3)
    ];
    const options = { trust, calculations, validateSchematron: true };
    const report = await DCCAuditReport.verifyXml(original, options);
    const json = report.toJsonText();
    const cbor = report.toCbor();

    // On replay, load the approved configuration from an independent source.
    const rebound = await DCCTrustProfile.bind(trust.configuration, keys);
    const replay = await DCCAuditReport.verifyXml(original, { ...options, trust: rebound });
    const { allValid, authenticated } = replay.data.result;
    return { json, cbor, accepted: allValid && authenticated && replay.matches(cbor) };
}
```

**Report v1.** `data` is a frozen snapshot. Both encodings carry the same
fields. JSON uses compact text with object keys sorted by UTF-16 code unit.
CBOR uses deterministic map ordering and integer counters. Decimal readings
and arbitrary-size integers are strings. SHA-256 values use lowercase hex.
No clock, random report ID or provider exception text enters the report.
`matches` compares exact JSON text or CBOR bytes. A match can reproduce a
failed verification. Always inspect the verdict separately.

- `source` identifies the original bytes. `schemas` identifies the embedded
  XSD and Schematron texts. `checks` records policy, validation and budgets.
- `payload` identifies canonical XML after signature removal or the COSE
  payload. `signers` records the input to each signature check, the signature,
  XML reference digests or COSE protected headers, and attempted keys. For
  XML the signing input is canonical SignedInfo. For COSE it is Sig_structure.
- The default `evidence: 'digests'` records lengths and hashes. Use
  `evidence: 'full'` only when disclosure of canonical data, signature
  inputs and external AAD is appropriate. Full evidence uses Base64 and
  defaults to a cumulative 16 MiB raw budget (`maxEvidenceBytes`). Repeated
  payloads inside COSE signing inputs count separately.
- Trust configuration v1 binds a profile ID, revision, policy and the
  ordered list of key IDs, algorithms and SHA-256 fingerprints of DER SPKIs.
  Keys are sorted by ID. Store `trust.configuration` and its fingerprint
  `trust.sha256` separately from the evidence. Binding rejects a changed key
  set. Approve a new revision for rotation. Embedded verification keys alone
  establish no trust. The profile performs no X.509 chain or revocation checks.

**Reviewer signatures and portable packages.** `DCCAuditSignature` signs
the exact report CBOR using detached COSE_Sign. `DCCAuditPackage` carries
that proof and a separately signed manifest covering the original input,
COSE AAD, report, both public trust configurations and report proof.
Use different authorized keys for the laboratory and the reviewers.
Every key listed in the reviewer profile must sign. Obtain both profiles
independently when verifying. See the [v1 wire format](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/package-v1.md).

```ts
import {
    DCCAuditReport, DCCAuditPackage, DCCAuditSignature,
    type DCCAuditSigningOptions, type DCCAuditPackageOptions,
} from '@vanaheimr/dcc';

async function issue(original: Uint8Array, report: DCCAuditReport, signing: DCCAuditSigningOptions) {
    // Use either a standalone detached proof or a complete signed package.
    const proof = await DCCAuditSignature.sign(report, signing);
    const packet = await DCCAuditPackage.create(report, original, signing);
    return { proof, packet };
}

async function review(packet: Uint8Array, profiles: DCCAuditPackageOptions) {
    // This example expects schema and profile checks, digest evidence and no calculations.
    const { review, report } = await DCCAuditPackage.verify(packet, profiles, {
        validateSchema: true, validateSchematron: true,
    });
    const result = report.data.result;
    return review.authenticated && result.allValid && result.authenticated;
}
```

For COSE inputs, pass the original `externalAad` alongside the signing options.
`DCCAuditPackage.open` checks both reviewer signatures and returns the evidence
for independent analysis. `verify` also replays the DCC checks and compares the
entire report byte for byte. Supply your own matching settings and recomputed
calculations. A reviewer can sign a negative result. Package verification does
not convert that result into a positive certificate verdict.

**Versioned verification and acceptance.** `DCCAuditPolicy` takes an independently
approved configuration, JSON text or canonical CBOR. It verifies the original bytes,
selects signed D-SI readings and evaluates the specified decision rules. The
[example policy](https://github.com/Vanaheimr/DCC.TS/blob/master/tests/assets/audit/voltage.policy.json)
accepts a conditional pass at the guard boundary. A stricter revision can reject
the same signed report. The local decision includes the policy, source, report
and optional package fingerprints. See the [policy v1 profile](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/audit/policy-v1.md).

```ts
import { DCCAuditPolicy, type DCCAuditPackageOptions } from '@vanaheimr/dcc';

async function evaluatePackage(packet: Uint8Array, profiles: DCCAuditPackageOptions,
                               policyJson: string, approvedDigest: string) {
    const policy = await DCCAuditPolicy.create(policyJson, approvedDigest);
    const { report, decision } = await policy.verifyPackage(packet, profiles);
    return { accepted: decision.accepted, reasons: decision.reasons, certificate: report.data.result };
}
```

A policy requiring reviewers returns `REVIEW_REQUIRED` for direct `verifyXml`
or `verifyMcbor` calls. Trust, parsing and replay errors throw. Treat these
as incomplete checks and never accept on an exception.

**Application calculations.** The example uses illustrative samples.
For a real audit derive the inputs from the verified certificate or the
retained measurement data and use unique trace IDs linked to those inputs.
Regenerate the calculations on replay. A certificate signature does not
cover the report or the supplied calculations. Their values remain visible
even in digest mode and never change the signature verdict.

| DCCMetrologyAudit method | Evidence |
| --- | --- |
| `typeA` | Samples, integer grid, Bessel variance fractions and half-up rounding |
| `gum` | Standard uncertainties, correlations, sensitivities, covariance, variance, coverage factor and root scales |
| `monteCarlo` | Scalar fixed-size simulation, model ID, SplitMix64 seed, grid moments and empirical interval. Archive the exact model and parameters separately. |
| `calibrationMpe` | Calibration points, prefix conversion, interpolation segment, correction, expanded uncertainty and inclusive guarded MPE decision |
| `decision` | ILAC-G8 mode, reading, tolerance, resolved acceptance limits and status |

---

## Metrology, Uncertainty Propagation, and Conformity Assessment

### 1. Check a Covariance Matrix for Positive Semidefiniteness

```ts
import { DSICovarianceMatrix, covarianceComponent } from '@vanaheimr/dcc';

const matrix = new DSICovarianceMatrix([
    [1, 1, 1], [1, 1, -1], [1, -1, 1],
].map(column => column.map(x => covarianceComponent(x, '\\one'))));
const psd = matrix.isPositiveSemidefinite(); // false despite valid pairwise bounds
```

The method uses exact integer elimination in Node and browsers and accepts
singular positive semidefinite matrices. It returns `undefined` when units
cannot be compared or the relative decimal scaling after normalization
exceeds 4,096 places. Use equal units or literal products of the simple
coordinate units. Schematron reports `COV-PSD` for a failed full check and
`COV-PSD-UNKNOWN` for an inconclusive one, including XML containing `NaN`.
Specific errors for negative variance, asymmetry or pairwise bounds take
precedence. Compact XML shares identical units within each column.

---

### 2. Evaluate a Piecewise-Linear Calibration Curve and Maximum Permissible Error

```ts
import { DCCCalibrationCurve } from '@vanaheimr/dcc';
import { formatDecimal, parseMetrologicalValue as read } from '@vanaheimr/metrological-cbor';

const curve = DCCCalibrationCurve.fromMetrologicalVectors(
    [read('(100.00 ±0.02) V, k=2'), read('(300.00 ±0.06) V, k=2')],
    [read('100.10 V'), read('300.30 V')],
);
const live = read('(200.20 ±0.03) V, k=2');
const result = curve.evaluate(live);
console.log(formatDecimal(result.correctedValue.value)); // 200.00 V
console.log(formatDecimal(result.appliedCorrection));    // -0.20 V
const decision = curve.checkConformityAtReading(live, {
    relativeMpePercent: '0.1', includeExpandedUncertainty: true,
});
console.log(decision.isCompliant); // false, 0.20 V exceeds the guarded limit of 0.15 V
```

`fromDSIRealLists` accepts structured and compact D-SI tables. Pair the reference
and indication rows in the same order. The curve sorts pairs by indication after
prefix conversion and rejects duplicates and incompatible units. The correction
is reference minus indication. Results use the live prefix. Out-of-range inputs
throw unless you explicitly call `evaluate(live, true)`, which flags the result
as extrapolated and clamps a negative extrapolated uncertainty to zero.

The model interpolates standard uncertainties and combines independent contributions
in quadrature. A bare magnitude denotes a standard uncertainty. Equal endpoint
coverage factors are retained, otherwise the output uses k = 2. This model does
not account for covariance. Arithmetic uses decimal mantissas and bigint, with
34 extra decimal places for division (half-even) and square roots (nearest).
For a simultaneous reference reading, use the static
`DCCCalibrationCurve.checkMaximumPermissibleError(live, reference, options)`.
The optional absolute floor uses the reference prefix for that comparison.

---

### 3. Propagate Correlated Measurement Uncertainties (First-Order GUM)

The first-order law in [JCGM 100:2008, section 5.2](https://www.bipm.org/documents/20126/20763265/JCGM_100_2008_E.pdf/cb0ef43f-baa5-11cf-3f85-4dcd86f77bd6#page=33)
uses the signed sensitivities at the operating point. Each row of the Jacobian
defines one output. The joint result retains the cross-covariances in
`J U Jᵀ` as described in [JCGM 102:2011](https://www.bipm.org/documents/20126/2071204/JCGM_102_2011_E.pdf).
For example, at 12 V and 2 A the gradients of power and resistance are
`[2, 12]` and `[0.5, -3]`. With standard uncertainties of 0.1 V and 0.02 A
and correlation −0.25, the variances are 0.0736 W² and 0.0076 Ω².
Their covariance is −0.0044 W·Ω.

```ts
import { DCCGum } from '@vanaheimr/dcc';

const model = DCCGum.fromCorrelations(['0.1', '0.02'], [[1, '-0.25'], ['-0.25', 1]]);
const power = model.propagate([2, 12], '2.5');
const joint = model.propagateMany([[2, 12], ['0.5', -3]]);
const cross = joint.covariance[0]?.[1];
```

Use `DCCGum.fromCovariance(matrix)` for a `DSICovarianceMatrix`.
Pass decimal strings, safe integers, bigint or `DecimalNumber`. The same
code runs in Node and browsers. Products and sums are exact. Standard and
expanded uncertainties are rounded independently with 34 guard places.

The covariance and correlation constructors require a symmetric positive
semidefinite matrix. Singular matrices are valid. Correlations require a
unit diagonal even for inputs of zero uncertainty. Use the same input order
throughout and express each derivative in the units of the corresponding
coordinate, including any prefix conversion. An indeterminate D-SI unit
comparison is an error. The default expansion factor is 2. A factor alone
does not determine a coverage probability or distribution.

#### Uncertainty budgets and central coverage

```ts
const inputs = DCCGum.fromCorrelations([1, 2], [[1, 0], [0, 1]]);
const budget = inputs.budgetForProbability([1, -1], [10, 20], '0.95');
// budget.coverage.effectiveDegreesOfFreedom ≈ 27.7778, tableDegreesOfFreedom = 27
// budget.result.coverageFactor ≈ 2.05183
const correlated = model.budget([2, 12], '2');
```

For a single output, each row reports its sensitivity, standard uncertainty,
signed contribution and diagonal variance. Each nonzero covariance appears
once with zero-based indices, correlation and the complete signed cross term.
Allocation splits each pair equally. An allocated fraction can be negative
or exceed one. It is absent when the total variance is zero.

For [JCGM 100, G.6.4](https://www.bipm.org/documents/20126/2071204/JCGM_100_2008_E.pdf)
supply independent contributions and one degree of freedom per input
(1 to 10²⁸, `'INF'` for a known variance). The exact Welch–Satterthwaite
ratio is truncated only for selecting the Student-t factor. With all active
variances known the normal limit allows correlations. Zero output variance
and finite-degree estimates with active cross terms require the fixed-factor
API instead. The caller must assess the distributional assumptions.

`DCCGum.studentFactor(probability, degreesOfFreedom)` accepts central probabilities
from 10⁻¹² through 1 − 10⁻¹². The factor rounds to 16 fractional places.
Use up to 28 decimal places for probabilities and input degrees.

For calibration curves, `evaluateCorrelated(live, correlations, k)` expects one row
and column per point correction in increasing indication order, followed by
the live reading. The knot positions are fixed. Within the selected segment
the sensitivities are `1 − t`, `t` and `Δreference / Δindication`.
At an interior knot the segment on the right supplies the slope. The reported
calibration uncertainty holds the reading fixed, while the combined uncertainty
includes the live contribution and all its cross terms. Extrapolation requires
explicit opt-in. The original `evaluate` method retains its interpolation model.

---

### 4. Scalar Monte Carlo Uncertainty Propagation (GUM Supplement 1)

Use [GUM Supplement 1, JCGM 101:2008](https://www.bipm.org/documents/20126/2071204/JCGM_101_2008_E.pdf#page=38)
when a nonlinear transformation changes the shape of the output distribution.
For example, squaring a uniform input on [−1, 1] gives an expected value
of 1/3 and standard uncertainty of √(4/45). The derivative at zero vanishes.
The following example estimates the shortest 95 % coverage interval.

```ts
import { DCCMonteCarlo, multiplyDecimal, serializeXml } from '@vanaheimr/dcc';

const result = DCCMonteCarlo.propagate(r => {
    const x = r.rectangular(-1, 1);
    return multiplyDecimal(x, x);
}, { trials: 100_000, seed: 42n, interval: 'shortest' });
const xml = serializeXml(DCCMonteCarlo.toDSIReal(result, '\\one').toXml());
```

The model callback returns one scalar per trial. Use consistent coordinate
units and draw each shared input once per trial. The sampler supports normal
(mean and standard uncertainty), rectangular and symmetric triangular inputs
(lower and upper limits). The open-unit uniform draw also supports custom
transforms. For correlated Gaussian inputs, prepare the joint sampler once
from the means and a positive semidefinite D-SI covariance matrix.
Singular matrices are supported. Other dependence models need an explicit
joint sampling function.

The unsigned 64-bit seed selects a reproducible SplitMix64 simulation stream.
The polar Gaussian transform uses integer arithmetic and 24 decimal places
for standardized draws. Results include the sample mean, standard deviation
with divisor M − 1, and empirical interval endpoints. The default is a
probabilistically symmetric interval at p = 0.95. Section 7.7.2 uses a
rounded index gap q = round(pM). The API requires 1 ≤ q < M and chooses
the earliest of tied shortest intervals. No coverage factor is inferred.

Use `DCCMonteCarlo.multivariateNormal(means, covariance)` to prepare a
joint draw, `summarize(samples)` for previously recorded model values and
`adaptive(model, { maxBatches: 20, seed: 42n })` for a bounded adaptive run.
Inspect `converged` and `tolerance` before using the pooled result.
Use decimal strings or exact decimal objects for fractional inputs.
The same synchronous API runs in Node and browsers. Use a Web Worker for
large runs to keep the page responsive. The D-SI export preserves asymmetric
limits in `DSICoverageIntervalMU`.

The adaptive procedure follows section 7.9.4. Each batch contains the larger
of 10,000 and ceil(100 / (1 − p)) trials. It checks the mean, standard
uncertainty and both interval limits against the numerical tolerance derived
from one or two significant digits of the pooled uncertainty. Check the
convergence flag before using a result. An exhausted budget returns the
pooled estimate with a false flag. For identical observations the tolerance
is zero. A fixed trial count provides no convergence guarantee. Results
assume the relevant moments exist. Model exceptions propagate to the caller.
The implementation retains all draws of the output and sorts them for the
interval calculation.

---

### 5. Validate a Scalar GUM Prediction with Adaptive Monte Carlo

[JCGM 101:2008, section 8](https://www.bipm.org/documents/20126/2071204/JCGM_101_2008_E.pdf#page=41)
compares both endpoints of a GUM coverage interval with an adaptive Monte
Carlo interval. Supply the estimate at the operating point, its propagated
uncertainty and a sampler for the same model in the same output unit.
Choose the GUM coverage factor for the requested probability. This example
uses a standard normal input and an approximate 95 % factor of 1.96.

```ts
import { DCCGum } from '@vanaheimr/dcc';

const gumResult = DCCGum.fromCorrelations([1], [[1]]).propagate([1], '1.96');
const check = DCCGum.validateWithMonteCarlo({
    estimate: 0, gumResult, model: r => r.normal(), probability: '0.95',
    significantDigits: 1, maxBatches: 5, seed: 42n,
});
console.log(check.status, check.comparison, check.monteCarloResult.batches);
```

The comparison tolerance δ is half a unit in the last retained place of
the pooled Monte Carlo standard uncertainty, rounded to one or two significant
digits (default two). The simulation uses δ/5 for the mean, standard
uncertainty and both endpoints. A constant sample requires exact agreement.
`comparison` reports the GUM limits, both absolute differences,
`numericalTolerance` and `intervalsAgree`. Check `status` first.

- `validated` means the simulation converged and both differences are ≤ δ.
- `notValidated` means it converged and at least one difference exceeds δ.
- `inconclusive` means the batch budget ran out before convergence.

The outcome applies to this probability and the chosen interval (symmetric
or shortest). `isValidated` is true only in the first case. Tightening the
stopping tolerance can require substantially more draws. Use a Web Worker for long browser runs.

For existing D-SI readings, pass a `si:real` with `si:expandedMU` and
one with `si:coverageIntervalMU` to `DCCGum.compareIntervals`.
Both must use the same unit text and state the same probability strictly
between zero and one. This returns the endpoint comparison only. The XML
does not carry evidence that the Monte Carlo stopping criterion was met.

---

### 6. Multivariate Monte Carlo Propagation of Multiple Outputs (GUM Supplement 2)

[GUM Supplement 2, JCGM 102:2011, sections 7.6–7.8](https://www.bipm.org/documents/20126/2071204/JCGM_102_2011_E.pdf#page=36)
describes the joint evaluation of a vector of measurands. Return at least
two coordinates in the same order on every trial. Here the two outputs
are dependent even though the theoretical correlation is zero.

```ts
import { DCCMonteCarlo as mc, multiplyDecimal, serializeXml } from '@vanaheimr/dcc';

const result = mc.propagateMany(r => {
    const x = r.rectangular(-1, 1);
    return [x, multiplyDecimal(x, x)];
}, { trials: 100_000, seed: 42n });
const xml = serializeXml(mc.toDSIRealList(result, ['\\one', '\\one']).toXml());
```

Use `summarizeMany` for existing paired observations. Results include
means, standard uncertainties, sample covariance (divisor M − 1), correlation
and rank. A constant coordinate has undefined correlations. With singular
covariance the ellipsoid is evaluated on the affine span of the sample.

The default 95 % ellipsoid uses empirical Mahalanobis distances. Set
`region: 'rectangular'` for the maximum absolute standardized
coordinate instead. The common coverage factor is the distance at one-based
rank ceil(pM), with 0 < p < 1. The closed region includes all boundary ties.
`coveredTrials` counts the included points before the factor is rounded.

`adaptiveMany` checks every mean and standard uncertainty, the largest
correlation eigenvalue and the coverage factor after at least eleven batches.
Each batch contains max(10,000, ceil(100 / (1 − p))) trials. Check
`converged` before using the pooled estimates. Rank deficiency or an exhausted
budget without stabilization gives a false flag. All rows stay in memory.
Use a Web Worker for large simulations to keep the UI responsive.

`toDSIRealList` and `toDSIRealListXmlList` export the estimates and
joint region. Use one simple unit per coordinate, including prefixes or
`\one`. Export requires a factor of at least one and a positive semidefinite
covariance after rounding. `smallestRegion` separately approximates a
smallest region on a uniform grid spanning the sample extrema. It returns
occupied cells in descending frequency, resolving ties by first occurrence.
The approximation depends on the number of bins per axis and has no
D-SI region export.

---

### 7. Assess Conformity and Decision Risks (JCGM 106)

`DCCConformity` implements binary decisions for a scalar property under
[JCGM 106:2012, sections 7–9 and Annex A.5](https://www.bipm.org/documents/20126/2071204/JCGM_106_2012_E.pdf).
Use consistent units throughout. Tolerance limits describe permissible
property values. Acceptance limits apply to the measured value. Both include
their endpoints. Omit one side for a one-sided requirement.

```ts
import { DCCConformity } from '@vanaheimr/dcc';

const rule = DCCConformity.guarded({ lower: -1, upper: 1 }, '0.2');
const item = rule.assessNormal('0.9', '0.1');
console.log(item.accepted, item.conformanceProbability, item.specificProducerRisk);

const inspection = DCCConformity.guarded({ lower: '1499.8', upper: '1500.2' }, '0.02');
const risks = inspection.globalNormal(1500, '0.12', '0.04');
```

The first rule accepts readings from −0.8 through 0.8. The reading 0.9 is
rejected even though the probability of conformity is about 84.13 %. This
is the specific producer's risk for that decision. For an accepted item the
specific consumer's risk is 1 − p<sub>c</sub>. Only the applicable risk is populated.

Use the constructor with tolerance limits alone for simple acceptance.
Supply a second set of limits for asymmetric acceptance. `guarded`
uses an absolute width on each bounded side. Positive widths narrow the
acceptance interval, negative widths widen it. Inverted bounds are rejected.

- `assessNormal` takes a measured value, a standard uncertainty and
  an optional posterior mean that defaults to the measured value.
  `assessRectangular` takes a measured value and the support of a
  uniform distribution. Zero spread represents a point mass.
- `assessSamples` counts equally weighted posterior draws inside
  tolerance. `assessInterval` and `assessIntervalReading`
  return probability bounds for a supplied coverage interval. If the
  interval overlaps a limit, the available information may only imply [0, 1].
- `assessNormalReading` requires matching D-SI unit text and an
  explicitly normal `si:standardMU` or `si:expandedMU`. The latter uses
  u = U/k. `assessMpeNormal` preserves an existing MPE decision
  and requires the expansion factor used for that result.
- `measurementCapabilityIndex` returns the two-sided tolerance
  width divided by four times the positive measurement standard uncertainty.

`globalNormal` models a normal population and independent additive normal
measurement error. Its arguments are process mean, process standard deviation,
measurement standard deviation and optional bias (measurement minus property).
In the resistor example above the probabilities of false acceptance and false
rejection are about 0.99 % and 6.90 % of **all** items. `globalSamples`
accepts pairs of property and measured values for other process models.

Normal probabilities use fixed-point arithmetic and truncate tails beyond
12 standard deviations. Item probabilities are rounded to 28 decimal places.
The normal process calculation uses numerical quadrature and reports 18
decimal places. A rounded zero can represent a very small nonzero risk.

---

### 8. Issue and Verify DCC Conformity Statements (ILAC-G8 and JCGM 106)

`DCCDecisionRule` connects [ILAC-G8:09/2019 §4.2](https://sys.global-aci.org/uploads/documents/ILAC_G8_09_2019.pdf#page=9)
and [JCGM 106 §8](https://www.bipm.org/documents/20126/2071204/JCGM_106_2012_E.pdf)
to the DCC 3.4.0-rc.4 statement model. Agree the rule and boundary convention
before measuring. This example uses a guard equal to the expanded uncertainty
of each reading.

```ts
import { DCCConformity, DCCDecisionRule, DCCQuantity, DSIExpandedMU, DSIReal } from '@vanaheimr/dcc';

const rule = new DCCDecisionRule(new DCCConformity({ upper: 1 }), '\\volt', 'nonBinary', 1);
const reading = new DSIReal({
    value: '.85', unit: '\\volt',
    uncertainty: new DSIExpandedMU({ valueExpandedMU: '.2', coverageFactor: 2 }),
});
const quantity = new DCCQuantity({ value: reading, id: 'q1' });
const statement = rule.createStatement([quantity]);  // conditionalPass
const consistent = rule.matches(statement, [quantity]);
```

Use the returned metadata in the administrative statements before signing.
Supply one or more distinct, identified D-SI real quantities in the same
unit. The ordered `refId` tokens correspond to one `dcc:conformity` for a
singleton or the entries of `dcc:conformityXMLList` for multiple readings.

- `binary` accepts both acceptance endpoints. Choose simple limits, fixed
  asymmetric acceptance limits or a guard. A negative guard widens acceptance.
- `nonBinary` uses non-negative inward guards. With upper tolerance T and
  width w > 0, x < T − w gives `pass`, T − w ≤ x ≤ T gives `conditionalPass`,
  T < x ≤ T + w gives `conditionalFail` and x > T + w gives `fail`.
  Mirror this at a lower limit. Zero guard includes the tolerance endpoint.
  These tie choices are part of the agreed convention.
- `passOnly` reports `pass` or `noPass`. `failOnly` reports `noFail` or `fail`.
  These are optional DCC reporting conventions beyond ILAC's four outcomes.

A multiplier uses w = r × U directly from each `si:expandedMU`. Omit it for
fixed limits. An inverted acceptance interval is invalid. The binary limits
returned by `limitsFor` support the separate JCGM 106 risk calculation.

`DCC-Decision/1` in `dcc:convention` is a local description of the mode,
limits, guard and exact unit text. An asterisk denotes an open-ended side.
Verify with the independently agreed rule and ordered quantities.
`matches` checks this description, references, scalar/list shape and
recomputed statuses. Validate the schema and signatures separately.

---

### 9. Joint Multivariate Conformity Assessment

`DCCJointConformity` evaluates at least two properties in a fixed order.
Choose a tolerance region for the property values and, optionally, a
separate acceptance region for the measured vector. Here both readings
are within their individual limits, but 0.8² + 0.8² exceeds 1.

```typescript
import { DCCJointConformity, DCCJointRegion } from '@vanaheimr/dcc';

const box = DCCJointRegion.box([{ lower: -1, upper: 1 }, { lower: -1, upper: 1 }]);
const disk = DCCJointRegion.ellipsoid([0, 0], [[1, 0], [0, 1]]);
const rule = new DCCJointConformity(['\\volt', '\\ampere'], box, disk);
const a = rule.assessSamples(['0.8', '0.8'], [[0, 0], [1, -1], [2, 2]]);
// a.result.accepted === false, a.conformingTrials === 2, a.trials === 3
```

Boxes allow one-sided bounds. Ellipsoids take a center, a positive
semidefinite shape in pairwise product units and a positive radius
(default 1). Both regions include their boundaries. For a singular shape,
the offset from the center must lie in the range of the shape matrix.

Keep complete samples together to preserve dependence. The fraction in
tolerance estimates joint conformance probability. The specific risk is
the probability of nonconformance for an accepted item or conformance
for a rejected one. `meetsProbability` compares the empirical fraction
before rounding. It supplies neither a confidence bound nor a new status.

- `assessMonteCarlo` draws a complete vector from a user model per trial.
  `assessNormal` takes a D-SI covariance with simple coordinate units.
  `assessCorrelatedNormal` takes standard uncertainties and correlations.
- `globalSamples` counts false acceptance and false rejection over all
  (property, measurement) pairs. `globalNormal` simulates a Gaussian
  process with independent additive Gaussian measurement errors and
  optional bias. Each covariance may include correlations.
- `createStatement` references the identified D-SI real quantities in
  coordinate order and sets a single binary `dcc:conformity`. Use
  `matches` with the independently agreed rule to verify that status,
  the ordered references and the local `DCC-Joint/1` convention.
  The convention describes regions and units. It carries no samples
  or risk estimates and is specific to these libraries.

---

## Package Architecture

| Module | Responsibility |
| --- | --- |
| `src/errors.ts` | Typed error hierarchy (`DCCError`, `DCCXmlError`, `DCCSchemaError`, `DSIError`, `DCCModelError`, `DCCMcborError`, `DCCSignatureError`, `DCCAuditError`, `DCCMetrologyError`) with machine-readable `code`, `line`, `column`, and `path`. |
| `src/xml/` | Security-hardened, zero-dependency XML 1.0 parser (`parseXml`) and deterministic namespace-aware serializer (`serializeXml`). |
| `src/schemas/` | Bundled PTB DCC `v3.4.0-rc.4` + D-SI `v2.3.0` + W3C XMLDSig XSDs and 98-rule Vanaheimr Schematron profile (`dcc-3.4.0-rc.4.sch`), structural XSD 1.0 compiler/validator (`DCCSchema`), semantic validator (`DCCSchematron`), and validation result types. |
| `src/dsi/` | Complete PTB D-SI `v2.3.0` domain model (`DSIUnit`, `DSIUnitPid`, `DSIQuantityKindPid`, all 7 GUM uncertainty classes including exact `DSICovarianceMatrix.isPositiveSemidefinite()`, arbitrary-exponent decimal helpers, and all 11 D-SI quantity/list classes). |
| `src/dcc/` | Complete PTB DCC `v3.4.0` certificate domain model (`DigitalCalibrationCertificate`, `DCCAdministrativeData`, `DCCMeasurementResultList`, formulas, lists, uncertainties, contacts, hashes, binary documents). |
| `src/signatures/` & `src/crypto.ts` | W3C XMLDSig canonicalization, signing, co-signing, and verification (`DCCXmlSignature`), plus Node + Browser WebCrypto/Noble key providers (`DCCKey`) across all 59 standalone/composite `DCCSignatureAlgorithm` identifiers. |
| `src/mcbor/` | Modular RFC 8949 deterministic `mCBOR-DCC (v1)` codec (`toMcborBytes`, `fromMcborBytes`, `parseAuto`, `toMcborJson`) and RFC 9052 `COSE_Sign` (Tag `98`) multi-signatures (`DCCMcborSignature` via `@vanaheimr/cose`) with zero-duplication XMLDSig preservation. |
| `src/audit/` | Versioned XMLDSig and COSE audit reports, trust profiles, detached reviewer signatures, portable evidence packages and acceptance policies (`DCCAuditReport`, `DCCTrustProfile`, `DCCAuditSignature`, `DCCAuditPackage`, `DCCAuditPolicy`). |
| `src/metrology/` | `@vanaheimr/metrological-cbor` (IANA CBOR Tag 44252) bridges, Eichrecht `<si:hybrid>` builders, pure `bigint` Type A sample statistics, calibration curves & MPE (`DCCCalibrationCurve`), GUM & Supplements 1/2 Monte Carlo propagation (`DCCGum`, `DCCMonteCarlo`), JCGM 106 / ILAC-G8 conformity & decision rules (`DCCConformity`, `DCCDecisionRule`, `DCCJointConformity`), and schema-aware JSON/mCBOR certificate projections. |

---

## Development and Verification

Building from source with `tsup` v9 requires Node.js 24.11.0 or later in the
24.x line, or Node.js 26 or later. CI also tests the packaged library on
Node.js 24.11.0.

```bash
npm ci

# Regenerate or verify embedded TypeScript XSD + Schematron module
npm run generate:schemas
npm run check:schemas

# Type-check for Node and for browsers with DOM types and no Node globals
npm run typecheck

# Strict ESLint (float ban in src/dsi/, src/metrology/, src/schemas/schematron* + typed DCCError throws)
npm run lint

# Build the ESM bundles with pruned .d.ts declarations
npm run build

# Run unit, XSD/Schematron conformance, fast-check fuzzing, and sterile browser-VM bundle tests
npm test
npm run test:coverage

# Exercise the built ESM bundles with WebCrypto and Noble in real browsers
npx playwright install chromium firefox webkit
npm run test:browser

# Execute the end-to-end DC fast-charger calibration example
npm run examples

# Build the TypeDoc HTML API reference into docs/api/
npm run docs:api

# Full pre-publish verification pipeline
npm run verify
```

Contributions follow [`CONTRIBUTING.md`](https://github.com/Vanaheimr/DCC.TS/blob/master/CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](https://github.com/Vanaheimr/DCC.TS/blob/master/CODE_OF_CONDUCT.md); please report security issues privately per [`SECURITY.md`](https://github.com/Vanaheimr/DCC.TS/blob/master/SECURITY.md). Releases are tagged (signed `vX.Y.Z`) and verified by the read-only [`Tag`](https://github.com/Vanaheimr/DCC.TS/blob/master/.github/workflows/tag.yml) workflow, then published to npm by hand with MFA — see [`docs/releasing.md`](https://github.com/Vanaheimr/DCC.TS/blob/master/docs/releasing.md).

---

## License

- **Library source code & Schematron profile (`schemas/v3.4.0/dcc-3.4.0-rc.4.sch`):** Licensed under the **Apache License 2.0 (`Apache-2.0`)** — Copyright (c) 2026-2027 GraphDefined GmbH. See [`LICENSE`](https://github.com/Vanaheimr/DCC.TS/blob/master/LICENSE) and [`NOTICE`](https://github.com/Vanaheimr/DCC.TS/blob/master/NOTICE).
- **Bundled PTB & W3C XML Schemas (`schemas/v3.4.0/`):** `dcc.xsd` (Copyright (c) 2019–2026 Physikalisch-Technische Bundesanstalt) and `SI_Format.xsd` (Copyright (c) 2018–2026 Physikalisch-Technische Bundesanstalt) are distributed under the **GNU Lesser General Public License v3.0 (`LGPL-3.0`)**; see [`schemas/v3.4.0/COPYING.LESSER`](https://github.com/Vanaheimr/DCC.TS/blob/master/schemas/v3.4.0/COPYING.LESSER). `xmldsig-core-schema.xsd` is distributed under the W3C Software and Document Notice and License.
- **Optional `@vanaheimr/dcc/crypto` entry point:** Bundles `@noble/curves`, `@noble/hashes`, and `@noble/post-quantum` (Copyright (c) Paul Miller) under the **MIT License (`MIT`)**, as documented in [`NOTICE`](https://github.com/Vanaheimr/DCC.TS/blob/master/NOTICE).
