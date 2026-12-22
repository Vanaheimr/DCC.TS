# Performance and resource regressions

Use an idle machine with a stable power profile and the same exact Node.js build
for both runs. Build each checkout with its locked dependencies. Run these
commands from the candidate checkout with an already built reference next to it.

```sh
npm ci
npm run build
node scripts/bench/run.mjs --dist ../reference/dist --out baseline.json
node scripts/bench/run.mjs --out current.json --baseline baseline.json
node scripts/bench/run.mjs --current current.json --baseline baseline.json
```

The last command rechecks stored measurements without running the workloads.
Output files must be new. Without `--out` the runner writes the JSON report to
stdout. Use `npm run bench -- --quick` for a functional check. Quick mode
uses smaller inputs and three one-operation batches. Timing assertions in the
unit tests use synthetic samples to avoid failures from host load.

## Measured operations

| Names | Workload per operation |
| --- | --- |
| `xml.validate`, `xml.serialize` | Validate the original XML and build the model, or serialize an existing model. The unsigned voltage fixture has 1,000 repeated results (10 in quick mode). |
| `mcbor.decode`, `mcbor.encode` | Parse deterministic binary certificate bytes or encode the same large model. Check the quantity count during setup. |
| `p384`, `ml-dsa-44`, `hybrid` | Sign a single-result certificate with COSE or verify an existing envelope against trusted keys. Hybrid uses both signatures and requires hybrid authentication. |
| `gum.correlated` | Build a two-input GUM model with correlation 0.5 and propagate a difference with coverage factor 2. |
| `monteCarlo.uniform` | Propagate 10,000 uniform trials (100 in quick mode), restarting at seed 42 for each operation. |

The cryptographic provider is pinned to Noble. Ephemeral key generation and
preflight verification happen outside timing. Keys and randomized signatures
vary. Every timed verification must authenticate. A fresh process per workload
runs three warm-up batches and a forced GC before nine timed batches, each
with five signature operations, 100 GUM operations or one other operation.
Each sample is elapsed nanoseconds divided by the batch size, rounded to the
nearest nanosecond. The median drives the comparison. Nearest-rank p95 is the
slowest batch with nine samples. Peak RSS in KiB includes startup, fixture
generation, key generation, warm-up and timed operations. It measures the
whole process footprint. The byte count describes the input XML, binary
certificate or signed envelope where applicable.

## Comparison rules

The v1 report records the Node version, CPU model, OS platform, architecture,
mode, workload and fixture digest, bundle digest, all batch samples and summary
statistics. The build digest can differ. The other environment fields, ordered
case names and operation counts must agree. Keep the runner and fixture fixed
when comparing revisions.

| Metric | Relative increase | Absolute increase |
| --- | ---: | ---: |
| Median time per operation | > 50% | > 100 microseconds |
| Process peak RSS | > 25% | > 16 MiB |

A case fails when **both** thresholds for either metric are exceeded. These
initial thresholds allow for scheduler noise and process overhead. Inspect raw
samples and repeat on the same host before attributing a change to the library.
Exit 0 means success, 1 means a regression, and 2 means invalid or incompatible
data, a failed workload or an invocation error. Comparison details go to stderr.

The [workflow](../.github/workflows/benchmarks.yml) builds both revisions on one
runner and runs the candidate harness against both. The reference is the PR
base, the previous tip on pushes to an existing main branch, or a manually
selected ref. Both JSON reports are uploaded when available. Choose a reference
that supports the measured APIs. No machine-specific baseline is committed.
