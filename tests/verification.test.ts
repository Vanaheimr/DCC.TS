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

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    DCCMcborSignature, DCCXmlSignature, DigitalCalibrationCertificate, type DCCVerifyOptions, type DCCSignatureResult, type DCCVerificationKey,
} from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

const xml = readFileSync('tests/assets/minimal_v3.4.0.xml', 'utf8');
const cert = DigitalCalibrationCertificate.parseValidated(xml);
const embedded = { importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo };

for (const format of ['XML', 'COSE']) describe(format + ' verification evidence', () => {
    const verify = (data: string | Uint8Array, options: DCCVerifyOptions = {}): Promise<DCCSignatureResult> => typeof data === 'string'
        ? DCCXmlSignature.verify(data, options)
        : DCCMcborSignature.verify(data, options);

    it('distinguishes unsigned, missing keys, embedded integrity and explicit trust', async () => {
        const signingKey = await DCCKey.generateKey('ed25519');
        const signed = format === 'XML' ? await cert.signToXmlString({ signingKey }) : await cert.signToMcborBytes({ signingKey });
        expect(await verify(format === 'XML' ? xml : cert.toMcborBytes())).toMatchObject({
            integrity: 'unsigned', allValid: false, keyTrust: 'notEstablished', policyStatus: 'notChecked',
        });
        expect(await verify(signed, embedded)).toMatchObject({
            integrity: 'valid', authenticated: false, keyTrust: 'untrusted', allValid: true,
            signers: [{ index: 0, algorithm: 'ed25519', integrity: 'valid', keySource: 'embedded' }],
            schema: format === 'XML' ? 'valid' : 'notChecked', schematron: 'notChecked',
        });
        for (const options of [{}, { ...embedded, trustedKeys: [] }]) {
            expect(await verify(signed, options)).toMatchObject({
                integrity: 'notChecked', keyTrust: 'notEstablished', authenticated: false, allValid: false,
            });
        }
        const trustedKeys = [signingKey];
        const result = await verify(signed, { trustedKeys, validateSchematron: true });
        expect(result).toMatchObject({
            integrity: 'valid', authenticated: true, keyTrust: 'trusted', policyStatus: 'valid',
            domainValidity: 'invalid', accepted: false, schema: 'valid', schematron: 'invalid', allValid: false, signers: [{ trustedKeyIndex: 0 }],
        });
        expect(result.validation?.findings.some(f => f.source === 'Schematron')).toBe(true);
        expect(Object.isFrozen(result.signers[0])).toBe(true);
        expect(await verify(signed, { trustedKeys, validateSchema: false, policy: 'RequireHybrid' })).toMatchObject({
            integrity: 'valid', authenticated: true, policyStatus: 'invalid', schema: 'notChecked', allValid: false,
        });
        const wrong = await DCCKey.generateKey('ed25519');
        expect(await verify(signed, { trustedKeys: [wrong] })).toMatchObject({
            integrity: 'invalid', authenticated: false, keyTrust: 'notEstablished', allValid: false,
        });
    });

    it('requires explicit trust and full domain validation for strict acceptance', async () => {
        const signingKey = await DCCKey.generateKey('p256');
        const valid = DigitalCalibrationCertificate.parseValidated(xml.replace('>1.0.0<', '>v1.0.0<'));
        const signed = format === 'XML' ? await valid.signToXmlString({ signingKey }) : await valid.signToMcborBytes({ signingKey });
        const trustedKeys = [signingKey];
        const full = { trustedKeys, validateSchematron: true };
        expect(await verify(signed, full)).toMatchObject({
            accepted: true, authenticated: true, domainValidity: 'valid', policyStatus: 'valid',
        });
        expect(await verify(signed, { trustedKeys, validateSchema: true })).toMatchObject({
            accepted: false, authenticated: true, domainValidity: 'notChecked', allValid: true,
        });
        expect(await verify(signed, { ...embedded, validateSchematron: true })).toMatchObject({
            accepted: false, authenticated: false, domainValidity: 'valid', allValid: true,
        });
        expect(await verify(signed, { ...full, policy: 'RequirePostQuantum' })).toMatchObject({
            accepted: false, authenticated: true, domainValidity: 'valid', policyStatus: 'invalid',
        });
    });

    it('records each signer and shares one key budget across a dual signature', async () => {
        const ec = await DCCKey.generateKey('p384');
        const pq = await DCCKey.generateKey('ml-dsa-44');
        const signed = format === 'XML' ? await cert.signHybridDualToXmlString(ec, pq) : await cert.signHybridDualToMcborBytes(ec, pq);
        const trustedKeys = [pq, ec];
        expect(await verify(signed, { trustedKeys, policy: 'RequireHybrid', maxSignatures: 2, maxKeyAttempts: 2 })).toMatchObject({
            integrity: 'valid', allValid: true, authenticated: true, isHybridProtected: true,
            signers: [{ trustedKeyIndex: 1 }, { trustedKeyIndex: 0 }],
        });
        expect(await verify(signed, { trustedKeys: [pq] })).toMatchObject({
            allValid: false, integrity: 'notChecked', signers: [{ integrity: 'notChecked' }, { integrity: 'valid' }],
        });
        expect(await verify(signed, { trustedKeys, maxKeyAttempts: 1 })).toMatchObject({
            allValid: false, authenticated: false, integrity: 'notChecked', errorCodes: ['ERR_SIGNATURE_LIMIT_EXCEEDED'],
            signers: [{ integrity: 'valid' }, { integrity: 'notChecked' }],
        });
        expect(await verify(signed, { trustedKeys, maxSignatures: 1 })).toMatchObject({
            allValid: false, signers: [], errorCodes: ['ERR_SIGNATURE_LIMIT_EXCEEDED'],
        });
    });
});

it('retains cryptographic evidence for an XSD-invalid signed mCBOR payload', async () => {
    const signingKey = await DCCKey.generateKey('ed25519');
    const invalid = DigitalCalibrationCertificate.parse(xml.replace('schemaVersion="3.4.0-rc.4"', 'schemaVersion="3.2.1"'));
    const bytes = await invalid.signToMcborBytes({ signingKey });
    expect(await DCCMcborSignature.verify(bytes, { trustedKeys: [signingKey], validateSchematron: true })).toMatchObject({
        allValid: false, integrity: 'valid', authenticated: true, domainValidity: 'invalid', accepted: false, schema: 'invalid', schematron: 'notChecked',
    });
});

it('continues past an unavailable key provider within the attempt budget', async () => {
    const signingKey = await DCCKey.generateKey('ed25519');
    const bytes = await cert.signToMcborBytes({ signingKey, includeSpki: false });
    const broken: DCCVerificationKey = {
        algorithm: signingKey.algorithm,
        exportSubjectPublicKeyInfo: () => signingKey.exportSubjectPublicKeyInfo(),
        verify: () => Promise.reject(new Error('Provider unavailable')),
    };
    expect(await DCCMcborSignature.verify(bytes, { trustedKeys: [broken, signingKey] })).toMatchObject({
        authenticated: true, signers: [{ trustedKeyIndex: 1 }],
    });
    expect(await DCCMcborSignature.verify(bytes, { trustedKeys: [broken] })).toMatchObject({
        authenticated: false, allValid: false, integrity: 'notChecked',
    });
});
