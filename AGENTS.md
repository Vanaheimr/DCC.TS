# AGENTS.md — `@vanaheimr/dcc` (`Vanaheimr/DCC.TS`)

Guidelines and invariants for AI coding agents working in this repository.

## 1. Project Overview

- **Package:** `@vanaheimr/dcc` — pure TypeScript implementation of the **PTB Digital Calibration Certificate (DCC v3.4.0)** and **Digital System of Units (D-SI v2.3.0)** standards.
- **Related Repositories:**
  - [`Vanaheimr/MetrologicalCBOR.TS`](https://github.com/Vanaheimr/MetrologicalCBOR.TS) (`@vanaheimr/metrological-cbor`, IANA CBOR Tag 44252) — the **only** permitted runtime dependency.
  - [`Vanaheimr/DCC.NET`](https://github.com/Vanaheimr/DCC.NET) — the .NET sister implementation.
  - [`Vanaheimr/DCCConformanceTests`](https://github.com/Vanaheimr/DCCConformanceTests) — cross-implementation DCC 3.4.0-rc.4 conformance suite (DCC.TS, DCC.NET, PTB `dcclib`, PTB `dcc-js`); changes to XML serialization or the bundled XSDs can surface there.
- **Licensing:** Library source files use `Apache-2.0` (`GraphDefined GmbH`, matching file headers across `src/`, `tests/`, `scripts/`, `examples/`). Bundled PTB XSD files in `schemas/v3.4.0/` remain under PTB's `LGPL-3.0` (`COPYING.LESSER`) and W3C's software/document license, documented in `NOTICE`.

## 2. Non-Negotiable Architecture & Metrology Invariants

1. **Zero-Float Metrology (`src/dsi/`, `src/metrology/`):**
   - Never use `parseFloat`, `Number.parseFloat`, `Math.*`, `Number.EPSILON`, or lossy binary IEEE-754 `number` conversions for measurement values, bounds, covariance entries, uncertainties, or unit scaling (enforced by `eslint.config.js`).
   - Represent all numeric quantities with `@vanaheimr/metrological-cbor` `DecimalNumber` and `bigint`.
   - Maintain mCBOR Clause 3.1 canonical representation: `decimal(mantissa, exponent)` must always have `exponent < 0`; normalize any result with `exponent >= 0` to `integer(...)`.
   - Preserve significant trailing zeros (e.g. `"800.00"` vs `"800"`) across XML, D-SI, and CBOR Tag 44252 round-trips.
2. **Prefix-Folding Safety:**
   - In mCBOR, `prefix` scales the whole reading ($10^p \cdot u$), whereas in D-SI `\kilo\metre\tothe{2}` means $(\text{km})^2 = 10^6\,\text{m}^2$. Always check `canFoldDSIPrefix(unit)` and scale `DecimalNumber` values/uncertainties to `SIPrefix.None` when the leading unit factor carries an exponent $\ne 1$.
3. **Platform-Neutral Runtime (`Node >= 22.18` & Browsers):**
   - Never use `node:*` imports, `Buffer`, `process`, or `__dirname` inside `src/`.
   - Both `tsc --noEmit -p tsconfig.browser.json` and the zero-Node-global V8 VM sandbox in `tests/bundle.test.ts` must pass.
4. **Hardened Offline XML & XSD Validation:**
   - `parseXml` must strictly prohibit `<!DOCTYPE` and `<!ENTITY` declarations (`ERR_XML_DTD_PROHIBITED`, zero external entity resolution).
   - `DCCSchema.validate` must operate completely offline using `src/schemas/v3.4.0.generated.ts`. Whenever files in `schemas/v3.4.0/` change, run `npm run generate:schemas` (verified by `npm run check:schemas`).
5. **Schema-Aware mCBOR JSON Projection:**
   - Never rely on blind `'auto'` reading detection across free-text certificate fields; use schema-aware path predicates (such as `isProjectedReadingPath` in `src/metrology/cborJson.ts`) so prose strings like `"1 h"` are never misencoded as CBOR Tag 44252 readings.
6. **Clean Modularity & Packaging Discipline:**
   - The tarball thresholds in `tests/bundle.test.ts` (`< 10 MB` unpacked, `< 150` files) are generous safety guardrails against accidental packaging mishaps — **not** an excuse for sloppy architecture, multi-thousand-line monoliths, duplicated helpers, or leaked internal declarations.
   - Split large subsystems into focused, cohesive modules, keep internal helpers out of public barrels (`src/index.ts`, `src/crypto.ts`) so `scripts/finish-build.ts` prunes internal `.d.ts` files automatically, and never paper over bloat with manual `!dist/...` negation globs in `package.json` or ad-hoc minification hacks.

## 3. Verification Pipeline

Before committing or opening a PR, run the full verification gate:

```bash
npm run verify
```

This executes, in order:
1. `npm run check:schemas` — verifies `src/schemas/v3.4.0.generated.ts` matches `schemas/v3.4.0/*.xsd`.
2. `npm run typecheck` — strict TypeScript check for both Node (`tsconfig.json`) and DOM/Node-free Browser/Neutral (`tsconfig.browser.json`).
3. `npm run lint` — strict `typescript-eslint` (`--max-warnings=0`), including the float ban in `src/dsi/` and `src/metrology/`.
4. `npm run build` — builds dual ESM (`dist/index.js`) + CJS (`dist/index.cjs`) + `.d.ts` declarations and deduplicates `sourceMappingURL` comments (`scripts/finish-build.ts`).
5. `npm test` — runs all unit, XSD conformance, `fast-check` fuzzing (`DCC_PROPERTY_SEED`, `DCC_FUZZ_RUNS`), example, `npm pack --dry-run`, and browser-VM bundle tests.
6. `npm run docs:api` — builds the TypeDoc API reference into `docs/api/`, treating unexported public-surface symbols (`notExported`) and broken `{@link}` tags (`invalidLink`) as errors.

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
