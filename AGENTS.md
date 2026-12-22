# AGENTS.md — `@vanaheimr/dcc` (`Vanaheimr/DCC.TS`)

Guidelines and invariants for AI coding agents working in this repository.

## 1. Project Overview

- **Package:** `@vanaheimr/dcc` — pure TypeScript implementation of the **PTB Digital Calibration Certificate (DCC v3.4.0, bundled `schemaVersion="3.4.0-rc.4"`)** and **Digital System of Units (D-SI v2.3.0)** standards, supporting both **DCC-XML (W3C XMLDSig)** and **deterministic binary `mCBOR-DCC (v1)` (RFC 9052 `COSE_Sign` CBOR Tag `98`)**.
- **Public Entry Points:**
  - `.` (`src/index.ts` → `dist/index.{js,d.ts}`) — core DCC/D-SI domain models, hardened XML/XSD/Schematron validators, `DCCXmlSignature` & `DCCMcborSignature` signers/verifiers, `mCBOR-DCC` codec, and GUM/Monte Carlo/calibration/conformity/Eichrecht metrology (direct dependencies `@vanaheimr/metrological-cbor` and `@vanaheimr/cose`).
  - `./crypto` (`src/crypto.ts` → `dist/crypto.{js,d.ts}`) — optional key generation, SPKI/PKCS#8/encrypted PEM import & export, and cryptographic providers (`DCCKey`), combining WebCrypto with bundled, pinned `@noble/curves`, `@noble/hashes`, and `@noble/post-quantum`.
- **Related Repositories:**
  - [`Vanaheimr/MetrologicalCBOR.TS`](https://github.com/Vanaheimr/MetrologicalCBOR.TS) (`@vanaheimr/metrological-cbor`, IANA CBOR Tag 44252).
  - [`Vanaheimr/COSE.TS`](https://github.com/Vanaheimr/COSE.TS) (`@vanaheimr/cose`) supplies COSE envelopes, headers and signing inputs. Keep direct runtime dependencies limited to these two packages.
  - [`Vanaheimr/DCC.NET`](https://github.com/Vanaheimr/DCC.NET) — the .NET sister implementation (maintain byte-for-byte wire compatibility across canonical DCC-XML, XMLDSig profiles, `mCBOR-DCC (v1)`, and `COSE_Sign` Tag `98`).
  - [`Vanaheimr/DCCConformanceTests`](https://github.com/Vanaheimr/DCCConformanceTests) — cross-implementation DCC 3.4.0-rc.4 conformance suite (DCC.TS, DCC.NET, PTB `dcclib`, PTB `dcc-js`); changes to XML serialization or the bundled XSDs can surface there.
- **Licensing:** Library source files across `src/`, `tests/`, `scripts/`, `examples/`, and `schemas/v3.4.0/dcc-3.4.0-rc.4.sch` use `Apache-2.0` (`GraphDefined GmbH`). Bundled PTB XSD files (`dcc.xsd`, `SI_Format.xsd`) remain under PTB's `LGPL-3.0` (`COPYING.LESSER`), W3C's `xmldsig-core-schema.xsd` under the W3C Software and Document Notice and License, and `@noble/*` bundled into `dist/crypto.*` under `MIT` — all documented in `NOTICE`.
- **Repository Module Map:**

  | Directory / File | Scope |
  | --- | --- |
  | `src/errors.ts` | Typed `DCCError` hierarchy (`DCCXmlError`, `DCCSchemaError`, `DSIError`, `DCCModelError`, `DCCMcborError`, `DCCSignatureError`, `DCCAuditError`, `DCCMetrologyError`) and `DCCErrorCode` union. |
  | `src/xml/` | Zero-dependency, DTD-prohibiting XML 1.0 parser (`parseXml`), deterministic serializer (`serializeXml`), and internal XML whitespace and namespace scope helpers (`scope.ts`). |
  | `src/schemas/` | Embedded XSD + Schematron payloads (`v3.4.0.generated.ts`), structural XSD 1.0 validator (`DCCSchema`), and 98-rule offline semantic/metrological Schematron validator (`DCCSchematron`). |
  | `src/dsi/` | D-SI `v2.3.0` units, PIDs, 11 quantity/list classes, 7 GUM uncertainty classes, and arbitrary-exponent exact decimal & matrix PSD elimination (`exact.ts`). |
  | `src/dcc/` | DCC `v3.4.0` certificate domain model (`certificate.ts`, `administrativeData.ts`, `measurementResults.ts`, `common.ts`). |
  | `src/signatures/` & `src/crypto.ts` | Exclusive XML C14N, XMLDSig signing/co-signing/verification (`DCCXmlSignature`), 59 `DCCSignatureAlgorithm` profiles (`profiles.ts`), ASN.1 DER/PEM/PKCS#8 helpers, and WebCrypto + `@noble/*` key providers (`DCCKey`). |
  | `src/mcbor/` | Modular RFC 8949 deterministic `mCBOR-DCC (v1)` codec (`codec.ts`, `helpers.ts`, `dsi.ts`, `common.ts`, `measurementResults.ts`, `administrativeData.ts`) and RFC 9052 `COSE_Sign` Tag `98` multi-signatures (`signatures.ts`). Keep DCC v1 profile rules in `cose.ts`. |
  | `src/audit/` | Versioned XMLDSig and COSE audit reports, deterministic JSON and CBOR encoding, signer evidence, independent trust configuration, detached reviewer signatures portable audit packages and independently supplied verification and acceptance policies. |
  | `src/metrology/` | mCBOR Tag 44252 & Eichrecht `<si:hybrid>` bridges, `bigint` Type A statistics, calibration curves & MPE (`calibration.ts`), GUM (`gum.ts`), Supplements 1 & 2 Monte Carlo (`monteCarlo.ts`, `monteCarloMath.ts`, `monteCarloJoint.ts`), JCGM 106 & ILAC-G8 conformity (`conformity.ts`, `decisionRule.ts`, `jointConformity.ts`), and schema-aware certificate projections (`cborJson.ts`). |

## 2. Non-Negotiable Architecture & Metrology Invariants

1. **Zero-Float Metrology (`src/dsi/`, `src/metrology/`, `src/schemas/schematron*.ts`):**
   - Never use `parseFloat`, `Number.parseFloat`, `Math.*`, `Number.EPSILON`, or lossy binary IEEE-754 `number` conversions for measurement values, bounds, covariance entries, uncertainties, probabilities, or unit scaling (enforced by `eslint.config.js`).
   - Represent all numeric quantities with `@vanaheimr/metrological-cbor` `DecimalNumber`, `bigint`, or exact arbitrary-exponent decimals (`src/dsi/exact.ts`).
   - Maintain mCBOR Clause 3.1 canonical representation: `decimal(mantissa, exponent)` must always have `exponent < 0`; normalize any result with `exponent >= 0` to `integer(...)`.
   - Preserve significant trailing zeros (e.g. `"800.00"` vs `"800"`) across XML, D-SI, and CBOR Tag 44252 round-trips.
2. **Prefix-Folding Safety:**
   - In mCBOR, `prefix` scales the whole reading ($10^p \cdot u$), whereas in D-SI `\kilo\metre\tothe{2}` means $(\text{km})^2 = 10^6\,\text{m}^2$. Always check `canFoldDSIPrefix(unit)` and scale `DecimalNumber` values/uncertainties to `SIPrefix.None` when the leading unit factor carries an exponent $\ne 1$.
3. **Platform-Neutral Runtime (`Node >= 24.11.0` & Browsers):**
   - Never use `node:*` imports, `Buffer`, `process`, or `__dirname` inside `src/`.
   - Both `tsc --noEmit -p tsconfig.browser.json` and the zero-Node-global V8 VM sandbox in `tests/bundle.test.ts` must pass.
4. **Hardened Offline XML, XSD & Schematron Validation:**
   - `parseXml` must strictly prohibit `<!DOCTYPE` and `<!ENTITY` declarations (`ERR_XML_DTD_PROHIBITED`, zero external entity resolution).
   - Use `DigitalCalibrationCertificate.parseValidated(xml)` or check `DCCSchema.validate(xml)` before parsing incoming XML into the domain model. Model validation checks reserialized data. Include duplicate singleton fields such as two `si:value` children of one `si:real` in negative tests, since parsing can discard the second value.
   - Use `isXmlBlank` and `NamespaceBindings` (`src/xml/scope.ts`) instead of `trim()` or `\s` and per-element copies of the namespace scope. Processing cost must stay near linear within the default limits (`tests/resourceLimits.test.ts`). New XML limits would alter the pinned v1 audit report.
   - `DCCSchema.validate` and `DCCSchematron.validate` must operate completely offline using `src/schemas/v3.4.0.generated.ts` and must never evaluate untrusted XPath expressions. Whenever files in `schemas/v3.4.0/` (`*.xsd`, `*.sch`) change, run `npm run generate:schemas` (verified by `npm run check:schemas`).
5. **Schema-Aware mCBOR JSON Projection:**
   - Never rely on blind `'auto'` reading detection across free-text certificate fields; use schema-aware path predicates (such as `isProjectedReadingPath` in `src/metrology/cborJson.ts`) so prose strings like `"1 h"` are never misencoded as CBOR Tag 44252 readings.
6. **Typed `DCCError` Discipline (`src/**/*.ts`):**
   - Never throw bare `Error`, `RangeError`, or `TypeError` inside `src/` (enforced by `eslint.config.js`).
   - Always throw the appropriate `DCCError` subclass (`DCCXmlError`, `DCCSchemaError`, `DSIError`, `DCCModelError`, `DCCMcborError`, `DCCSignatureError`, `DCCAuditError`, `DCCMetrologyError`) with a machine-readable `DCCErrorCode`.
7. **Clean Modularity & Packaging Discipline:**
   - The tarball thresholds in `tests/bundle.test.ts` (`< 10 MB` unpacked, `< 150` files) are generous safety guardrails against accidental packaging mishaps — **not** an excuse for sloppy architecture, multi-thousand-line monoliths, duplicated helpers, or leaked internal declarations.
   - Split large subsystems into focused, cohesive modules, keep internal helpers out of public barrels (`src/index.ts`, `src/crypto.ts`) so `scripts/finish-build.ts` prunes unreachable internal `.d.ts` files automatically (and strips duplicated inline `sourcesContent` from sourcemaps), and never paper over bloat with manual `!dist/...` negation globs in `package.json` or ad-hoc minification hacks.

## 3. Verification Pipeline

For COSE changes run `tests/cose.test.ts`, `tests/coseCertificates.test.ts` and `tests/auditPackage.test.ts`. Preserve the protected bytes and all 59 algorithm encodings in [the compatibility matrix](docs/cose.md). Do not regenerate the pre-migration hashes from the implementation under test.

Use `npm ci` with Node.js 24.11.0+ in the 24.x line or Node.js 26+ for the build (`tsup` v9). The published package requires Node.js 24.11.0+ to match `@vanaheimr/metrological-cbor` 0.15.0 and `@vanaheimr/cose` 0.20.0. CI installs the tarball on 24.11.0 and exercises both entry points via `import` and `require`. When changing the minimum, update the root engine in both package files, CI, nightly and tag workflows, and the contributor and release documentation.

Before committing or opening a PR, run the full verification gate:

```bash
npm run verify
```

This executes, in order:
1. `npm run check:schemas` — verifies `src/schemas/v3.4.0.generated.ts` matches `schemas/v3.4.0/*.xsd` and `schemas/v3.4.0/dcc-3.4.0-rc.4.sch`.
2. `npm run check:traceability` — verifies implementation symbols, test references and the generated matrix. Edit `scripts/traceability/requirements.json` and run `npm run generate:traceability` when references change.
3. `npm run typecheck` — strict TypeScript check for both Node (`tsconfig.json`) and browser with DOM types and no Node globals (`tsconfig.browser.json`).
4. `npm run lint` — strict `typescript-eslint` (`--max-warnings=0`), including the float ban in `src/dsi/`, `src/metrology/`, and `src/schemas/schematron*.ts` plus the `DCCError`-only throw rule across `src/`.
5. `npm run build` — builds the ESM bundles for `.` and `./crypto`, emits `.d.ts` declarations, deduplicates `sourceMappingURL` comments, strips inline `sourcesContent` from `.map` files, and prunes unreachable internal `.d.ts` files (`scripts/finish-build.ts`). Do not add a CommonJS build, since projects that use both would load every class twice.
6. `npm test` with the traceability reporter — runs all unit, XSD & Schematron conformance, `fast-check` fuzzing (`DCC_PROPERTY_SEED`, `DCC_FUZZ_RUNS`), example, `npm pack --dry-run`, and browser-VM bundle tests.
7. `npm run docs:api` — builds the TypeDoc API reference (including `README.md`) into `docs/api/`, treating unexported public-surface symbols (`notExported`) and broken links (`invalidLink`) as errors.

### Focused checks

- After building, `npm run audit:offline` verifies both signed fixtures and replays the metrology decision. Keep both audit guides in `docs/audit/` aligned.
- Keep the installed Node CLI in `bin/` separate from the browser bundles. Use only public package imports. Run `npm test -- tests/cli.test.ts tests/bundle.test.ts` after a build. Require independent policy and trust pins and preserve the decision exit codes in `docs/audit/cli.md`.
- For workload changes run `npm test -- tests/benchmarks.test.ts` after building. Use the same candidate harness for both revisions as described in `docs/benchmarks.md`. Keep machine-specific measurements outside version control.

- Rebuild with `npm run build` before running `npm test -- tests/bundle.test.ts` separately. The bundle suites skip missing artifacts and can otherwise read stale files.
- For XML or schema changes, run `npm test -- tests/xml tests/schemas tests/schematron.test.ts`. Preserve the distinction between the PTB XSD and the Vanaheimr Schematron profile. Edit the schema sources and regenerate the embedded module. For Schematron changes, regenerate the independent Saxon/C corpus as described in `CONTRIBUTING.md` and review any changed findings.
- For browser, crypto or bundle changes, run `npm run build` and `npm run test:browser`. Install test browsers once with `npx playwright install chromium firefox webkit`. CI runs each engine separately from `npm run verify`.
- For audit changes run `npm test -- tests/audit.test.ts tests/auditPackage.test.ts tests/auditPolicy.test.ts tests/metrology/audit.test.ts`. Preserve deterministic report bytes, derive evidence from the original verification and calculations, and keep caller-provided calculations separate from authenticated data. Never load trust from a report or package under review. Keep certificate and reviewer decisions separate. Preserve the v1 audit wire fixtures and verify both reviewer signatures. Recompute policy decisions from authenticated source readings. Keep the local policy verdict outside the signed report.
- For verification and resource limits, run `npm test -- tests/verification.test.ts tests/resourceLimits.test.ts`. Preserve the distinction between `allValid` and `authenticated`. Test limits on nested inputs and before expensive work.
- For wire format changes, run `npm test -- tests/mcbor.test.ts tests/signatures.test.ts tests/fuzz`. Check fixed expected bytes as well as round trips. Parsing a signed envelope does not authenticate it. Verify the original signed input separately.
- For metrology changes, run `npm test -- tests/dsi tests/metrology` and `npm run examples`. Retain boundary cases for decimal scale, prefixes and decision thresholds.
- `npm run test:coverage` fails below the thresholds in `vitest.config.ts`. The nightly workflow runs it. `npm run verify` does not.
- Record the seed and failing path for property failures. Use `DCC_PROPERTY_SEED` and `DCC_FUZZ_RUNS` to reproduce the run.

## 4. Git & Multi-Remote Push Policy

- Sign off commits (`git commit -s -m "..."`; GPG commit signing is enabled in local git config).
- **Always push to all three configured remotes** whenever pushing commits or tags:
  1. `origin` — `git@github.com:Vanaheimr/DCC.TS.git`
  2. `git1` — `ssh://git@git1.graphdefined.com:5001/Vanaheimr/DCC.TS.git`
  3. `git2` — `ssh://git@git2.graphdefined.com:5002/Vanaheimr/DCC.TS.git`
- **Releases:** Follow `docs/releasing.md`. Tags are signed (`git tag -s vX.Y.Z -m "vX.Y.Z"`) and must match `package.json` `version` and a `## [X.Y.Z]` heading in `CHANGELOG.md` (enforced by `.github/workflows/tag.yml`). Never add npm tokens or publish steps to CI — `npm publish` is a manual maintainer action with MFA.

## 5. Language & Style Conventions

- Keep all source code, identifiers, JSDoc comments, error messages, commit messages, `README.md`, and `CHANGELOG.md` in **English**.
- Communicate with the maintainer in **German** unless requested otherwise.
