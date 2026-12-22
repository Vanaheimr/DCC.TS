# Offline audit CLI

The installed package exposes `dcc-audit` on Node.js 24.11.0 or later. In a checkout,
run `npm run build` once and use `node bin/dcc-audit.mjs` directly. After provisioning,
the commands use local files only. Use a local filesystem and independently authenticated
software, trust profiles and policy pins. The example keys are for tests only.

## Replay the example

From the repository root in a POSIX shell, run

```sh
a=tests/assets/audit
pin=46f9a2d76c4f6ab4973a0141f2a10e4cb068c4ef798f1e50253c86c7f618a430
node bin/dcc-audit.mjs verify --package "$a/voltage.xml.audit.cbor" \
  --policy "$a/voltage.policy.json" --policy-sha256 "$pin" \
  --trust "$a/lab.trust.json" --reviewers "$a/reviewer.trust.json" \
  --format cbor --report report.cbor > decision.cbor
```

The example package passes. To replay COSE use `voltage.cbor.audit.cbor`.
To check original bytes, replace `--package FILE` with `--xml FILE` or
`--mcbor FILE` and omit `--reviewers`. The demo policy requires review, so
checking the bare certificate produces exit 1 with `REVIEW_REQUIRED`.
A separately approved policy with `reviewersSha256: null` allows bare acceptance.
For COSE or a package carrying COSE, supply the independently expected external
AAD using `--aad FILE`. It defaults to empty bytes.

## Supply independent inputs

Use a [v1 policy](policy-v1.md) in JSON or deterministic CBOR. The required
lowercase SHA-256 pin is `DCCAuditPolicy.sha256` for the normalized configuration.
Obtain it from the policy approval process. Hashing the pretty-printed JSON file
gives a different result. Never derive the expected pin from the package.

Use separate UTF-8 JSON files for laboratory and reviewer keys. For example,
the [demo laboratory profile](../../tests/assets/audit/lab.trust.json) contains

```json
{
  "version": 1,
  "id": "audit-demo",
  "revision": "1",
  "policy": "RequireAllPresentValid",
  "keys": [
    {
      "id": "lab",
      "algorithm": "ed25519",
      "spkiBase64": "MCowBQYDK2VwAyEAO77OoeZlcjVGsx59dzKuDiR2HsTQw3kRyvuAFZSss2Y="
    }
  ]
}
```

Each key uses a DCC signature algorithm identifier and canonical padded Base64
of DER SubjectPublicKeyInfo. Keep the key IDs and profile revision consistent
with the approved `DCCTrustProfile`. The CLI reconstructs each profile and checks
its fingerprint against the policy. Allowed profile policies are
`RequireAllPresentValid`, `RequirePostQuantum` and `RequireHybrid`.
A reviewer and a laboratory must use distinct keys.

## Create and check a reviewer package

For an approved local policy requiring a reviewer named `alice`, pipe one UTF-8
passphrase from a secret provider to the command below. Replace the sample paths
and supply the approved policy digest in `$pin`.

```sh
dcc-audit create --xml incoming.xml --policy policy.json --policy-sha256 "$pin" \
  --trust lab.json --reviewers reviewers.json --signer alice=alice.pk8.pem \
  --password-stdin --out reviewed.cbor

dcc-audit verify --package reviewed.cbor --policy policy.json --policy-sha256 "$pin" \
  --trust lab.json --reviewers reviewers.json
```

Use one `--signer ID=PATH` per reviewer (up to 32 reviewers, IDs without `=`). With `--password-stdin`, all files must
be encrypted PKCS#8 PEM with the same passphrase. Close the pipe after one line
(up to 4096 bytes including the optional final newline). Without this flag the
CLI expects unencrypted PKCS#8 PEM. Restrict key file permissions. No password
argument is supported. Private key objects are destroyed after signing. JavaScript
strings and runtime copies can remain in memory.

Creation verifies the source, signs the [v1 evidence](package-v1.md) and
independently replays the complete package before saving. Only the pending
review can be resolved by signing. Other rejection reasons suppress creation
unless `--sign-rejected` explicitly requests evidence of a negative result.
That option preserves exit 1 and cannot override a verification error.

## Automation

Stdout contains the local decision, including reasons and hashes, as one JSON
line by default or deterministic binary CBOR with `--format cbor`. The optional
`--report FILE` stores the exact v1 report in the selected format. The signed
report digest always refers to its CBOR encoding. The decision stays separate.
Use a binary-safe pipe for CBOR and invoke Node or the installed executable
directly to avoid npm banners.

| Exit | Meaning |
| --- | --- |
| 0 | Policy accepted, or help requested with `--help` |
| 1 | Completed verification with a negative policy decision |
| 2 | Invalid invocation |
| 3 | File read, size, type or write error |
| 4 | Invalid configuration, key, evidence, failed replay or other processing failure |

Errors 2–4 emit a JSON error code on stderr. Only accept output after checking
the exit status. File outputs use exclusive creation with mode 0600 where
supported. Use fresh paths. A later report write error can leave a completed
package in place. Treat all outputs as sensitive. Input ceilings are 64 KiB for
policies, 4 MiB and 256 keys per trust file, 1 MiB per private key, 32 MiB for
each source or AAD and 64 MiB per package. The library's structural and
resource limits also apply.
