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
import { createPrivateKey, createPublicKey, X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { DCCSignatureError, DCCXmlSignature, DigitalCalibrationCertificate } from '../src/index.js';
import { DCCKey, CompositeMLDsaAlgorithm, HashMLDsaAlgorithm, HashSlhDsaAlgorithm } from '../src/crypto.js';

const xml = readFileSync('tests/assets/minimal_v3.4.0.xml', 'utf8');
const message = new TextEncoder().encode('DCC 3.4.0');
const context = Uint8Array.of(42);

describe('DCC XML signatures', () => {
    it('extracts the same public key as Node from a bundled X.509 certificate', async () => {
        const cert = rootCertificates.map(pem => new X509Certificate(pem))
            .find(item => item.publicKey.asymmetricKeyDetails?.namedCurve === 'prime256v1');
        if (!cert) throw Error('No bundled P-256 certificate');
        const key = await DCCKey.importFromPem('p256', cert.toString());
        const expected = cert.publicKey.export({ type:'spki', format:'der' });
        expect(key.exportSubjectPublicKeyInfo()).toEqual(new Uint8Array(expected));
        await expect(DCCKey.fromTrustedCertificate('p384', cert.raw)).rejects.toThrow(DCCSignatureError);
    });

    it('exchanges encrypted PKCS#8 keys with the Node crypto provider', async () => {
        const original = await DCCKey.generateKey('ed25519');
        const passphrase = 'Kalibrierung-µ';
        const pem = await original.exportEncryptedPkcs8PrivateKeyPem(passphrase, 1000);
        const imported = createPrivateKey({ key:pem, passphrase });
        const spki = createPublicKey(imported).export({ type:'spki', format:'der' });
        expect(original.exportSubjectPublicKeyInfo()).toEqual(new Uint8Array(spki));
        const der = imported.export({ type:'pkcs8', format:'der', cipher:'aes-256-cbc', passphrase });
        const key = await DCCKey.importEncryptedPkcs8PrivateKey('ed25519', der, passphrase);
        expect(await original.verify(message, await key.sign(message))).toBe(true);
    });

    it('authenticates the original XML only with explicit trust', async () => {
        const signingKey = await DCCKey.generateKey('p256');
        const signed = await DCCXmlSignature.sign(xml, { signingKey });
        const trustedKeys = [await DCCKey.importFromPem('p256', signingKey.exportSubjectPublicKeyInfoPem(), undefined, 'noble')];
        const embedded = { importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo };
        expect((await DCCXmlSignature.verify(signed)).allValid).toBe(false);
        expect((await DCCXmlSignature.verify(signed, embedded)).allValid).toBe(true);
        expect((await DCCXmlSignature.verify(signed, { ...embedded, trustedKeys: [] })).allValid).toBe(false);
        expect((await DCCXmlSignature.verify(signed, { trustedKeys })).allValid).toBe(true);
        expect((await DCCXmlSignature.verify(signed, { trustedKeys, policy:'RequirePostQuantum' })).allValid).toBe(false);
        for (const changed of [
            xml,
            signed.replace('URI=""', 'URI="https://example.invalid/"'),
            signed.replace('enveloped-signature', 'unsupported'),
            signed.replace('<Signature ', ' <Signature '),
            signed.replace('<Signature ', '<?instruction test?><Signature '),
            signed.replace('3.4.0-rc.4', '3.3.0'),
        ]) {
            expect(changed).not.toBe(signed);
            expect((await DCCXmlSignature.verify(changed, { trustedKeys, validateSchema:false })).allValid).toBe(false);
        }
        await expect(DCCXmlSignature.sign(signed, { signingKey, allowCoSigning:true })).rejects.toThrow(DCCSignatureError);
        await expect(DigitalCalibrationCertificate.parse(signed).signToXmlString({ signingKey })).rejects.toThrow(DCCSignatureError);
    });

    it('requires both signatures and the exact co-signing transform for hybrid protection', async () => {
        const a = await DCCKey.generateKey('ed448');
        const b = await DCCKey.generateKey('ml-dsa-65');
        const trustedKeys = [a,b];
        const first = await DCCXmlSignature.sign(xml, { signingKey:a, allowCoSigning:true });
        const signed = await DCCXmlSignature.sign(first, { signingKey:b, allowCoSigning:true });
        expect(await DCCXmlSignature.verify(signed, { trustedKeys, policy:'RequireHybrid' })).toMatchObject({
            allValid:true, isHybridProtected:true, isQuantumResistant:true, signatures:['ed448','ml-dsa-65'],
        });
        expect((await DCCXmlSignature.verify(first, { trustedKeys, policy:'RequireHybrid' })).allValid).toBe(false);
        expect((await DCCXmlSignature.verify(signed, { trustedKeys:[a] })).allValid).toBe(false);
        const changed = signed.replace('<dsig-xpath:XPath xmlns:ds="', '<dsig-xpath:XPath xmlns:ds="urn:other:');
        expect((await DCCXmlSignature.verify(changed, { trustedKeys })).allValid).toBe(false);
        await expect(DigitalCalibrationCertificate.parse(xml).signHybridDualToXmlString(b,a)).rejects.toThrow(DCCSignatureError);
    });

    it('uses application-owned non-extractable WebCrypto signing keys', async () => {
        const pair = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-384'}, false, ['sign','verify']);
        const key = await DCCKey.fromCryptoKeyPair('p384', pair);
        expect(() => key.exportPkcs8PrivateKey()).toThrow(DCCSignatureError);
        expect(await key.verify(message, await key.sign(message))).toBe(true);
        await expect(DCCKey.fromCryptoKeyPair('p256', pair)).rejects.toThrow();
    });

    it.each(['rsa-sha256','sha384-rsa-MGF1','slh-dsa-sha2-128f','slh-dsa-shake-128f','ml-dsa-44','ed25519'] as const)(
        'signs and verifies %s after PEM import', async id => {
            const original = await DCCKey.generateKey(id);
            const signingKey = await DCCKey.importFromPem(id, original.exportPkcs8PrivateKeyPem());
            const publicKey = await DCCKey.importFromPem(id, original.exportSubjectPublicKeyInfoPem());
            const signed = await DCCXmlSignature.sign(xml, { signingKey });
            const result = await DCCXmlSignature.verify(signed, { trustedKeys:[publicKey] });
            expect(result.allValid).toBe(true);
            expect(result.isQuantumResistant).toBe(id.includes('dsa-'));
            await expect(publicKey.sign(message)).rejects.toThrow();
        }, 30000);
});

describe('HashML-DSA', () => {
    it.each([
        [HashMLDsaAlgorithm.HASH_ML_DSA_44_WITH_SHA512, 'ml-dsa-44', 32, 2420],
        [HashMLDsaAlgorithm.HASH_ML_DSA_65_WITH_SHA512, 'ml-dsa-65', 33, 3309],
        [HashMLDsaAlgorithm.HASH_ML_DSA_87_WITH_SHA512, 'ml-dsa-87', 34, 4627],
    ] as const)('binds %s to its prehash, context and key identifier', async (id, pure, arc, length) => {
        const key = await DCCKey.generateKey(id);
        const spki = key.exportSubjectPublicKeyInfo();
        const verifier = await DCCKey.importSubjectPublicKeyInfo(id, spki);
        const imported = await DCCKey.importPkcs8PrivateKey(id, key.exportPkcs8PrivateKey());
        const pureKey = await DCCKey.importRawPublicKey(pure, key.exportRawPublicKey());
        try {
            const ctx = new Uint8Array(255).fill(42);
            const signature = await imported.sign(message, ctx);
            expect(signature.length).toBe(length);
            expect(await verifier.verify(message, signature, ctx)).toBe(true);
            expect(await verifier.verify(message, signature)).toBe(false);
            expect(await pureKey.verify(message, signature, ctx)).toBe(false);
            expect(await verifier.verify(message, signature.subarray(1), ctx)).toBe(false);
            expect(await verifier.verify(message, signature, new Uint8Array(256))).toBe(false);
            await expect(imported.sign(message, new Uint8Array(256))).rejects.toThrow();
            await expect(verifier.sign(message)).rejects.toThrow();
            await expect(DCCKey.importSubjectPublicKeyInfo(pure, spki)).rejects.toThrow();
            await expect(DCCKey.importSubjectPublicKeyInfo(id, pureKey.exportSubjectPublicKeyInfo())).rejects.toThrow();
            await expect(DCCKey.importPkcs8PrivateKey(pure, key.exportPkcs8PrivateKey())).rejects.toThrow();
            const signed = await DCCXmlSignature.sign(xml, { signingKey:imported });
            expect(signed).toContain(`urn:oid:2.16.840.1.101.3.4.3.${arc}`);
            expect(await DCCXmlSignature.verify(signed, { trustedKeys:[verifier], policy:'RequirePostQuantum' }))
                .toMatchObject({ allValid:true, isQuantumResistant:true, isHybridProtected:false, signatures:[id] });
        } finally {
            for (const handle of [key, imported, verifier, pureKey]) handle.destroy();
        }
    });
});

describe('HashSLH-DSA', () => {
    it.each(Object.values(HashSlhDsaAlgorithm))('round-trips %s with a context', async id => {
        const key = await DCCKey.generateKey(id);
        const spki = key.exportSubjectPublicKeyInfo();
        const verifier = await DCCKey.importSubjectPublicKeyInfo(id, spki);
        const imported = await DCCKey.importPkcs8PrivateKey(id, key.exportPkcs8PrivateKey());
        try {
            const signature = await imported.sign(message, context);
            expect(await verifier.verify(message, signature, context)).toBe(true);
            expect(await verifier.verify(message, signature)).toBe(false);
            expect(await verifier.verify(message, signature.subarray(1), context)).toBe(false);
            expect(await verifier.verify(message, signature, new Uint8Array(256))).toBe(false);
            await expect(imported.sign(message, new Uint8Array(256))).rejects.toThrow();
            await expect(verifier.sign(message)).rejects.toThrow();
            const pure = spki.slice();
            const arc = pure[14];
            if (arc === undefined) throw Error('Missing algorithm OID');
            pure[14] = arc - 15;
            await expect(DCCKey.importSubjectPublicKeyInfo(id, pure)).rejects.toThrow();
        } finally {
            key.destroy();
            imported.destroy();
            verifier.destroy();
        }
    }, 120000);

    it('binds the HashSLH-DSA algorithm to the XML signature', async () => {
        const id = HashSlhDsaAlgorithm.HASH_SLH_DSA_SHA2_128F_WITH_SHA256;
        const signingKey = await DCCKey.generateKey(id);
        const signed = await DCCXmlSignature.sign(xml, { signingKey });
        expect(signed).toContain('urn:oid:2.16.840.1.101.3.4.3.36');
        const trustedKeys = [signingKey];
        expect(await DCCXmlSignature.verify(signed, { trustedKeys, policy:'RequirePostQuantum' }))
            .toMatchObject({ allValid:true, isQuantumResistant:true, isHybridProtected:false, signatures:[id] });
        await expect(DCCKey.importSubjectPublicKeyInfo('slh-dsa-sha2-128f', signingKey.exportSubjectPublicKeyInfo())).rejects.toThrow();
        signingKey.destroy();
    }, 30000);
});

describe('Composite ML-DSA', () => {
    it.each(Object.values(CompositeMLDsaAlgorithm))('round-trips %s with a context', async id => {
        const key = await DCCKey.generateKey(id);
        const pem = await key.exportEncryptedPkcs8PrivateKeyPem('test', 1000);
        const publicKey = await DCCKey.importSubjectPublicKeyInfo(id, key.exportSubjectPublicKeyInfo());
        const raw = key.exportRawPrivateKey();
        key.destroy();
        expect(() => key.exportRawPrivateKey()).toThrow();
        await expect(key.sign(message)).rejects.toThrow();
        const restored = await DCCKey.importFromPem(id, pem, 'test');
        expect(restored.exportRawPrivateKey()).toEqual(raw);
        const signature = await restored.sign(message,context);
        expect(await publicKey.verify(message,signature,context)).toBe(true);
        expect(await publicKey.verify(message,signature)).toBe(false);
        await expect(restored.sign(message,new Uint8Array(256))).rejects.toThrow();
    }, 30000);

    it('rejects incorrect passwords, mismatched OIDs and trailing DER data', async () => {
        const id = CompositeMLDsaAlgorithm.MLDSA44_WITH_ED25519;
        const key = await DCCKey.generateKey(id);
        const pem = await key.exportEncryptedPkcs8PrivateKeyPem('test', 1000);
        await expect(DCCKey.importFromPem(id,pem,'other')).rejects.toThrow();
        const data = key.exportPkcs8PrivateKey();
        await expect(DCCKey.importPkcs8PrivateKey('ed25519',data)).rejects.toThrow();
        await expect(DCCKey.importPkcs8PrivateKey(id,Uint8Array.of(...data,0))).rejects.toThrow();
    });
});
