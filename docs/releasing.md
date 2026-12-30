# Releasing `@vanaheimr/dcc`

Publishing is a maintainer's action, by hand, with multi-factor authentication,
from a trusted machine. **No credential that can publish this package exists in
this repository, and none should.** This follows the same policy as the sister
package [`@vanaheimr/metrological-cbor`](https://github.com/Vanaheimr/MetrologicalCBOR.TS/blob/master/docs/releasing.md).

## Why it is not automated

An npm automation token — the kind an unattended workflow needs — is a bearer
secret that bypasses two-factor authentication by design. Anything that can
read the repository's secrets could publish: a compromised workflow, a
malicious build-time dependency, or a pull request that changes a workflow
file. For a library that reads and writes legally relevant calibration data,
that trade is made in the other direction: unattended releases (and npm
provenance with them) are given up, and publishing keeps requiring a human
holding a second factor.

If npm **trusted publishing** (OIDC, no stored secret) is configured for the
`@vanaheimr` scope later, that is the setting to revisit.

## What the tag workflow does, and what it does not

[`.github/workflows/tag.yml`](https://github.com/Vanaheimr/DCC.TS/blob/master/.github/workflows/tag.yml)
runs on every `v*` tag. It has `contents: read` and no secrets, so it
*cannot* publish. It

1. refuses the tag if it does not match the `version` in `package.json`;
2. refuses the commit if `CHANGELOG.md` has no heading for that version;
3. runs `npm run verify` on the minimum supported Node.js version (`24.11.0`);
4. runs the DC fast-charger calibration showcase (`npm run examples`);
5. rehearses the tarball with `npm pack --dry-run`.

## Cutting a release

Every line below runs on the maintainer's machine. `X.Y.Z` stands for the
version being cut.

**1. Verify.**

```bash
npm run verify
npm run examples
```

**2. Set the version and write the changelog entry.**

```bash
npm version X.Y.Z --no-git-tag-version
```

`--no-git-tag-version`, because the tag is created and signed below rather
than by npm. Move everything that ships out of `## [Unreleased]` in
[`CHANGELOG.md`](../CHANGELOG.md) under a new `## [X.Y.Z] - YYYY-MM-DD`
heading and update the comparison links at the bottom of the file. Until
1.0.0, behaviour or API changes require a minor version bump.

**3. Read the README as a stranger holding only the tarball.** It is the page
npm renders, and it is frozen at whatever it said when it was published. Every
link in it must be absolute. Update the release status note above the contents,
so that it no longer lists shipped features as unreleased.

**4. Rehearse the tarball, then build it.**

```bash
npm pack --dry-run
npm pack
```

`npm pack` writes `vanaheimr-dcc-X.Y.Z.tgz` into the repository root (ignored
by git via `*.tgz`) and prints its `shasum` and `integrity`. Note both: they
identify the exact bytes that will be published.

The file list should be `dist/` (ESM bundles, source map and `.d.ts`
declarations), `bin/` (the `dcc-audit` CLI), `schemas/v3.4.0/` (PTB XSDs plus `COPYING.LESSER`), `LICENSE`,
`NOTICE`, `README.md`, `CHANGELOG.md` and `package.json`.
`tests/bundle.test.ts` asserts that shape and a size budget. For reference,
0.1.0 was 77 files, 660 kB packed and 4.7 MB unpacked — most of it source maps.

**5. Commit, tag and push to all three remotes.**

```bash
git commit -s -m "Release vX.Y.Z"
git tag -s vX.Y.Z -m "vX.Y.Z"
git push origin master
git push git1 master
git push git2 master
git push origin vX.Y.Z
git push git1 vX.Y.Z
git push git2 vX.Y.Z
```

Each command stands alone, so the block also works in Windows PowerShell 5.1.
Check that all six pushes succeeded.

A signed tag, because the release is identified by it — and "npm carries the
bytes of this commit" is only a checkable claim while the tag still points
where it pointed at publish time.

**6. Only once the tag workflow is green, publish the inspected tarball by hand.**

```bash
npm login
npm whoami
npm publish vanaheimr-dcc-X.Y.Z.tgz
```

npm asks for the second factor. `publishConfig.access` is `public`, which a
scoped package needs on its first publish. Publishing the tarball uploads
exactly the bytes inspected in step 4; it does not run `prepublishOnly`, which
is fine because step 1 and the tag workflow already verified the commit. (A
plain `npm publish` would instead re-pack from the working tree and run
`npm run verify` once more.)

**7. Check what arrived.**

```bash
npm view @vanaheimr/dcc@X.Y.Z version dist.shasum dist.integrity dist.fileCount dist.unpackedSize readmeFilename
```

`dist.shasum` and `dist.integrity` must equal the values `npm pack` printed in
step 4.

If the npm website briefly shows no README right after a first publish, ask
the registry (above) before suspecting the `files` manifest — the page usually
catches up on its own.

## Release history

| Version | Content | Tagged | Published |
| --- | --- | --- | --- |
| 0.1.0 | PTB DCC v3.4.0 + D-SI v2.3.0 domain model, offline XSD validation, mCBOR (Tag 44252) bridge | 2026-12-19 | **npm, 2026-12-19** — the first (77 files, 4.67 MB unpacked, shasum `9e3365a0aec228369f71ac2dba5dd555e18dfa95`) |
| 0.2.0 | Browser & Node XMLDSig, RFC 10073 composite PQ + classical keys & hybrid verification (`@vanaheimr/dcc/crypto`), TypeDoc API reference, governance & conformance links | 2026-12-19 | **npm, 2026-12-19** (93 files, 5.08 MB unpacked, shasum `6421f3290f1fb545729e31f4d8218d3e81810c4b`) |
| 0.3.0 | Lossless mCBOR-DCC (v1) codec & COSE_Sign (Tag 98) multi-signatures, HashML-DSA & RFC 9909 HashSLH-DSA profiles, piecewise-linear calibration curves & MPE evaluation | 2026-12-21 | **npm, 2026-12-21** (99 files, 6.39 MB unpacked, shasum `fda11d41f0223192dc52fc3dc4f4b388acaf2a13`) |
| 0.4.0 | Schematron validation, GUM & Monte Carlo, conformity decisions, audit reports, packages, policies & `dcc-audit` CLI, COSE signatures via `@vanaheimr/cose`, ESM only | 2026-12-22 | **npm, 2026-12-22** (75 files, 2.66 MB unpacked, shasum `395707de23e6fdd182057168903edc5c77629544`) |
| 0.5.0 | X.509 certificates bound to the COSE signature (`x5chain` or `x5t`), `@vanaheimr/cose` 0.20.0, Noble updates | 2026-12-22 | **npm, 2026-12-22** (75 files, 2.65 MB unpacked, shasum `8dca8deca9dbce72dac927957f0cb9f2fd609b20`) |
| 0.6.0 | Lossless round trips for deprecated D-SI uncertainties and regions, strict document verdict (`accepted`), limits for XML trees and nested COSE, `@vanaheimr/cose` 0.21.0 | 2026-12-30 | **npm, 2026-12-30** (75 files, 2.68 MB unpacked, shasum `78a4a45e02ad0df772c7368c619adff2f3d22410`) |
| 0.7.0 | GUM uncertainty budgets, Student-t coverage factors and signed zero in D-SI XML and mCBOR-DCC | 2026-12-30 | **npm, 2026-12-30** (77 files, 2.70 MB unpacked, shasum `d0483b90433ef0bd90de86710a7754f6abcd2338`) |
