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

import { createHash, createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    CoseAlgorithms, CoseCurves, CoseHeaders, CoseKey, CoseSign, CoseSignature, HeaderLabel,
    algorithmById, bytesEqual, signWith,
} from '@vanaheimr/cose';
import { cbor, encode } from '@vanaheimr/metrological-cbor';
import { DCCMcborSignature, DCCSignatureAlgorithm, DigitalCalibrationCertificate, type DCCSigningKey } from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

interface Vector {
    profile: DCCSignatureAlgorithm;
    alg: number | string;
    signingInputSha256: string;
    envelopeSha256: string;
}

const fixture = (name: string): Buffer => readFileSync('tests/assets/audit/' + name);
const vectors = JSON.parse(fixture('cose-profiles-v1.json').toString('utf8')) as Vector[];
const voltage = CoseSign.parse(fixture('voltage.cbor'));
const payload = voltage.payload ?? new Uint8Array();
const externalAad = Uint8Array.of(0, 1, 255);
const hash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

// A deterministic test double isolates envelope and signing-input bytes from key generation,
// random signature salts and crypto provider versions. Only the EdDSA lengths are significant.
function recordingKey(vector: Vector): DCCSigningKey {
    function stamp(input: Uint8Array): Uint8Array {
        expect(hash(input), vector.profile).toBe(vector.signingInputSha256);
        const result = new Uint8Array(vector.profile === 'ed448' ? 114 : 64);
        result.set(createHash('sha512').update(input).digest());
        return result;
    }
    return {
        algorithm: vector.profile,
        exportSubjectPublicKeyInfo(): Uint8Array { throw new Error('No embedded key expected'); },
        sign: input => Promise.resolve(stamp(input)),
        verify: (input, sig) => Promise.resolve(bytesEqual(stamp(input), sig)),
    };
}

function publicKey(key: DCCKey, id: number): CoseKey {
    const algorithm = algorithmById(id);
    if (!algorithm) throw new Error('Unknown COSE algorithm');
    const parts = { algorithm };
    if (key.algorithm.includes('rsa')) {
        const spki = Buffer.from(key.exportSubjectPublicKeyInfo());
        const jwk = createPublicKey({ key: spki, type: 'spki', format: 'der' }).export({ format: 'jwk' });
        if (!jwk.n || !jwk.e) throw new Error('Expected an RSA public key');
        return CoseKey.fromRsaPublicKey(Buffer.from(jwk.n, 'base64url'), Buffer.from(jwk.e, 'base64url'), parts);
    }
    const raw = key.exportRawPublicKey();
    if (key.algorithm === 'ed25519' || key.algorithm === 'ed448')
        return CoseKey.fromOkpPublicKey(key.algorithm === 'ed25519' ? CoseCurves.Ed25519 : CoseCurves.Ed448, raw, parts);
    if (key.algorithm.startsWith('ml-dsa-')) return CoseKey.fromAkpPublicKey(algorithm, raw);
    const curve = key.algorithm === 'p256' ? CoseCurves.P256 : key.algorithm === 'p384' ? CoseCurves.P384 : CoseCurves.P521;
    const split = (raw.length + 1) / 2;
    return CoseKey.fromCoordinates(curve, raw.slice(1, split), raw.slice(split), parts);
}

describe('DCC v1 and COSE.TS', () => {
    it('preserves the original signing input and envelope for all 59 DCC profiles', async () => {
        expect(vectors).toHaveLength(59);
        expect(vectors.map(v => v.profile).sort()).toEqual(Object.values(DCCSignatureAlgorithm).sort());
        for (const vector of vectors) {
            const key = recordingKey(vector);
            const bytes = await DCCMcborSignature.sign(payload, {
                signingKey: key, kid: 'profile-v1', externalAad, includeSpki: false,
            });
            expect(hash(bytes), vector.profile).toBe(vector.envelopeSha256);
            const message = CoseSign.parse(bytes);
            expect(message.toBytes()).toEqual(bytes);
            const slot = message.signatures[0];
            if (!slot) throw new Error('Missing signature');
            expect(slot.protectedHeader.get(cbor.int(HeaderLabel.algorithm))).toEqual(
                typeof vector.alg === 'number' ? cbor.int(vector.alg) : cbor.text(vector.alg));
            expect(hash(message.toBeSigned(slot, { externalAad }))).toBe(vector.signingInputSha256);
            expect(await DCCMcborSignature.verify(bytes, { trustedKeys: [key], externalAad }))
                .toMatchObject({ authenticated: true, allValid: true, signatures: [vector.profile] });
        }
    });

    it('verifies real signatures for all 14 integer profiles directly with COSE.TS', async () => {
        const numeric = vectors.filter(v => typeof v.alg === 'number');
        expect(numeric).toHaveLength(14);
        for (const { profile, alg } of numeric) {
            if (typeof alg !== 'number') throw new Error('Expected integer alg');
            const signingKey = await DCCKey.generateKey(profile);
            try {
                const message = CoseSign.parse(await DCCMcborSignature.sign(payload, { signingKey, externalAad }));
                const key = publicKey(signingKey, alg);
                expect(message.verifyAll([key], { externalAad }), profile).toMatchObject({ verified: true });
                expect(message.verifyAll([key]).verified, profile).toBe(false);
            } finally {
                signingKey.destroy();
            }
        }
    });

    it('accepts a COSE.TS signature and preserves its protected bytes when appending a signer', async () => {
        const seed = new Uint8Array(32).fill(42);
        const key = await DCCKey.importRawPrivateKey('ed25519', seed, 'noble');
        const other = await DCCKey.generateKey('p384');
        try {
            const body = voltage.protectedHeaderBytes;
            const header = CoseHeaders.create(CoseAlgorithms.EdDSA).toProtectedBytes();
            const input = CoseSign.toBeSigned(body, header, payload, externalAad);
            const signature = signWith(CoseAlgorithms.EdDSA, CoseCurves.Ed25519, input, seed);
            const first = new CoseSignature(header, null, signature);
            const message = new CoseSign(body, null, payload, [first]);
            const appended = await DCCMcborSignature.sign(message.toBytes(), {
                signingKey: other, allowCoSigning: true, externalAad,
            });
            const parsed = CoseSign.parse(appended);
            expect(parsed.protectedHeaderBytes).toEqual(body);
            expect(parsed.signatures[0]?.toBytes()).toEqual(first.toBytes());
            expect(await DCCMcborSignature.verify(appended, { trustedKeys: [key, other], externalAad }))
                .toMatchObject({ authenticated: true, signatures: ['ed25519', 'p384'] });
        } finally {
            key.destroy();
            other.destroy();
        }
    });

    it('rejects an envelope without signatures when parsing and verifying', async () => {
        const bytes = encode(cbor.tag(98, cbor.array([
            cbor.bytes(voltage.protectedHeaderBytes), cbor.map([]), cbor.bytes(payload), cbor.array([]),
        ])));
        expect(() => DigitalCalibrationCertificate.parseAuto(bytes))
            .toThrow(expect.objectContaining({ code: 'ERR_MCBOR_INVALID' }));
        expect(await DCCMcborSignature.verify(bytes, { trustedKeys: [] }))
            .toMatchObject({ authenticated: false, errorCodes: ['ERR_MCBOR_SIGNATURE'] });
    });

    it('keeps per-signer evidence when a different signature has a noncanonical protected header', async () => {
        const first = voltage.signatures[0];
        if (!first) throw new Error('Missing fixture signature');
        // Map {1: -8}, with the negative integer deliberately encoded using one extra byte.
        const bad = new CoseSignature(Uint8Array.of(0xa1, 1, 0x38, 7), null, first.signature);
        const message = new CoseSign(voltage.protectedHeaderBytes, null, payload, [bad, first]);
        const lab = await DCCKey.importSubjectPublicKeyInfo('ed25519', fixture('lab.spki'));
        const bytes = encode(message.toCbor());
        expect(await DCCMcborSignature.verify(bytes, { trustedKeys: [lab] })).toMatchObject({
            authenticated: false, signers: [{ integrity: 'invalid' }, { integrity: 'valid' }],
        });
        await expect(DCCMcborSignature.sign(bytes, { signingKey: lab, allowCoSigning: true }))
            .rejects.toMatchObject({ code: 'ERR_MCBOR_SIGNATURE' });
    });

    it('applies the caller budget to protected signer bytes before verification and co-signing', async () => {
        const header = encode(cbor.map([
            [cbor.int(HeaderLabel.algorithm), cbor.int(CoseAlgorithms.EdDSA.id)],
            [cbor.int(100), cbor.array(Array.from({ length: 33 }, () => cbor.int(1)))],
        ]));
        const slot = new CoseSignature(header, null, new Uint8Array(64));
        const bytes = new CoseSign(voltage.protectedHeaderBytes, null, payload, [slot]).toBytes();
        const limits = { maxArrayItems: 32 };
        const key = await DCCKey.importSubjectPublicKeyInfo('ed25519', fixture('lab.spki'));
        expect(await DCCMcborSignature.verify(bytes, { limits, trustedKeys: [key] })).toMatchObject({
            authenticated: false, errorCodes: ['ERR_MCBOR_LIMIT_EXCEEDED'], signers: [{ integrity: 'notChecked' }],
        });
        await expect(DCCMcborSignature.sign(bytes, { limits, signingKey: key, allowCoSigning: true }))
            .rejects.toMatchObject({ code: 'ERR_MCBOR_LIMIT_EXCEEDED' });
    });
});
