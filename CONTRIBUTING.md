# Contributing

Thank you for considering a contribution. `@vanaheimr/dcc` implements the PTB
Digital Calibration Certificate (DCC v3.4.0) and Digital System of Units
(D-SI v2.3.0) standards together with IANA CBOR Tag 44252
([`@vanaheimr/metrological-cbor`](https://github.com/Vanaheimr/MetrologicalCBOR.TS)),
which legal metrology and calibration laboratories depend on. Several rules
below are stricter than in an ordinary TypeScript project because a silently
altered number or unit here is worse than a missing feature.

## Getting started

The published library supports Node.js 24.11.0 and later. For development,
use Node.js 24.11.0 or later in the 24.x line, or Node.js 26 or later,
to satisfy the `tsup` build requirement.

```bash
npm ci
npm run verify
npm run examples
```

`npm run verify` runs the embedded schema and traceability checks, both TypeScript checks
(Node and browser with DOM types and no Node globals), ESLint, the ESM build, all
unit, XSD and Schematron conformance, fuzzing and browser-VM bundle tests, and the TypeDoc API
reference build — the same sequence as CI. Run it before opening a pull request.

## Maintaining the audit matrix

Edit `scripts/traceability/requirements.json` for curated requirements. Keep stable IDs,
state the exact behavior and explain any partial or unsupported feature. Reference
top-level declarations as `src/file.ts#symbol` and named Vitest cases as
`tests/file.test.ts#title`. Use `suite :: title` for a title shared across suites.
The Schematron rows come from the embedded profile and independent Saxon/C corpus.
After changing a mapped behavior or reference, run `npm run generate:traceability`
and inspect the diff in [the matrix](docs/audit/traceability.json). Never edit generated rows.
`npm run check:traceability` checks source references and freshness. The full
`npm run verify` also requires passing executions, including all reference vectors.
Keep the [English](docs/audit/README.md) and [German](docs/audit/README.de.md)
audit guides in sync. Review any change to expected report digests independently.

## Project language

English, everywhere: code, identifiers, JSDoc comments, error messages,
documentation, commit messages, issues and pull requests.

## Non-negotiable rules

1. **No binary floating point in metrological values (`src/dsi/`,
   `src/metrology/`, `src/schemas/schematron*.ts`).** Never use `parseFloat`, `Number.parseFloat`, `Math.*`,
   `Number.EPSILON`, or lossy IEEE-754 `number` conversions for measurement
   values, interval bounds, covariance entries, uncertainties, or unit scaling
   (enforced by `eslint.config.js`). Every numeric quantity is represented with
   `@vanaheimr/metrological-cbor` `DecimalNumber` and `bigint`, maintaining
   mCBOR Clause 3.1 canonical form (`decimal(mantissa, exponent)` always has
   `exponent < 0`; values with `exponent >= 0` normalize to `integer(...)`).

2. **The written decimal scale is metrological data, and prefix folding must
   respect exponents.** `"800.00"` and `"800"` denote the same magnitude at
   different measurement resolutions, and both must survive XML ⇄ D-SI ⇄ CBOR
   Tag 44252 round-trips unchanged. When bridging between D-SI and mCBOR,
   always check `canFoldDSIPrefix(unit)` — in D-SI `\kilo\metre\tothe{2}` means
   $(\text{km})^2 = 10^6\,\text{m}^2$, whereas an mCBOR prefix scales the whole
   reading ($10^p \cdot u$).

3. **Platform-neutral runtime (`Node >= 24.11.0` & Browsers).** Never import
   `node:*` modules or reference `Buffer`, `process`, or `__dirname` inside
   `src/`. Both `tsc --noEmit -p tsconfig.browser.json` and the zero-Node-global
   V8 VM sandbox in `tests/bundle.test.ts` must pass, and
   the only direct runtime dependencies are `@vanaheimr/metrological-cbor`
   and `@vanaheimr/cose`. Keep the [DCC signature profiles](docs/cose.md)
   byte compatible when updating either dependency.

4. **Hardened offline XML and generated XSD schemas.** `parseXml` strictly
   prohibits `<!DOCTYPE` and `<!ENTITY` declarations (`ERR_XML_DTD_PROHIBITED`,
   zero external entity resolution), and `DCCSchema.validate` operates
   completely offline. The bundled XSD files in `schemas/v3.4.0/` are the
   single source of truth; `src/schemas/v3.4.0.generated.ts` is produced by
   `npm run generate:schemas` and verified by `npm run check:schemas`. Never
   hand-edit the generated file.

5. **Schema-aware mCBOR JSON projection.** Never apply blind `'auto'` reading
   detection across free-text certificate fields. Keep path predicates (such as
   `isProjectedReadingPath` in `src/metrology/cborJson.ts`) schema-aware so
   prose strings like `"1 h"` are never misencoded as CBOR Tag 44252 readings.

6. **Typed errors only.** Never throw a bare `Error`, `RangeError` or `TypeError`
   inside `src/` (enforced by `eslint.config.js`). Throw the matching `DCCError`
   subclass (`DCCXmlError`, `DCCSchemaError`, `DSIError`, `DCCModelError`,
   `DCCMcborError`, `DCCSignatureError`, `DCCAuditError`, `DCCMetrologyError`)
   with a machine-readable `DCCErrorCode`.

7. **XML lexical rules, not JavaScript ones.** `trim()` and `\s` also match
   characters such as U+00A0 that XML treats as text. Use the helpers in
   `src/xml/scope.ts` for blank text and namespace bindings, and never copy the
   complete namespace scope for each element.

## Tests and cross-implementation conformance

- Every normative schema rule or metrology bridge behaviour belongs in a unit
  test alongside negative tests for inputs that must be rejected.
- `tests/fuzz/roundtrip.test.ts` exercises property-based round-trips across
  D-SI XML, DCC XML, and mCBOR Tag 44252 (`DCC_PROPERTY_SEED`, `DCC_FUZZ_RUNS`).
- `tests/bundle.test.ts` executes the built ESM bundle inside a sterile V8 VM
  context without `Buffer`, `process`, `require`, or Node globals, and checks
  the `npm pack --dry-run` file manifest.
- Cross-implementation XML interoperability with
  [`Vanaheimr/DCC.NET`](https://github.com/Vanaheimr/DCC.NET), PTB `dcclib`,
  and PTB `dcc-js` is verified in
  [`Vanaheimr/DCCConformanceTests`](https://github.com/Vanaheimr/DCCConformanceTests).
  Changes to XML serialization or the bundled XSDs must remain compatible with
  that suite.

### Reproducing the Schematron reference

`npm test` replays `tests/assets/schematron-reference.json.gz` offline. It binds
the SVRL findings to the SHA-256 of the bundled profile and checks each rule
with a finding and with an active context that produces no finding.
The corpus includes 600 shared documents, a missing-version case and two
scientific-notation controls for `REL-RATIO`.

For independent regeneration, place `DCCConformanceTests` at commit
`f166b170034b6f7bed59a28577bca228f13320ea` beside this checkout. Initialize
its `libs/dcclib` submodule (`14cb81a8cc5052d19574ae48f73db3c8a70562c6`)
and use a Python environment with that suite's `requirements.txt` (Saxon/C
13.1.1). The script compiles this repository's profile. It never uses the
TypeScript validator to produce expected results.

```bash
python -B scripts/schematron-reference.py
# After intentionally changing the profile or vectors, review and refresh the corpus.
python -B scripts/schematron-reference.py --write
npm test -- tests/schemas/schematronReference.test.ts
```

## Documentation

- Exported classes, functions, interfaces, and types carry JSDoc comments
  explaining their metrological or structural role. `npm run docs:api` builds
  the TypeDoc API reference into `docs/api/`.
- TypeDoc's `notExported` and `invalidLink` checks are enabled and treated as
  errors (`treatValidationWarningsAsErrors: true`), so broken `{@link}` tags or
  types reachable from the public API without being exported fail `verify`.
  `notDocumented` is intentionally disabled so repetitive union/DTO property
  warnings do not drown out real API surface defects.
- Examples under `examples/` are executed in CI (`npm run examples` and
  `tests/examples.test.ts`) so they cannot rot silently.

## Commits and pull requests

- Keep each pull request focused on one logical change.
- Sign off commits (`git commit -s`).
- Record user-visible changes in `CHANGELOG.md` under `## [Unreleased]`.
- Add the project's `Apache-2.0` license header (`GraphDefined GmbH`) to new
  source, test, script, and example files. Bundled PTB and W3C XSD files in
  `schemas/v3.4.0/` retain their upstream `LGPL-3.0` and W3C notices as
  documented in [NOTICE](NOTICE).

## Security

Please report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## License

By contributing you agree that your contributions are licensed under the
Apache License 2.0, as described in [LICENSE](LICENSE).
