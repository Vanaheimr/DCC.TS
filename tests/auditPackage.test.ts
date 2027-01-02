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

import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CoseAlgorithms, CoseCurves, CoseKey, CoseSign } from '@vanaheimr/cose';
import { cbor, decode, encode, type CborValue } from '@vanaheimr/metrological-cbor';
import { describe, expect, it } from 'vitest';
import {
    DCCAuditError, DCCAuditPackage, DCCAuditReport, DCCAuditSignature, DCCMcborSignature, DCCMetrologyAudit,
    DCCTrustProfile, DigitalCalibrationCertificate, type DCCAuditSigningOptions, type DCCSigningKey,
} from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

const xml = readFileSync('tests/assets/audit/voltage.xml');
const hash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const key = (n: number): Promise<DCCKey> => DCCKey.importRawPrivateKey('ed25519', new Uint8Array(32).fill(n), 'noble');

async function fixture(): Promise<DCCAuditSigningOptions & { trust: DCCTrustProfile; report: DCCAuditReport }> {
    const lab = await DCCKey.importSubjectPublicKeyInfo('ed25519', readFileSync('tests/assets/audit/lab.spki'), 'noble');
    const trust = await DCCTrustProfile.create({ id: 'lab', revision: '1', keys: [{ id: 'meter', key: lab }] });
    const signers = [{ id: 'reviewer', key: await key(42) }];
    const reviewers = await DCCTrustProfile.create({ id: 'review', revision: '1', keys: signers });
    const report = await DCCAuditReport.verifyXml(xml, { trust, validateSchematron: true });
    return { trust, reviewers, signers, report };
}

function array(value?: CborValue): readonly CborValue[] {
    if (value?.type !== 'array') throw new Error('Expected array');
    return value.items;
}

function bytes(value?: CborValue): Uint8Array {
    if (value?.type !== 'bytes') throw new Error('Expected bytes');
    return value.value;
}

function proofItems(proof: Uint8Array): readonly CborValue[] {
    const root = decode(proof);
    if (root.type !== 'tag' || root.tag !== 98n) throw new Error('Expected COSE_Sign');
    return array(root.value);
}

function checkWithNode(proof: Uint8Array, payload: Uint8Array, key: DCCSigningKey): void {
    const [body, extra, detached, signatures] = proofItems(proof);
    expect(extra).toEqual(cbor.map([]));
    expect(detached).toEqual(cbor.nullValue);
    const [signer, headers, signature] = array(array(signatures)[0]);
    expect(headers).toEqual(cbor.map([]));
    const input = encode(cbor.array([
        cbor.text('Signature'), cbor.bytes(bytes(body)), cbor.bytes(bytes(signer)),
        cbor.bytes(new Uint8Array()), cbor.bytes(payload),
    ]));
    const publicKey = createPublicKey({ format: 'der', type: 'spki', key: Buffer.from(key.exportSubjectPublicKeyInfo()) });
    expect(verify(null, input, publicKey, bytes(signature))).toBe(true);
}

describe('detached reviewer signatures', () => {
    it('pins the detached report and package bytes and verifies both purposes with Node crypto', async () => {
        const f = await fixture();
        const proof = await DCCAuditSignature.sign(f.report, f);
        const packet = await DCCAuditPackage.create(f.report, xml, f);
        expect(hash(proof)).toBe('24b861d6b6ffce159196ab2bb06afdaf261ea602df82c7be2fa0c6dc55d28869');
        expect(hash(packet)).toBe('a82f3fa35dbd5fe33fc1a9936746e07c06a0920467e15aa09d8708da66d7099b');
        const parts = array(decode(packet));
        const signingKey = await key(42);
        expect(bytes(parts[8])).toEqual(proof);
        checkWithNode(proof, f.report.toCbor(), signingKey);
        checkWithNode(bytes(parts[10]), bytes(parts[9]), signingKey);
        const reviewer = CoseKey.fromOkpPublicKey(CoseCurves.Ed25519, signingKey.exportRawPublicKey(),
            { algorithm: CoseAlgorithms.EdDSA });
        expect(CoseSign.parse(proof).verifyAll([reviewer], { detachedPayload: f.report.toCbor() }).verified).toBe(true);
        expect(CoseSign.parse(bytes(parts[10])).verifyAll([reviewer], { detachedPayload: bytes(parts[9]) }).verified).toBe(true);
        await expect(DCCAuditSignature.verify(f.report, bytes(parts[10]), f.reviewers)).rejects.toMatchObject({
            code: 'ERR_AUDIT_SIGNATURE',
        });
        expect((await DCCAuditSignature.verify(f.report, proof, f.reviewers)).authenticated).toBe(true);
        const other = await DCCAuditReport.verifyXml(xml, { trust: f.trust });
        await expect(DCCAuditSignature.verify(other, proof, f.reviewers)).rejects.toMatchObject({ code: 'ERR_AUDIT_SIGNATURE' });
    });

    it('requires every authorized reviewer and binds identity, revision and hybrid policy', async () => {
        const f = await fixture();
        const signers = [...f.signers, { id: 'pq', key: await DCCKey.generateKey('ml-dsa-44') }];
        const reviewers = await DCCTrustProfile.create({ id: 'audit', revision: '1', policy: 'RequireHybrid', keys: signers });
        const proof = await DCCAuditSignature.sign(f.report, { signers, reviewers });
        expect((await DCCAuditSignature.verify(f.report, proof, reviewers)).isHybridProtected).toBe(true);
        const parts = [...proofItems(proof)];
        const signatures = array(parts[3]);
        for (const changed of [signatures.slice(1), [...signatures].reverse(), [...signatures, ...signatures]]) {
            parts[3] = cbor.array(changed);
            await expect(DCCAuditSignature.verify(f.report, encode(cbor.tag(98, cbor.array(parts))), reviewers))
                .rejects.toBeInstanceOf(DCCAuditError);
        }
        await expect(DCCAuditSignature.sign(f.report, { signers: f.signers, reviewers })).rejects.toBeInstanceOf(DCCAuditError);
        const rotated = await DCCTrustProfile.create({ ...reviewers.configuration, revision: '2', keys: signers });
        await expect(DCCAuditSignature.verify(f.report, proof, rotated)).rejects.toBeInstanceOf(DCCAuditError);
        const strict = await DCCTrustProfile.create({ id: 'review', revision: '1', policy: 'RequireHybrid', keys: f.signers });
        await expect(DCCAuditSignature.sign(f.report, { signers: f.signers, reviewers: strict }))
            .rejects.toMatchObject({ code: 'ERR_AUDIT_SIGNATURE' });
    });

    it('rejects unprotected headers, attached payloads, wrong keys and changed signature bytes', async () => {
        const f = await fixture();
        const proof = await DCCAuditSignature.sign(f.report, f);
        const parts = [...proofItems(proof)];
        parts[1] = cbor.map([[cbor.int(4), cbor.bytes(new Uint8Array([0]))]]);
        await expect(DCCAuditSignature.verify(f.report, encode(cbor.tag(98, cbor.array(parts))), f.reviewers))
            .rejects.toBeInstanceOf(DCCAuditError);
        parts[1] = cbor.map([]);
        parts[2] = cbor.bytes(f.report.toCbor());
        await expect(DCCAuditSignature.verify(f.report, encode(cbor.tag(98, cbor.array(parts))), f.reviewers))
            .rejects.toBeInstanceOf(DCCAuditError);
        await expect(DCCAuditSignature.sign(f.report, { reviewers: f.reviewers, signers: [{ id: 'reviewer', key: await key(6) }] }))
            .rejects.toBeInstanceOf(DCCAuditError);
        proof[proof.length - 1] = (proof.at(-1) ?? 0) ^ 1;
        await expect(DCCAuditSignature.verify(f.report, proof, f.reviewers)).rejects.toMatchObject({ code: 'ERR_AUDIT_SIGNATURE' });
    });
});

describe('portable audit package', () => {
    it('binds every component and rejects changed trust, noncanonical data and excessive sizes', async () => {
        const f = await fixture();
        const packet = await DCCAuditPackage.create(f.report, xml, f);
        const evidence = await DCCAuditPackage.open(packet, f);
        expect(evidence.manifest.entries).toHaveLength(6);
        expect(evidence.source).toEqual(new Uint8Array(xml));
        expect(f.report.matches(evidence.reportBytes)).toBe(true);
        for (let i = 3; i <= 10; i++) {
            const parts = [...array(decode(packet))];
            parts[i] = cbor.bytes(new Uint8Array([...bytes(parts[i]), 0]));
            await expect(DCCAuditPackage.open(encode(cbor.array(parts)), f)).rejects.toBeInstanceOf(DCCAuditError);
        }
        await expect(DCCAuditPackage.open(packet, { ...f, reviewers: f.trust })).rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        await expect(DCCAuditPackage.open(packet, { ...f, trust: f.reviewers })).rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        await expect(DCCAuditPackage.open(packet, { ...f, maxPackageBytes: packet.length - 1 }))
            .rejects.toMatchObject({ code: 'ERR_AUDIT_LIMIT_EXCEEDED' });
        await expect(DCCAuditPackage.open(new Uint8Array([0x98, 11, ...packet.slice(1)]), f)).rejects.toBeInstanceOf(DCCAuditError);
        await expect(DCCAuditPackage.open(packet.slice(1), f)).rejects.toBeInstanceOf(DCCAuditError);
        await expect(DCCAuditPackage.create(f.report, xml.subarray(1), f)).rejects.toMatchObject({ code: 'ERR_AUDIT_REPLAY_MISMATCH' });
        await expect(DCCAuditPackage.verify(packet, f)).rejects.toMatchObject({ code: 'ERR_AUDIT_REPLAY_MISMATCH' });
    });

    it('replays original COSE AAD and separately supplied calculations despite caller buffer mutation', async () => {
        const f = await fixture();
        const signingKey = await key(9);
        const trust = await DCCTrustProfile.create({ id: 'lab', revision: '3', keys: [{ id: 'meter', key: signingKey }] });
        const externalAad = Buffer.from('deployment-47');
        const cert = DigitalCalibrationCertificate.parseValidated(readFileSync('tests/assets/minimal_v3.4.0.xml', 'utf8'));
        const source = Buffer.from(await DCCMcborSignature.sign(cert, { signingKey, externalAad }));
        const calculations = [DCCMetrologyAudit.typeA('mean', '\\volt', ['1.00', '1.02'], 2)];
        const report = await DCCAuditReport.verifyMcbor(source, { trust, externalAad, calculations });
        await expect(DCCAuditPackage.create(report, source, f)).rejects.toMatchObject({ code: 'ERR_AUDIT_REPLAY_MISMATCH' });
        const pending = DCCAuditPackage.create(report, source, { ...f, externalAad });
        externalAad.fill(0);
        source.fill(0);
        const packet = Buffer.from(await pending);
        await expect(DCCAuditPackage.verify(packet, { ...f, trust })).rejects.toMatchObject({ code: 'ERR_AUDIT_REPLAY_MISMATCH' });
        const replay = DCCAuditPackage.verify(packet, { ...f, trust }, { calculations });
        packet.fill(0);
        const result = await replay;
        expect(result.report.data.result.authenticated).toBe(true);
        expect(Buffer.from(result.externalAad).toString()).toBe('deployment-47');
        expect(result.report.matches(report.toCbor())).toBe(true);
    });

    it('authenticates a negative report without upgrading the failed certificate', async () => {
        const f = await fixture();
        const tampered = Buffer.from(xml.toString().replace('>0.900<', '>0.901<'));
        const report = await DCCAuditReport.verifyXml(tampered, { trust: f.trust });
        const packet = await DCCAuditPackage.create(report, tampered, f);
        const result = await DCCAuditPackage.verify(packet, f);
        expect(result.review.authenticated).toBe(true);
        expect(result.report.data.result).toMatchObject({ allValid: false, authenticated: false, integrity: 'invalid' });
    });
});
