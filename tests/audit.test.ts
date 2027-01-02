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
import { cbor, decode, encode, mcborToJson } from '@vanaheimr/metrological-cbor';
import { describe, expect, it } from 'vitest';
import {
    DCCAuditReport, DCCMcborSignature, DCCTrustProfile, DCCXmlSignature,
    DigitalCalibrationCertificate, type DCCByteEvidence, type DCCTrustConfiguration,
} from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

const xml = readFileSync('tests/assets/minimal_v3.4.0.xml', 'utf8').replace('>1.0.0<', '>v1.0.0<');
const cert = DigitalCalibrationCertificate.parseValidated(xml);
const hash = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
const key = (n: number): Promise<DCCKey> => DCCKey.importRawPrivateKey('ed25519', new Uint8Array(32).fill(n), 'noble');

function unpack(evidence?: DCCByteEvidence): Buffer {
    if (!evidence?.base64) throw new Error('Expected full byte evidence');
    const bytes = Buffer.from(evidence.base64, 'base64');
    expect(evidence.length).toBe(bytes.length);
    expect(evidence.sha256).toBe(hash(bytes));
    return bytes;
}

function checkSignature(report: DCCAuditReport, signingKey: DCCKey): void {
    const signer = report.data.signers[0];
    const spki = Buffer.from(signingKey.exportSubjectPublicKeyInfo());
    const publicKey = createPublicKey({ key: spki, type: 'spki', format: 'der' });
    expect(signer?.spkiSha256).toBe(hash(spki));
    expect(verify(null, unpack(signer?.signedInput), publicKey, unpack(signer?.signature))).toBe(true);
}

describe('versioned verification reports', () => {
    it('pins the exact v1 encodings for a fixed Ed25519 COSE fixture and bundled schema set', async () => {
        const signingKey = await key(13);
        const trust = await DCCTrustProfile.create({ id: 'lab', revision: '1', keys: [{ id: 'meter', key: signingKey }] });
        const bytes = await cert.signToMcborBytes({ signingKey });
        const report = await DCCAuditReport.verifyMcbor(bytes, { trust, validateSchematron: true });
        expect(report.data.result.allValid).toBe(true);
        expect(report.result).toMatchObject({ accepted: true, domainValidity: 'valid' });
        expect(Object.isFrozen(report.result)).toBe(true);
        expect(hash(bytes)).toBe('f78a2ba2a1d58c272ee567f5921b43c065467bff465b75f2b530336c57f1bb4d');
        expect(hash(report.toJsonText())).toBe('2f9453154c4191cd7605c0905e85fdcec9171a5235d3dc640d7d048592adfc4a');
        expect(hash(report.toCbor())).toBe('c75b33269ff8d3f65c2b1c84de59926a8bd0c121b296cbd927ac715c5e271d87');
    });

    it('matches exact input bytes, canonical XML reference and SignedInfo against independent Node crypto', async () => {
        const signingKey = await key(1);
        const trust = await DCCTrustProfile.create({ id: 'lab', revision: '2', keys: [{ id: 'key-1', key: signingKey }] });
        const signed = await DCCXmlSignature.sign(xml, { signingKey });
        const file = Buffer.from('\uFEFF' + signed);
        const options = { trust, evidence: 'full', validateSchematron: true } as const;
        const report = await DCCAuditReport.verifyXml(file, options);
        const data = report.data;
        expect(data.source).toEqual({ length: file.length, sha256: hash(file) });
        expect(data.result).toMatchObject({ authenticated: true, allValid: true, schematron: 'valid' });
        const computed = createHash('sha256').update(unpack(data.payload)).digest('base64');
        expect(data.signers[0]).toMatchObject({
            keyId: 'key-1', xmlReference: { digestAlgorithm: 'SHA-256', declaredBase64: computed, computedBase64: computed },
        });
        checkSignature(report, signingKey);
        const withoutBom = await DCCAuditReport.verifyXml(signed, options);
        expect(withoutBom.data.source.sha256).not.toBe(data.source.sha256);
        expect(withoutBom.data.payload).toEqual(data.payload);
        const replay = await DCCAuditReport.verifyXml(file, options);
        expect(replay.matches(report.toJsonText())).toBe(true);
        expect(replay.matches(report.toCbor())).toBe(true);
        expect(JSON.stringify(report)).toBe(report.toJsonText());
        expect(mcborToJson(decode(report.toCbor(), { strict: true }))).toEqual(JSON.parse(report.toJsonText()));
        expect(Object.isFrozen(data.signers[0]?.attempts)).toBe(true);
        expect(replay.matches(report.toCbor().slice(1))).toBe(false);
        expect(replay.matches(report.toJsonText() + ' ')).toBe(false);
    });

    it('records a digest mismatch before attempting a key, and omits raw data by default', async () => {
        const signingKey = await key(2);
        const signed = await cert.signToXmlString({ signingKey });
        const report = await DCCAuditReport.verifyXml(signed.replace('>Software<', '>Changed<'), {
            importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo,
        });
        const signer = report.data.signers[0];
        expect(report.data.result.integrity).toBe('invalid');
        expect(signer?.attempts).toEqual([]);
        expect(signer?.xmlReference?.signedInfoMatches).toBe(false);
        expect(signer?.xmlReference?.declaredBase64).not.toEqual(signer?.xmlReference?.computedBase64);
        expect(report.data.payload?.base64).toBeUndefined();
        expect(signer?.signedInput?.base64).toBeUndefined();
        expect(report.toJsonText()).not.toContain('Changed');
        const malformed = signed.replace(/<DigestValue>[^<]+/, '<DigestValue>invalid-private-text');
        const redacted = await DCCAuditReport.verifyXml(malformed);
        expect(redacted.data.signers[0]?.xmlReference?.declaredBase64).toBeNull();
        expect(redacted.toJsonText()).not.toContain('invalid-private-text');
        expect(report.toJsonText()).not.toContain(Buffer.from(signingKey.exportSubjectPublicKeyInfo()).toString('base64'));
    });

    it('reconstructs COSE Sig_structure with original protected headers and AAD, including mutable caller buffers', async () => {
        const signingKey = await key(3);
        const externalAad = Buffer.from('application context');
        const signed = await DCCMcborSignature.sign(cert, { signingKey, externalAad, kid: 'lab' });
        const input = Buffer.from(signed);
        const options = { importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo, evidence: 'full' } as const;
        const pending = DCCAuditReport.verifyMcbor(input, { ...options, externalAad });
        input.fill(0);
        externalAad.fill(0);
        const report = await pending;
        const data = report.data;
        expect(data.source.sha256).toBe(hash(signed));
        expect(data.result).toMatchObject({ allValid: true, authenticated: false, keyTrust: 'untrusted' });
        expect(unpack(data.payload)).toEqual(Buffer.from(cert.toMcborBytes()));
        expect(unpack(data.externalAad).toString()).toBe('application context');
        const signer = data.signers[0];
        const expected = encode(cbor.array([cbor.text('Signature'), cbor.bytes(unpack(data.bodyProtected)),
            cbor.bytes(unpack(signer?.signerProtected)), cbor.bytes(unpack(data.externalAad)), cbor.bytes(unpack(data.payload))]));
        expect(unpack(signer?.signedInput)).toEqual(Buffer.from(expected));
        checkSignature(report, signingKey);
        const changed = await DCCAuditReport.verifyMcbor(signed, options);
        expect(changed.data.result.integrity).toBe('invalid');
        expect(changed.data.signers[0]?.signedInput?.sha256).not.toBe(signer?.signedInput?.sha256);
    });

    it('preserves independent policy, validation and signer outcomes on failure', async () => {
        const signingKey = await key(4);
        const trust = await DCCTrustProfile.create({ id: 'policy', revision: '1', policy: 'RequireHybrid',
            keys: [{ id: 'ec', key: signingKey }] });
        const invalid = await DCCXmlSignature.sign(xml.replace('>v1.0.0<', '>1.0.0<'), { signingKey });
        const { data } = await DCCAuditReport.verifyXml(invalid, { trust, validateSchematron: true });
        expect(data.findings).toContainEqual(expect.objectContaining({ source: 'Schematron', code: 'RELEASE' }));
        expect(data.result).toMatchObject({ integrity: 'valid', policyStatus: 'invalid', authenticated: true,
            allValid: false, schema: 'valid', schematron: 'invalid' });
        expect((await DCCAuditReport.verifyXml(xml)).data.result.integrity).toBe('unsigned');
        expect((await DCCAuditReport.verifyMcbor(Uint8Array.of(0xff))).data.result.allValid).toBe(false);
    });

    it('rejects invalid UTF-8 and bounds raw and cumulative full evidence', async () => {
        const signingKey = await key(5);
        const signed = await cert.signToMcborBytes({ signingKey });
        await expect(DCCAuditReport.verifyXml(Uint8Array.of(255))).rejects.toMatchObject({ code: 'ERR_XML_SYNTAX' });
        await expect(DCCAuditReport.verifyXml('\ud800')).rejects.toMatchObject({ code: 'ERR_AUDIT_INVALID' });
        await expect(DCCAuditReport.verifyMcbor(signed, { maxInputBytes: signed.length - 1 }))
            .rejects.toMatchObject({ code: 'ERR_AUDIT_LIMIT_EXCEEDED' });
        await expect(DCCAuditReport.verifyMcbor(signed, { evidence: 'full', maxEvidenceBytes: signed.length }))
            .rejects.toMatchObject({ code: 'ERR_AUDIT_LIMIT_EXCEEDED' });
        const limited = await DCCAuditReport.verifyMcbor(signed, { maxSignatures: 0 });
        expect(limited.data.result.errorCodes).toEqual(['ERR_SIGNATURE_LIMIT_EXCEEDED']);
    });
});

describe('trust configuration', () => {
    it('pins sorted key identities, rebinds independently and records every attempt in order', async () => {
        const a = { id: 'a', key: await key(6) };
        const b = { id: 'b', key: await key(7) };
        const profile = await DCCTrustProfile.create({ id: 'site', revision: '1', keys: [b, a] });
        const json = JSON.stringify(profile);
        expect(hash(json)).toBe(profile.sha256);
        expect(json).not.toContain('private');
        const stored = JSON.parse(json) as DCCTrustConfiguration;
        const restored = await DCCTrustProfile.bind(stored, [a, b]);
        expect(restored.sha256).toBe(profile.sha256);
        const signed = await cert.signToXmlString({ signingKey: b.key });
        const report = await DCCAuditReport.verifyXml(signed, { trust: profile });
        expect(report.data.signers[0]).toMatchObject({ keyId: 'b', trustedKeyIndex: 1,
            attempts: [{ outcome: 'invalid', spkiSha256: hash(a.key.exportSubjectPublicKeyInfo()) },
                { outcome: 'valid', spkiSha256: hash(b.key.exportSubjectPublicKeyInfo()) }] });
        expect((await DCCAuditReport.verifyXml(signed, { trust: restored })).matches(report.toCbor())).toBe(true);
        const next = await DCCTrustProfile.create({ ...stored, keys: [a, b], revision: '2' });
        expect(next.sha256).not.toBe(profile.sha256);
        await expect(DCCTrustProfile.bind(stored, [a])).rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        await expect(DCCTrustProfile.bind(stored, [{ id: 'a', key: b.key }, { id: 'b', key: a.key }]))
            .rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
    });

    it('detects an in-place key rotation even during an asynchronous verification', async () => {
        const first = await key(11);
        const second = await key(12);
        let current = first;
        const provider = {
            algorithm: first.algorithm,
            exportSubjectPublicKeyInfo: (): Uint8Array => current.exportSubjectPublicKeyInfo(),
            async verify(message: Uint8Array, signature: Uint8Array): Promise<boolean> {
                current = second;
                return current.verify(message, signature);
            },
        };
        const trust = await DCCTrustProfile.create({ id: 'lab', revision: '1', keys: [{ id: 'meter', key: provider }] });
        const signed = await cert.signToXmlString({ signingKey: second });
        await expect(DCCAuditReport.verifyXml(signed, { trust })).rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
    });

    it('rejects ambiguous key sets and conflicting sources of trust', async () => {
        const a = { id: 'a', key: await key(8) };
        const options = { id: 'lab', revision: '1' };
        for (const duplicate of [{ ...a, id: 'b' }, { ...a, key: await key(9) }]) {
            await expect(DCCTrustProfile.create({ ...options, keys: [a, duplicate] }))
                .rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        }
        const trust = await DCCTrustProfile.create({ ...options, keys: [] });
        await expect(DCCAuditReport.verifyXml(xml, { trust, importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo }))
            .rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        await expect(DCCAuditReport.verifyXml(xml, { trust, policy: 'RequireHybrid' }))
            .rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
    });
});
