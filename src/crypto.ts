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

import {
    DCCError,
    DCCSignatureError,
    type DCCErrorCode,
    type DCCErrorOptions,
} from './errors.js';
import {
    CompositeMLDsaAlgorithm,
    DCCCryptoProvider,
    DCCSignatureAlgorithm,
    HashMLDsaAlgorithm,
    HashSlhDsaAlgorithm,
    family,
    signatureUri,
    type Bytes,
    type CryptoKeyPair,
    type DCCSigningKey,
} from './signatures/profiles.js';
import { identifier, material, type Material, type Input } from './signatures/material.js';
import { certificateSpki, decrypt, der, encrypt, pem, pkcs8, Reader, requireValid, spki, unpem, unwrap } from './signatures/der.js';

export {
    CompositeMLDsaAlgorithm,
    DCCCryptoProvider,
    DCCError,
    DCCKey as DCCCompositeKey,
    DCCSignatureAlgorithm,
    DCCSignatureError,
    HashMLDsaAlgorithm,
    HashSlhDsaAlgorithm,
    type Bytes,
    type CryptoKeyPair,
    type DCCErrorCode,
    type DCCErrorOptions,
};

type Algorithm = DCCSignatureAlgorithm;
type Provider = DCCCryptoProvider;

function resolve(id:Algorithm, provider:Provider): Provider {
    signatureUri(id);
    requireValid(Object.values(DCCCryptoProvider).includes(provider),'Unknown provider');
    const pq = family(id) !== 'classical';
    if (provider === 'webcrypto') requireValid(!pq,'Select Noble for post-quantum signatures');
    if (provider !== 'auto') return provider;
    return pq || id.startsWith('ed') ? 'noble' : 'webcrypto';
}

function secretTag(id:Algorithm): number | undefined {
    if (id.startsWith('ml-dsa-') || id.startsWith('hash-ml-dsa-')) return 128;
    if (id.startsWith('ed')) return 4;
    return undefined;
}

/** Key for DCC XMLDSig. Private material is excluded from serialization. */
export class DCCKey implements DCCSigningKey {
    readonly #key: Material;
    #disposed = false;
    private constructor(readonly algorithm: Algorithm, readonly provider: Provider, key: Material) {
        this.#key = key;
        Object.freeze(this);
    }

    private static async create(id:Algorithm,input:Input, preference:Provider, pair?:CryptoKeyPair): Promise<DCCKey> {
        const provider = resolve(id,preference);
        const key = await material(id,input,provider,pair);
        return new DCCKey(id,provider,key);
    }

    static generateKey(id:Algorithm, provider:Provider = 'auto'): Promise<DCCKey> {
        return DCCKey.create(id,{},provider);
    }

    /** Allows non-extractable signing keys, including WebCrypto keys held by the application. */
    static fromCryptoKeyPair(id:Algorithm, pair:CryptoKeyPair): Promise<DCCKey> {
        return DCCKey.create(id,{},'webcrypto',pair);
    }

    static importRawPublicKey(id:Algorithm, bytes:Uint8Array, provider:Provider = 'auto'): Promise<DCCKey> {
        return DCCKey.create(id,{publicKey:new Uint8Array(bytes)},provider);
    }

    static importRawPrivateKey(id:Algorithm, bytes:Uint8Array, provider:Provider = 'auto'): Promise<DCCKey> {
        return DCCKey.create(id,{secret:new Uint8Array(bytes)},provider);
    }

    static readonly importSubjectPublicKeyInfo = async (id:Algorithm, data:Uint8Array, provider:Provider = 'auto'): Promise<DCCKey> => {
        return DCCKey.importRawPublicKey(id,unwrap(data,identifier(id),false),provider);
    };

    /** Extracts the SPKI of an already trusted DER certificate. No chain or validity checks. */
    static async fromTrustedCertificate(id:Algorithm, data:Uint8Array, provider:Provider = 'auto'): Promise<DCCKey> {
        requireValid(!id.startsWith('hash-ml-dsa-'), 'HashML-DSA requires a standalone public key (RFC 9881 §8.3)');
        return DCCKey.importSubjectPublicKeyInfo(id,certificateSpki(data),provider);
    }

    static async importPkcs8PrivateKey(id:Algorithm, data:Uint8Array, provider:Provider = 'auto'): Promise<DCCKey> {
        let value = unwrap(data,identifier(id),true);
        const tag = secretTag(id);
        if (tag !== undefined) {
            const r = new Reader(value);
            value = r.take(tag);
            r.end();
        }
        return DCCKey.importRawPrivateKey(id,value,provider);
    }

    static async importEncryptedPkcs8PrivateKey(id:Algorithm, data:Uint8Array, password:string, provider:Provider = 'auto'): Promise<DCCKey> {
        const plain = await decrypt(data,password);
        try { return await DCCKey.importPkcs8PrivateKey(id,plain,provider); }
        finally { plain.fill(0); }
    }

    static async importFromPem(id:Algorithm, text:string, password?:string, provider:Provider = 'auto'): Promise<DCCKey> {
        if (text.trimStart().startsWith('-----BEGIN CERTIFICATE-----'))
            return DCCKey.fromTrustedCertificate(id,unpem('CERTIFICATE',text),provider);
        if (text.trimStart().startsWith('-----BEGIN PUBLIC KEY-----'))
            return DCCKey.importSubjectPublicKeyInfo(id,unpem('PUBLIC KEY',text),provider);
        if (password !== undefined)
            return DCCKey.importEncryptedPkcs8PrivateKey(id,unpem('ENCRYPTED PRIVATE KEY',text),password,provider);
        const data = unpem('PRIVATE KEY',text);
        try { return await DCCKey.importPkcs8PrivateKey(id,data,provider); }
        finally { data.fill(0); }
    }

    exportRawPublicKey(): Uint8Array { return this.#key.publicKey.slice(); }
    exportSubjectPublicKeyInfo(): Bytes { return spki(identifier(this.algorithm),this.#key.publicKey); }
    exportSubjectPublicKeyInfoPem(): string { return pem('PUBLIC KEY',this.exportSubjectPublicKeyInfo()); }
    exportRawPrivateKey(): Uint8Array {
        requireValid(!this.#disposed && this.#key.secret,'Exportable private key required');
        return this.#key.secret.slice();
    }
    exportPkcs8PrivateKey(): Bytes {
        const secret = this.exportRawPrivateKey();
        const tag = secretTag(this.algorithm);
        try { return pkcs8(identifier(this.algorithm),tag === undefined ? secret : der(tag,secret)); }
        finally { secret.fill(0); }
    }
    exportPkcs8PrivateKeyPem(): string {
        const bytes = this.exportPkcs8PrivateKey();
        try { return pem('PRIVATE KEY',bytes); }
        finally { bytes.fill(0); }
    }
    async exportEncryptedPkcs8PrivateKey(password:string,iterations = 600000): Promise<Bytes> {
        const plain = this.exportPkcs8PrivateKey();
        try { return await encrypt(plain,password,iterations); }
        finally { plain.fill(0); }
    }
    async exportEncryptedPkcs8PrivateKeyPem(password:string,iterations = 600000): Promise<string> {
        return pem('ENCRYPTED PRIVATE KEY',await this.exportEncryptedPkcs8PrivateKey(password,iterations));
    }
    async sign(data:Uint8Array,context:Uint8Array = new Uint8Array()): Promise<Uint8Array> {
        requireValid(!this.#disposed && (!context.length || family(this.algorithm) !== 'classical'),'Invalid key or context');
        return this.#key.sign(new Uint8Array(data),new Uint8Array(context));
    }
    async verify(data:Uint8Array,signature:Uint8Array,context:Uint8Array = new Uint8Array()): Promise<boolean> {
        if (this.#disposed || (context.length && family(this.algorithm) === 'classical')) return false;
        return this.#key.verify(new Uint8Array(data),new Uint8Array(signature),new Uint8Array(context));
    }
    /** Best-effort clearing of owned key buffers. Does not revoke caller-owned keys. */
    destroy(): void {
        this.#disposed = true;
        this.#key.destroy?.();
        this.#key.secret?.fill(0);
    }
}
