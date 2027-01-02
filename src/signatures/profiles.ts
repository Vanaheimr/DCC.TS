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

import { DCCSignatureError } from '../errors.js';

export const CompositeMLDsaAlgorithm = Object.freeze({
    MLDSA44_WITH_RSA2048_PSS: 'mldsa44-rsa2048-pss-sha256',
    MLDSA44_WITH_RSA2048_PKCS15: 'mldsa44-rsa2048-pkcs15-sha256',
    MLDSA44_WITH_ED25519: 'mldsa44-ed25519-sha512',
    MLDSA44_WITH_ECDSA_P256: 'mldsa44-ecdsa-p256-sha256',
    MLDSA65_WITH_RSA3072_PSS: 'mldsa65-rsa3072-pss-sha512',
    MLDSA65_WITH_RSA3072_PKCS15: 'mldsa65-rsa3072-pkcs15-sha512',
    MLDSA65_WITH_RSA4096_PSS: 'mldsa65-rsa4096-pss-sha512',
    MLDSA65_WITH_RSA4096_PKCS15: 'mldsa65-rsa4096-pkcs15-sha512',
    MLDSA65_WITH_ECDSA_P256: 'mldsa65-ecdsa-p256-sha512',
    MLDSA65_WITH_ECDSA_P384: 'mldsa65-ecdsa-p384-sha512',
    MLDSA65_WITH_ECDSA_BP256: 'mldsa65-ecdsa-brainpoolp256r1-sha512',
    MLDSA65_WITH_ED25519: 'mldsa65-ed25519-sha512',
    MLDSA87_WITH_ECDSA_P384: 'mldsa87-ecdsa-p384-sha512',
    MLDSA87_WITH_ECDSA_BP384: 'mldsa87-ecdsa-brainpoolp384r1-sha512',
    MLDSA87_WITH_ED448: 'mldsa87-ed448-shake256',
    MLDSA87_WITH_RSA3072_PSS: 'mldsa87-rsa3072-pss-sha512',
    MLDSA87_WITH_RSA4096_PSS: 'mldsa87-rsa4096-pss-sha512',
    MLDSA87_WITH_ECDSA_P521: 'mldsa87-ecdsa-p521-sha512',
} as const);
export type CompositeMLDsaAlgorithm = typeof CompositeMLDsaAlgorithm[keyof typeof CompositeMLDsaAlgorithm];

/** NIST CSOR HashML-DSA profiles with SHA-512, distinct from pure ML-DSA. */
export const HashMLDsaAlgorithm = Object.freeze({
    HASH_ML_DSA_44_WITH_SHA512: 'hash-ml-dsa-44-with-sha512',
    HASH_ML_DSA_65_WITH_SHA512: 'hash-ml-dsa-65-with-sha512',
    HASH_ML_DSA_87_WITH_SHA512: 'hash-ml-dsa-87-with-sha512',
} as const);
export type HashMLDsaAlgorithm = typeof HashMLDsaAlgorithm[keyof typeof HashMLDsaAlgorithm];

/** RFC 9909 binds each SLH-DSA parameter set to one prehash. */
export const HashSlhDsaAlgorithm = Object.freeze({
    HASH_SLH_DSA_SHA2_128S_WITH_SHA256: 'hash-slh-dsa-sha2-128s-with-sha256',
    HASH_SLH_DSA_SHA2_128F_WITH_SHA256: 'hash-slh-dsa-sha2-128f-with-sha256',
    HASH_SLH_DSA_SHA2_192S_WITH_SHA512: 'hash-slh-dsa-sha2-192s-with-sha512',
    HASH_SLH_DSA_SHA2_192F_WITH_SHA512: 'hash-slh-dsa-sha2-192f-with-sha512',
    HASH_SLH_DSA_SHA2_256S_WITH_SHA512: 'hash-slh-dsa-sha2-256s-with-sha512',
    HASH_SLH_DSA_SHA2_256F_WITH_SHA512: 'hash-slh-dsa-sha2-256f-with-sha512',
    HASH_SLH_DSA_SHAKE_128S_WITH_SHAKE128: 'hash-slh-dsa-shake-128s-with-shake128',
    HASH_SLH_DSA_SHAKE_128F_WITH_SHAKE128: 'hash-slh-dsa-shake-128f-with-shake128',
    HASH_SLH_DSA_SHAKE_192S_WITH_SHAKE256: 'hash-slh-dsa-shake-192s-with-shake256',
    HASH_SLH_DSA_SHAKE_192F_WITH_SHAKE256: 'hash-slh-dsa-shake-192f-with-shake256',
    HASH_SLH_DSA_SHAKE_256S_WITH_SHAKE256: 'hash-slh-dsa-shake-256s-with-shake256',
    HASH_SLH_DSA_SHAKE_256F_WITH_SHAKE256: 'hash-slh-dsa-shake-256f-with-shake256',
} as const);
export type HashSlhDsaAlgorithm = typeof HashSlhDsaAlgorithm[keyof typeof HashSlhDsaAlgorithm];

const prehashArcs: Record<HashMLDsaAlgorithm | HashSlhDsaAlgorithm, number> = {
    'hash-ml-dsa-44-with-sha512': 32,
    'hash-ml-dsa-65-with-sha512': 33,
    'hash-ml-dsa-87-with-sha512': 34,
    'hash-slh-dsa-sha2-128s-with-sha256': 35,
    'hash-slh-dsa-sha2-128f-with-sha256': 36,
    'hash-slh-dsa-sha2-192s-with-sha512': 37,
    'hash-slh-dsa-sha2-192f-with-sha512': 38,
    'hash-slh-dsa-sha2-256s-with-sha512': 39,
    'hash-slh-dsa-sha2-256f-with-sha512': 40,
    'hash-slh-dsa-shake-128s-with-shake128': 41,
    'hash-slh-dsa-shake-128f-with-shake128': 42,
    'hash-slh-dsa-shake-192s-with-shake256': 43,
    'hash-slh-dsa-shake-192f-with-shake256': 44,
    'hash-slh-dsa-shake-256s-with-shake256': 45,
    'hash-slh-dsa-shake-256f-with-shake256': 46,
};

/** Returns the last arc under 2.16.840.1.101.3.4.3 for a prehash profile. */
export function prehashArc(id: string): number | undefined {
    return Object.hasOwn(prehashArcs, id) ? prehashArcs[id as keyof typeof prehashArcs] : undefined;
}

export const DCCSignatureAlgorithm = Object.freeze({
    ECDSA_P256_SHA256: 'p256', ECDSA_P384_SHA384: 'p384', ECDSA_P521_SHA512: 'p521',
    Ed25519: 'ed25519', Ed448: 'ed448',
    RSA_SHA256: 'rsa-sha256', RSA_SHA384: 'rsa-sha384', RSA_SHA512: 'rsa-sha512',
    RSA_PSS_SHA256: 'sha256-rsa-MGF1', RSA_PSS_SHA384: 'sha384-rsa-MGF1', RSA_PSS_SHA512: 'sha512-rsa-MGF1',
    ML_DSA_44: 'ml-dsa-44', ML_DSA_65: 'ml-dsa-65', ML_DSA_87: 'ml-dsa-87',
    SLH_DSA_SHA2_128S: 'slh-dsa-sha2-128s',
    SLH_DSA_SHA2_128F: 'slh-dsa-sha2-128f',
    SLH_DSA_SHA2_192S: 'slh-dsa-sha2-192s',
    SLH_DSA_SHA2_192F: 'slh-dsa-sha2-192f',
    SLH_DSA_SHA2_256S: 'slh-dsa-sha2-256s',
    SLH_DSA_SHA2_256F: 'slh-dsa-sha2-256f',
    SLH_DSA_SHAKE_128S: 'slh-dsa-shake-128s',
    SLH_DSA_SHAKE_128F: 'slh-dsa-shake-128f',
    SLH_DSA_SHAKE_192S: 'slh-dsa-shake-192s',
    SLH_DSA_SHAKE_192F: 'slh-dsa-shake-192f',
    SLH_DSA_SHAKE_256S: 'slh-dsa-shake-256s',
    SLH_DSA_SHAKE_256F: 'slh-dsa-shake-256f',
    ...HashMLDsaAlgorithm,
    ...HashSlhDsaAlgorithm,
    ...CompositeMLDsaAlgorithm,
} as const);
export type DCCSignatureAlgorithm = typeof DCCSignatureAlgorithm[keyof typeof DCCSignatureAlgorithm];

export const DCCSignaturePolicy = Object.freeze({
    RequireAllPresentValid: 'RequireAllPresentValid',
    RequirePostQuantum: 'RequirePostQuantum',
    RequireHybrid: 'RequireHybrid',
} as const);
export type DCCSignaturePolicy = typeof DCCSignaturePolicy[keyof typeof DCCSignaturePolicy];

export type Bytes = Uint8Array<ArrayBuffer>;

export const DCCCryptoProvider = Object.freeze({
    Auto: 'auto',
    WebCrypto: 'webcrypto',
    Noble: 'noble',
} as const);
export type DCCCryptoProvider = typeof DCCCryptoProvider[keyof typeof DCCCryptoProvider];

export interface CryptoKeyPair {
    publicKey: CryptoKey;
    privateKey: CryptoKey;
}

export interface DCCVerificationKey {
    readonly algorithm: DCCSignatureAlgorithm;
    exportSubjectPublicKeyInfo(): Uint8Array;
    verify(message: Uint8Array, signature: Uint8Array, context?: Uint8Array): Promise<boolean>;
}

export interface DCCSigningKey extends DCCVerificationKey {
    sign(message: Uint8Array, context?: Uint8Array): Promise<Uint8Array>;
}

export function isComposite(id: string): id is CompositeMLDsaAlgorithm {
    return Object.values<string>(CompositeMLDsaAlgorithm).includes(id);
}

export function family(id: DCCSignatureAlgorithm): 'composite' | 'pq' | 'classical' {
    if (isComposite(id)) return 'composite';
    return id.startsWith('ml-dsa-') || id.startsWith('slh-dsa-') || prehashArc(id) !== undefined ? 'pq' : 'classical';
}

export function digest(id: DCCSignatureAlgorithm): 'SHA-256' | 'SHA-384' | 'SHA-512' {
    if (id === 'p384' || id.includes('sha384')) return 'SHA-384';
    if (id === 'p256' || id === 'ed25519' || id === 'ml-dsa-44' ||
        (family(id) === 'classical' && id.includes('sha256'))) return 'SHA-256';
    return 'SHA-512';
}

export function signatureUri(id: DCCSignatureAlgorithm): string {
    if (!Object.values<string>(DCCSignatureAlgorithm).includes(id)) {
        throw new DCCSignatureError('ERR_SIGNATURE_ALGORITHM', 'Unsupported signature algorithm');
    }
    const arc = prehashArc(id);
    if (arc !== undefined) return `urn:oid:2.16.840.1.101.3.4.3.${arc}`;
    if (family(id) !== 'classical') return 'http://www.w3.org/2026/08/xmldsig-more#' + id;
    if (id.startsWith('ed')) return 'http://www.w3.org/2021/04/xmldsig-more#eddsa-' + id;
    if (id.endsWith('MGF1')) return 'http://www.w3.org/2007/05/xmldsig-more#' + id;
    const method = id.startsWith('p') ? 'ecdsa-' + digest(id).toLowerCase().replace('-', '') : id;
    return 'http://www.w3.org/2001/04/xmldsig-more#' + method;
}
