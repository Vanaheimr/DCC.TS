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
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decode, mcborToJson } from '@vanaheimr/metrological-cbor';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    DCCAuditPolicy, DCCTrustProfile, DigitalCalibrationCertificate, type DCCAuditPolicyConfiguration,
} from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

const asset = (name: string): string => join('tests/assets/audit', name);
const config = JSON.parse(readFileSync(asset('voltage.policy.json'), 'utf8')) as DCCAuditPolicyConfiguration;
const pin = '46f9a2d76c4f6ab4973a0141f2a10e4cb068c4ef798f1e50253c86c7f618a430';
const policyArgs = ['--policy', asset('voltage.policy.json'), '--policy-sha256', pin];
const trust = ['--trust', asset('lab.trust.json')];
const reviewers = ['--reviewers', asset('reviewer.trust.json')];
const verify = ['verify', ...trust, ...policyArgs];
let dir: string;

function cli(status: number, args: string[], input = ''): Buffer {
    const result = spawnSync(process.execPath, ['bin/dcc-audit.mjs', ...args], { input, timeout: 30000 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr.toString() + result.stdout.toString()).toBe(status);
    if (status > 1) {
        expect(result.stdout.length).toBe(0);
        expect(result.stderr.toString()).toMatch(/^\{"code":"[A-Z0-9_]+"\}\n$/);
    } else expect(result.stderr.length).toBe(0);
    return result.stdout;
}

async function writeTrust(file: string, id: string, key: DCCKey): Promise<string> {
    const profile = await DCCTrustProfile.create({ id, revision: '1', keys: [{ id, key }] });
    const spkiBase64 = Buffer.from(key.exportSubjectPublicKeyInfo()).toString('base64');
    writeFileSync(file, JSON.stringify({ version: 1, id, revision: '1', policy: 'RequireAllPresentValid',
        keys: [{ id, algorithm: 'ed25519', spkiBase64 }] }));
    return profile.sha256;
}

async function policy(configuration: DCCAuditPolicyConfiguration): Promise<string[]> {
    const p = await DCCAuditPolicy.create(configuration);
    const path = join(dir, p.sha256);
    writeFileSync(path, p.toCbor());
    return ['--policy', path, '--policy-sha256', p.sha256];
}

describe.runIf(existsSync('dist/index.js'))('offline audit CLI', () => {
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'dcc-cli-')); });
    afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

    it('keeps bare reviews pending and emits equivalent JSON and CBOR decisions with exact reports', async () => {
        const direct = await policy({ ...config, reviewersSha256: null });
        for (const [option, suffix] of [['--xml', 'xml'], ['--mcbor', 'cbor']] as const) {
            const source = [option, asset('voltage.' + suffix)];
            expect(JSON.parse(cli(1, [...verify, ...source]).toString())).toMatchObject({
                accepted: false, reasons: [{ code: 'REVIEW_REQUIRED' }], packageSha256: null,
            });
            expect(JSON.parse(cli(0, ['verify', ...trust, ...direct, ...source]).toString())).toMatchObject({ accepted: true });
            const args = [...verify, ...reviewers, '--package', asset('voltage.' + suffix + '.audit.cbor')];
            const path = join(dir, suffix);
            const json: unknown = JSON.parse(cli(0, args).toString());
            const bytes = cli(0, [...args, '--format', 'cbor', '--report', path]);
            expect(mcborToJson(decode(bytes, { strict: true }))).toEqual(json);
            const reportSha256 = createHash('sha256').update(readFileSync(path)).digest('hex');
            expect(json).toMatchObject({ accepted: true, reportSha256 });
            cli(3, [...args, '--report', path]);
            expect(createHash('sha256').update(readFileSync(path)).digest('hex')).toBe(reportSha256);
        }
    }, 60000);

    it('rejects ambiguous inputs, missing pins, substituted trust, damaged packets and unexpected AAD', () => {
        const source = ['--xml', asset('voltage.xml')];
        cli(2, ['verify', ...trust, ...source]);
        cli(2, [...verify, ...source, ...source]);
        cli(2, [...verify, ...source, '--aad', asset('lab.spki')]);
        cli(3, [...verify, '--xml', join(dir, 'missing')]);
        const oversized = join(dir, 'oversized');
        writeFileSync(oversized, Buffer.alloc(65537));
        cli(3, ['verify', ...trust, ...source, '--policy', oversized, '--policy-sha256', pin]);
        const duplicate = join(dir, 'duplicate');
        writeFileSync(duplicate, readFileSync(asset('lab.trust.json'), 'utf8').replace('{', '{"version": 1,'));
        cli(4, ['verify', ...policyArgs, '--trust', duplicate, ...source]);
        cli(4, [...verify.slice(0, -1), '0'.repeat(64), ...source]);
        cli(4, ['verify', ...policyArgs, '--trust', asset('reviewer.trust.json'), ...source]);
        const path = join(dir, 'packet');
        const packet = readFileSync(asset('voltage.cbor.audit.cbor'));
        const args = [...verify, ...reviewers, '--package', path];
        writeFileSync(path, packet);
        cli(4, [...args, '--aad', asset('lab.spki')]);
        packet[packet.length - 1] = packet.readUInt8(packet.length - 1) ^ 1;
        writeFileSync(path, packet);
        cli(4, args);
    }, 60000);

    it('binds external AAD and refuses a private key outside the approved reviewer profile', async () => {
        const lab = await DCCKey.generateKey('ed25519');
        const reviewer = await DCCKey.generateKey('ed25519');
        const source = join(dir, 'source.cbor');
        const aad = join(dir, 'aad');
        const labFile = join(dir, 'lab.json');
        const reviewFile = join(dir, 'reviewer.json');
        const pem = join(dir, 'reviewer.pem');
        const packet = join(dir, 'out.cbor');
        try {
            const unsigned = readFileSync(asset('voltage.xml'), 'utf8').replace(/<Signature xmlns=.*?<\/Signature>/, '');
            const cert = DigitalCalibrationCertificate.parseValidated(unsigned);
            const externalAad = Buffer.from('transaction-17');
            writeFileSync(aad, externalAad);
            writeFileSync(source, await cert.signToMcborBytes({ signingKey: lab, externalAad }));
            const local = await policy({ ...config, trustSha256: await writeTrust(labFile, 'lab', lab),
                reviewersSha256: await writeTrust(reviewFile, 'r', reviewer) });
            const args = [...local, '--trust', labFile, '--reviewers', reviewFile];
            const create = ['create', ...args, '--mcbor', source, '--aad', aad, '--out', packet, '--signer', 'r=' + pem];
            writeFileSync(pem, lab.exportPkcs8PrivateKeyPem(), { mode: 0o600 });
            cli(4, create);
            expect(existsSync(packet)).toBe(false);
            writeFileSync(pem, reviewer.exportPkcs8PrivateKeyPem());
            const decision = cli(0, create);
            cli(3, create);
            const replay = ['verify', ...args, '--package', packet];
            cli(4, replay);
            expect(cli(0, [...replay, '--aad', aad])).toEqual(decision);
        } finally {
            lab.destroy();
            reviewer.destroy();
        }
    }, 60000);

    it('signs and replays packages with an encrypted reviewer key and requires opt-in for rejection', async () => {
        const key = await DCCKey.generateKey('ed25519');
        const file = join(dir, 'reviewer.json');
        const pem = join(dir, 'key.pem');
        const packet = join(dir, 'out.cbor');
        const password = 'test-passphrase';
        let reviewersSha256: string;
        try {
            reviewersSha256 = await writeTrust(file, 'r', key);
            writeFileSync(pem, await key.exportEncryptedPkcs8PrivateKeyPem(password), { mode: 0o600 });
        } finally {
            key.destroy();
        }
        const local = { ...config, reviewersSha256 };
        const common = [...trust, '--reviewers', file];
        const accepted = await policy(local);
        const rejected = await policy({ ...local, decisions: local.decisions.map(d => ({ ...d, acceptConditionalPass: false })) });
        const create = ['create', ...common, '--mcbor', asset('voltage.cbor'), '--signer', 'r=' + pem, '--password-stdin'];
        cli(4, [...create, ...accepted, '--out', packet], 'wrong\n');
        expect(existsSync(packet)).toBe(false);
        const decision = cli(0, [...create, ...accepted, '--out', packet], password + '\r\n');
        expect(cli(0, ['verify', ...common, ...accepted, '--package', packet])).toEqual(decision);
        const negative = join(dir, 'negative.cbor');
        cli(1, [...create, ...rejected, '--out', negative]);
        expect(existsSync(negative)).toBe(false);
        cli(1, [...create, ...rejected, '--out', negative, '--sign-rejected'], password);
        cli(1, ['verify', ...common, ...rejected, '--package', negative]);
    }, 60000);
});
