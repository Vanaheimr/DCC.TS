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

import { createHash, createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    CoseAlgorithms, CoseHeaders, CoseSign, CoseSignature, HeaderLabel, X509Certificate as CoseCertificate,
} from '@vanaheimr/cose';
import { cbor, encode, type CborValue } from '@vanaheimr/metrological-cbor';
import { DCCAuditReport, DCCMcborSignature as COSE, DCCTrustProfile } from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

// Fixed Ed25519 test CA (seed byte 43) issued two different certificates to the
// same key (42) and one to a different key (44). No OS trust store or clock involved.
const fixture = JSON.parse(readFileSync('tests/assets/cose-x509.json', 'utf8')) as Record<'issuer' | 'leaf' | 'reissued' | 'other' | 'p384', string>;
const issuer = new Uint8Array(Buffer.from(fixture.issuer, 'base64'));
const leaf = new Uint8Array(Buffer.from(fixture.leaf, 'base64'));
const reissued = new Uint8Array(Buffer.from(fixture.reissued, 'base64'));
const other = new Uint8Array(Buffer.from(fixture.other, 'base64'));
const voltage = CoseSign.parse(readFileSync('tests/assets/audit/voltage.cbor'));
const payload = voltage.payload ?? new Uint8Array();
const x5chain = cbor.int(HeaderLabel.x5Chain);
const x5t = cbor.int(HeaderLabel.x5T);
const sha256 = (bytes: Uint8Array): Buffer => createHash('sha256').update(bytes).digest();
const thumb = (bytes: Uint8Array): CborValue => cbor.array([cbor.int(-16), cbor.bytes(new Uint8Array(sha256(bytes)))]);
const algorithm: cbor.CborEntry = [cbor.int(HeaderLabel.algorithm), cbor.int(CoseAlgorithms.EdDSA.id)];
const chain: cbor.CborEntry = [x5chain, cbor.bytes(leaf)];
const replacement: cbor.CborEntry = [x5chain, cbor.bytes(reissued)];
const fingerprint: cbor.CborEntry = [x5t, thumb(leaf)];
const failure = { allValid: false, authenticated: false, integrity: 'invalid' };
const code = 'ERR_MCBOR_SIGNATURE';
let signingKey: DCCKey;

beforeAll(async () => {
    signingKey = await DCCKey.importRawPrivateKey('ed25519', new Uint8Array(32).fill(42), 'noble');
});
afterAll(() => { signingKey.destroy(); });

function first(message: CoseSign): CoseSignature {
    const slot = message.signatures[0];
    if (!slot) throw new Error('Missing fixture signature');
    return slot;
}

// Build independently signed test envelopes, including combinations the DCC writer rejects.
async function envelope(protectedEntries: cbor.CborEntry[], extra: cbor.CborEntry[], signature?: Uint8Array): Promise<Uint8Array> {
    const body = voltage.protectedHeaderBytes;
    const header = encode(cbor.map([algorithm, ...protectedEntries]));
    const bytes = signature ?? await signingKey.sign(CoseSign.toBeSigned(body, header, payload));
    return new CoseSign(body, null, payload, [new CoseSignature(header, new CoseHeaders(extra), bytes)]).toBytes();
}

describe('DCC X.509 signer binding', () => {
    it('verifies both binding modes independently with the COSE.TS certificate chain API', async () => {
        const certificateDer = Buffer.from(fixture.p384, 'base64');
        const jwk = new X509Certificate(certificateDer).publicKey.export({ format: 'jwk' });
        const privateKey = createPrivateKey({ format: 'jwk', key: { ...jwk, d: Buffer.alloc(48, 45).toString('base64url') } });
        const key = await DCCKey.importPkcs8PrivateKey('p384', privateKey.export({ type: 'pkcs8', format: 'der' }));
        try {
            for (const certificateBinding of ['x5chain', 'x5t'] as const) {
                const signed = await COSE.sign(payload, { signingKey: key, certificateDer, certificateBinding });
                const message = CoseSign.parse(signed);
                const result = message.verifyWithCertificateChain(first(message), [CoseCertificate.parse(issuer)], {
                    requireProtectedCertificate: true, at: new Date('2026-12-01T00:00:00Z'),
                });
                expect(result.verified, result.verified ? '' : result.reason).toBe(true);
                expect(await COSE.verify(signed, { trustedKeys: [key] })).toMatchObject({ authenticated: true });
            }
        } finally {
            key.destroy();
        }
    });

    it('binds the complete ordered chain by default and rejects same-key DER substitution', async () => {
        const original = new X509Certificate(leaf);
        const second = new X509Certificate(reissued);
        expect(second.subject).not.toEqual(original.subject);
        expect(second.publicKey.equals(original.publicKey)).toBe(true);
        for (const cert of [original, second]) expect(cert.verify(new X509Certificate(issuer).publicKey)).toBe(true);
        const expected = cbor.array([cbor.bytes(leaf), cbor.bytes(issuer)]);
        const source = new Uint8Array(leaf);
        const pending = COSE.sign(payload, { signingKey, certificateDer: [source, issuer], includeSpki: false });
        source.fill(0);
        const bytes = await pending;
        const message = CoseSign.parse(bytes);
        const slot = first(message);
        expect(slot.protectedHeader.get(x5chain)).toEqual(expected);
        expect(slot.unprotectedHeader.isEmpty).toBe(true);
        expect(await COSE.verify(bytes, { trustedKeys: [signingKey], requireProtectedCertificate: true }))
            .toMatchObject({ authenticated: true, allValid: true });
        expect(await COSE.verify(bytes, { importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo }))
            .toMatchObject({ authenticated: false, allValid: true, keyTrust: 'untrusted' });
        for (const substituted of [[reissued, issuer], [leaf, other], [leaf]]) {
            const altered = await envelope([[x5chain, cbor.array(substituted.map(cert => cbor.bytes(cert)))]], [], slot.signature);
            expect(await COSE.verify(altered, { trustedKeys: [signingKey] })).toMatchObject(failure);
        }
    });

    it('binds the exact DER leaf by protected x5t and rejects same-key replacement before key import', async () => {
        const bytes = await COSE.sign(payload, { signingKey, certificateDer: leaf, certificateBinding: 'x5t', includeSpki: false });
        const message = CoseSign.parse(bytes);
        const slot = first(message);
        expect(slot.protectedHeader.get(x5t)).toEqual(thumb(leaf));
        expect(slot.unprotectedHeader.get(x5chain)).toEqual(cbor.bytes(leaf));
        expect(await COSE.verify(bytes, { trustedKeys: [signingKey], requireProtectedCertificate: true }))
            .toMatchObject({ authenticated: true });
        const importer = vi.fn(DCCKey.importSubjectPublicKeyInfo);
        for (const extra of [[replacement], []]) {
            const altered = await envelope([fingerprint], extra, slot.signature);
            expect(await COSE.verify(altered, { importEmbeddedKey: importer, allowLegacyUnprotectedCertificate: true }))
                .toMatchObject({ ...failure, errorCodes: [code] });
            expect(await COSE.verify(altered, { trustedKeys: [signingKey] })).toMatchObject(failure);
            await expect(COSE.sign(altered, { signingKey, allowCoSigning: true })).rejects.toMatchObject({ code });
        }
        expect(importer).not.toHaveBeenCalled();
    });

    it('requires explicit legacy opt-in and enforces a certificate on each signer when requested', async () => {
        const legacy = await envelope([], [chain]);
        const trustedKeys = [signingKey];
        const compatibility = { trustedKeys, allowLegacyUnprotectedCertificate: true };
        expect(await COSE.verify(legacy, { trustedKeys })).toMatchObject({ ...failure, errorCodes: [code] });
        expect(await COSE.verify(legacy, compatibility)).toMatchObject({ authenticated: true });
        expect(await COSE.verify(legacy, { ...compatibility, requireProtectedCertificate: true })).toMatchObject(failure);
        await expect(COSE.sign(legacy, { signingKey, allowCoSigning: true })).rejects.toMatchObject({ code });
        const bound = await COSE.sign(payload, { signingKey, kid: 'lab', certificateDer: leaf });
        const mixed = await COSE.sign(bound, { signingKey, allowCoSigning: true });
        expect(first(CoseSign.parse(mixed)).toBytes()).toEqual(first(CoseSign.parse(bound)).toBytes());
        expect(await COSE.verify(mixed, { trustedKeys })).toMatchObject({ authenticated: true });
        expect(await COSE.verify(mixed, { trustedKeys, requireProtectedCertificate: true })).toMatchObject({
            ...failure, signers: [{ integrity: 'valid' }, { integrity: 'invalid', errorCode: code }],
        });
    });

    it('refuses malformed or mismatched certificates before signing and checks the verified key independently', async () => {
        const sign = vi.fn((data: Uint8Array) => signingKey.sign(data));
        const key = { algorithm: signingKey.algorithm, sign, verify: signingKey.verify.bind(signingKey),
            exportSubjectPublicKeyInfo: (): Uint8Array => signingKey.exportSubjectPublicKeyInfo() };
        for (const certificateDer of [[], [leaf, new Uint8Array()], [leaf, Uint8Array.of(1)], other]) {
            await expect(COSE.sign(payload, { signingKey: key, certificateDer, includeSpki: false }))
                .rejects.toMatchObject({ code });
        }
        await expect(COSE.sign(payload, { signingKey: key, certificateBinding: 'x5t' })).rejects.toMatchObject({ code });
        expect(sign).not.toHaveBeenCalled();
        const mismatched: cbor.CborEntry = [x5chain, cbor.bytes(other)];
        const spki: cbor.CborEntry = [cbor.text('spki'), cbor.bytes(signingKey.exportSubjectPublicKeyInfo())];
        for (const extra of [[], [spki]]) {
            const spoofed = await envelope([mismatched], extra);
            expect(await COSE.verify(spoofed, { trustedKeys: [signingKey] })).toMatchObject({ ...failure, errorCodes: [code] });
            expect(await COSE.verify(spoofed, { importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo })).toMatchObject(failure);
        }
    });

    it('rejects ambiguous certificate headers and invalid thumbprints even on correctly signed inputs', async () => {
        const combinations: [cbor.CborEntry[], cbor.CborEntry[]][] = [
            [[chain], [replacement]], [[chain], [fingerprint]], [[], [chain, fingerprint]],
            [[chain, [x5t, thumb(reissued)]], []], [[fingerprint], []],
            [[[x5t, cbor.bytes(leaf)]], [chain]],
            [[[x5t, cbor.array([cbor.int(-16), cbor.bytes(new Uint8Array(31))])]], [chain]],
            [[[x5t, cbor.array([cbor.int(-14), cbor.bytes(new Uint8Array(20))])]], [chain]],
        ];
        for (const [headers, extra] of combinations) {
            const signed = await envelope(headers, extra);
            expect(await COSE.verify(signed, { trustedKeys: [signingKey], allowLegacyUnprotectedCertificate: true }))
                .toMatchObject({ ...failure, errorCodes: [code] });
        }
    });

    it('rejects shared body bindings and applies CBOR limits to a protected chain', async () => {
        const signed = await COSE.sign(payload, { signingKey, certificateDer: [leaf, issuer] });
        const message = CoseSign.parse(signed);
        const body = encode(cbor.map([...message.protectedHeader.parameters, chain]));
        for (const invalid of [
            new CoseSign(body, null, payload, message.signatures),
            new CoseSign(message.protectedHeaderBytes, new CoseHeaders([fingerprint]), payload, message.signatures),
        ]) {
            expect(await COSE.verify(invalid.toBytes(), { trustedKeys: [signingKey] }))
                .toMatchObject({ authenticated: false, errorCodes: [code], signers: [] });
        }
        // The envelope has four items. The nested chain exceeds that budget independently.
        const long = await COSE.sign(payload, { signingKey, certificateDer: [leaf, issuer, issuer, issuer, issuer] });
        const limits = { maxArrayItems: 4 };
        const limited = await COSE.verify(long, { limits, trustedKeys: [signingKey] });
        expect(limited).toMatchObject({ errorCodes: ['ERR_MCBOR_LIMIT_EXCEEDED'], signers: [{ integrity: 'notChecked' }] });
        await expect(COSE.sign(long, { allowCoSigning: true, signingKey, limits }))
            .rejects.toMatchObject({ code: 'ERR_MCBOR_LIMIT_EXCEEDED' });
    });

    it('records protected certificate bytes in audit evidence and refuses unbound chains during audit verification', async () => {
        const trust = await DCCTrustProfile.create({ id: 'lab', revision: '1', keys: [{ id: 'lab', key: signingKey }] });
        const signed = await COSE.sign(payload, { signingKey, certificateDer: leaf });
        const report = await DCCAuditReport.verifyMcbor(signed, { trust });
        expect(report.data.result.authenticated).toBe(true);
        expect(report.data.signers[0]?.signerProtected?.sha256)
            .toBe(sha256(first(CoseSign.parse(signed)).protectedHeaderBytes).toString('hex'));
        for (const altered of [await envelope([], [chain]), await envelope([fingerprint], [replacement])]) {
            const negative = await DCCAuditReport.verifyMcbor(altered, { trust });
            expect(negative.data.result).toMatchObject({ ...failure, errorCodes: [code] });
            expect(negative.data.signers[0]?.attempts).toEqual([]);
        }
    });
});
