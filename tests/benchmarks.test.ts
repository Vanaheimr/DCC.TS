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

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Measurement {
    name: string;
    medianNs: number;
    p95Ns: number;
    samplesNs: number[];
    peakRssKiB: number;
}

function run(status: number, ...args: string[]): string {
    const result = spawnSync(process.execPath, ['scripts/bench/run.mjs', ...args], { encoding: 'utf8', timeout: 90000 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(status);
    return result.stderr;
}

describe.runIf(existsSync('dist/index.js'))('benchmark regression gate', () => {
    it('exercises every workload and detects time and memory regressions only above both thresholds', () => {
        const dir = mkdtempSync(join(tmpdir(), 'dcc-bench-'));
        const baseline = join(dir, 'base.json');
        const current = join(dir, 'current.json');
        const compare = ['--baseline', baseline, '--current', current];
        try {
            run(0, '--quick', '--out', baseline);
            const report = JSON.parse(readFileSync(baseline, 'utf8')) as {
                environment: { node: string }; measurements: Measurement[];
            };
            expect(report.measurements.map(row => row.name)).toEqual([
                'xml.validate', 'xml.serialize', 'mcbor.decode', 'mcbor.encode',
                'p384.sign', 'p384.verify', 'ml-dsa-44.sign', 'ml-dsa-44.verify', 'hybrid.sign', 'hybrid.verify',
                'gum.correlated', 'monteCarlo.uniform',
            ]);
            const update = (ns: number, kib: number): void => {
                Object.assign(report.measurements[0] ?? {}, { samplesNs: [ns, ns, ns], medianNs: ns, p95Ns: ns, peakRssKiB: kib });
                writeFileSync(current, JSON.stringify(report));
            };
            update(1000000, 100000);
            writeFileSync(baseline, JSON.stringify(report));
            update(1500000, 125000);
            run(0, ...compare);
            update(1500001, 125001);
            const error = run(1, ...compare);
            expect(error).toContain('"metric":"medianNs"');
            expect(error).toContain('"metric":"peakRssKiB"');
            update(10000, 10000);
            writeFileSync(baseline, JSON.stringify(report));
            update(110000, 26384);
            run(0, ...compare);
            report.environment.node = 'other';
            writeFileSync(current, JSON.stringify(report));
            run(2, ...compare);
            report.measurements.pop();
            writeFileSync(baseline, JSON.stringify(report));
            run(2, ...compare);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }, 120000);
});
