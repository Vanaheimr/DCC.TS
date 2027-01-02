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
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';

export const fixture = fileURLToPath(new URL('../../tests/assets/audit/voltage.xml', import.meta.url));
export const cases = [
    'xml.validate', 'xml.serialize', 'mcbor.decode', 'mcbor.encode',
    ...['p384', 'ml-dsa-44', 'hybrid'].flatMap(id => [id + '.sign', id + '.verify']),
    'gum.correlated', 'monteCarlo.uniform',
];

async function prepare(name, dist, quick) {
    const core = await import(pathToFileURL(resolve(dist, 'index.js')).href);
    const { DigitalCalibrationCertificate: Certificate, DCCGum, DCCMonteCarlo, DCCMcborSignature } = core;
    if (name === 'gum.correlated') {
        return { count: 100, run: () => DCCGum.fromCorrelations([2, 3], [[1, '0.5'], ['0.5', 1]]).propagate([1, -1], 2) };
    }
    if (name === 'monteCarlo.uniform') {
        const trials = quick ? 100 : 10000;
        return { count: 1, run: () => {
            const result = DCCMonteCarlo.propagate(rng => rng.uniform(), { trials, seed: 42n });
            assert.equal(result.trials, trials);
        } };
    }

    const template = readFileSync(fixture, 'utf8').replace(/<Signature xmlns=.*?<\/Signature>/s, '');
    const [id, operation] = name.split('.');
    if (id === 'xml' || id === 'mcbor') {
        const results = quick ? 10 : 1000;
        const xml = template.replace(/<dcc:result>.*?<\/dcc:result>/s, item => item.repeat(results));
        const cert = Certificate.parseValidated(xml);
        assert.equal(cert.allQuantities().length, results);
        if (id === 'xml') {
            assert.equal(Certificate.parseValidated(cert.toXmlString()).allQuantities().length, results);
            return { count: 1, bytes: Buffer.byteLength(xml), run: operation === 'validate'
                ? () => Certificate.parseValidated(xml) : () => cert.toXmlString() };
        }
        const binary = cert.toMcborBytes();
        assert.equal(Certificate.parseAuto(binary).allQuantities().length, results);
        return { count: 1, bytes: binary.length, run: operation === 'decode'
            ? () => Certificate.parseAuto(binary) : () => cert.toMcborBytes() };
    }

    const { DCCKey } = await import(pathToFileURL(resolve(dist, 'crypto.js')).href);
    const cert = Certificate.parseValidated(template);
    const hybrid = id === 'hybrid';
    const keys = await Promise.all((hybrid ? ['p384', 'ml-dsa-44'] : [id]).map(alg => DCCKey.generateKey(alg, 'noble')));
    const sign = hybrid ? () => cert.signHybridDualToMcborBytes(...keys) : () => cert.signToMcborBytes({ signingKey: keys[0] });
    const signed = await sign();
    const verify = async () => {
        const result = await DCCMcborSignature.verify(signed, {
            trustedKeys: keys, policy: hybrid ? 'RequireHybrid' : 'RequireAllPresentValid',
        });
        assert.ok(result.authenticated && result.allValid);
    };
    await verify();
    return { count: 5, bytes: signed.length, run: operation === 'sign' ? sign : verify,
        close: () => keys.forEach(key => key.destroy()) };
}

// A fresh process per case keeps the high-water mark independent of the previous workload.
export async function measure(name, dist, quick) {
    assert.ok(cases.includes(name));
    const job = await prepare(name, dist, quick);
    try {
        const count = quick ? 1 : job.count;
        const batch = async () => {
            const start = process.hrtime.bigint();
            for (let i = 0; i < count; i++) await job.run();
            return Math.round(Number(process.hrtime.bigint() - start) / count);
        };
        for (let i = 0; i < (quick ? 1 : 3); i++) await batch();
        globalThis.gc();
        const samplesNs = [];
        for (let i = 0; i < (quick ? 3 : 9); i++) samplesNs.push(await batch());
        const sorted = [...samplesNs].sort((a, b) => a - b);
        return { name, count, bytes: job.bytes ?? null, samplesNs, medianNs: sorted[Math.floor(sorted.length / 2)],
            p95Ns: sorted[Math.ceil(sorted.length * 0.95) - 1], peakRssKiB: process.resourceUsage().maxRSS };
    } finally {
        job.close?.();
    }
}

if (import.meta.main) {
    const [, , name, dist, mode] = process.argv;
    process.stdout.write(JSON.stringify(await measure(name, dist, mode === 'quick')));
}
