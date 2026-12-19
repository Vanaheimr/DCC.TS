/*
 * Copyright (c) 2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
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
    ...CompositeMLDsaAlgorithm,
} as const);
export type DCCSignatureAlgorithm = typeof DCCSignatureAlgorithm[keyof typeof DCCSignatureAlgorithm];

export const DCCSignaturePolicy = Object.freeze({
    RequireAllPresentValid: 'RequireAllPresentValid',
    RequirePostQuantum: 'RequirePostQuantum',
    RequireHybrid: 'RequireHybrid',
} as const);
export type DCCSignaturePolicy = typeof DCCSignaturePolicy[keyof typeof DCCSignaturePolicy];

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
    return id.startsWith('ml-dsa-') || id.startsWith('slh-dsa-') ? 'pq' : 'classical';
}

export function digest(id: DCCSignatureAlgorithm): 'SHA-256' | 'SHA-384' | 'SHA-512' {
    if (id === 'p384' || id.includes('sha384')) return 'SHA-384';
    if (id === 'p256' || id === 'ed25519' || id === 'ml-dsa-44' ||
        (family(id) === 'classical' && id.includes('sha256'))) return 'SHA-256';
    return 'SHA-512';
}

export function signatureUri(id: DCCSignatureAlgorithm): string {
    if (!Object.values<string>(DCCSignatureAlgorithm).includes(id)) throw Error('Unsupported signature algorithm');
    if (family(id) !== 'classical') return 'http://www.w3.org/2026/08/xmldsig-more#' + id;
    if (id.startsWith('ed')) return 'http://www.w3.org/2021/04/xmldsig-more#eddsa-' + id;
    if (id.endsWith('MGF1')) return 'http://www.w3.org/2007/05/xmldsig-more#' + id;
    const method = id.startsWith('p') ? 'ecdsa-' + digest(id).toLowerCase().replace('-', '') : id;
    return 'http://www.w3.org/2001/04/xmldsig-more#' + method;
}
