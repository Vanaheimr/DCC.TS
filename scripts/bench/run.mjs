/*
 * Copyright (c) 2026-2027 GraphDefined GmbH <achim.friedland@graphdefined.com>
 * This file is part of Digital Calibration Certificate (DCC) <https://github.com/Vanaheimr/DCC.TS>
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { cases, fixture } from './workload.mjs';

const worker = fileURLToPath(new URL('./workload.mjs', import.meta.url));
const sha256 = files => files.reduce((hash, path) => hash.update(readFileSync(path)), createHash('sha256')).digest('hex');
const positive = value => Number.isSafeInteger(value) && value > 0;
const limits = {
    medianNs: { ratio: 1.50, delta: 100_000 },
    peakRssKiB: { ratio: 1.25, delta: 16 * 1024 },
};

function validate(report) {
    const { environment, measurements } = report;
    assert.equal(report.version, 1);
    assert.ok(['quick', 'full'].includes(environment.mode));
    for (const key of ['node', 'arch', 'platform', 'cpu', 'workloadSha256'])
        assert.ok(typeof environment[key] === 'string' && environment[key].length);
    assert.match(environment.workloadSha256, /^[a-f0-9]{64}$/);
    assert.match(report.buildSha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(measurements.map(row => row.name), cases);
    for (const row of measurements) {
        assert.ok(positive(row.count) && positive(row.peakRssKiB));
        assert.ok(row.bytes === null || positive(row.bytes));
        assert.ok(Array.isArray(row.samplesNs) && row.samplesNs.every(positive));
        assert.equal(row.samplesNs.length, environment.mode === 'quick' ? 3 : 9);
        const sorted = [...row.samplesNs].sort((a, b) => a - b);
        assert.equal(row.medianNs, sorted[Math.floor(sorted.length / 2)]);
        assert.equal(row.p95Ns, sorted[Math.ceil(sorted.length * 0.95) - 1]);
    }
    return report;
}

export function compare(reference, candidate) {
    validate(reference);
    validate(candidate);
    assert.deepEqual(candidate.environment, reference.environment, 'Incompatible benchmark environments or workloads');
    const regressions = [];
    for (const [i, row] of candidate.measurements.entries()) {
        const base = reference.measurements[i];
        assert.equal(row.count, base.count, 'Batch sizes differ');
        for (const [metric, { ratio, delta }] of Object.entries(limits)) {
            if (row[metric] > base[metric] * ratio && row[metric] - base[metric] > delta)
                regressions.push({ name: row.name, metric, before: base[metric], after: row[metric] });
        }
    }
    return regressions;
}

function benchmark(dist, mode) {
    const environment = {
        node: process.version, arch: process.arch, platform: process.platform, cpu: cpus()[0].model,
        mode, workloadSha256: sha256([worker, fixture]),
    };
    const buildSha256 = sha256([join(dist, 'index.js'), join(dist, 'crypto.js')]);
    const measurements = cases.map(name => {
        const raw = execFileSync(process.execPath, ['--expose-gc', worker, name, dist, mode], {
            encoding: 'utf8', timeout: 120000,
        });
        return JSON.parse(raw);
    });
    return validate({ version: 1, environment, buildSha256, measurements });
}

function main() {
    const string = { type: 'string' };
    const { values } = parseArgs({ options: {
        quick: { type: 'boolean' }, dist: string, out: string, baseline: string, current: string,
    } });
    if (values.current && (!values.baseline || values.dist || values.quick || values.out))
        throw new Error('Use --current FILE only with --baseline FILE');
    if (Object.values(values).includes('')) throw new Error('Empty path');
    const load = path => validate(JSON.parse(readFileSync(path, 'utf8')));
    const reference = values.baseline && load(values.baseline);
    const report = values.current ? load(values.current) : benchmark(resolve(values.dist ?? 'dist'), values.quick ? 'quick' : 'full');
    const json = JSON.stringify(report, null, 2) + '\n';
    if (values.out) writeFileSync(values.out, json, { flag: 'wx' });
    else if (!values.current) process.stdout.write(json);
    if (reference) {
        const regressions = compare(reference, report);
        process.stderr.write(JSON.stringify({ limits, regressions }) + '\n');
        if (regressions.length) process.exitCode = 1;
    }
}

if (import.meta.main) {
    try {
        main();
    } catch (error) {
        process.stderr.write(error.message + '\n');
        process.exitCode = 2;
    }
}
