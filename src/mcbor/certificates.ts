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
    CoseAlgorithms, CoseCertificateHash, HeaderLabel, bytesEqual, digest,
    type CoseHeaders, type CoseSignature,
} from '@vanaheimr/cose';
import { cbor, type CborValue } from '@vanaheimr/metrological-cbor';
import { DCCMcborError } from '../errors.js';
import { certificateSpki } from '../signatures/derReader.js';
import type { DCCSignatureAlgorithm } from '../signatures/profiles.js';
import type { DCCMcborSignOptions, DCCMcborVerifyOptions } from './signatures.js';

const x5chain = cbor.int(HeaderLabel.x5Chain);
const x5t = cbor.int(HeaderLabel.x5T);
const spki = cbor.text('spki');

function invalid(message: string): never {
    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', message);
}

function checkAlgorithm(algorithm: DCCSignatureAlgorithm | undefined): void {
    if (algorithm?.startsWith('hash-ml-dsa-'))
        invalid('HashML-DSA is excluded from X.509 / PKIX x5chain per RFC 9881 §8.3.');
}

export function checkBodyCertificates(body: CoseHeaders, extra: CoseHeaders): void {
    if (body.has(x5chain) || extra.has(x5chain) || body.has(x5t) || extra.has(x5t))
        invalid('COSE x5chain and x5t must identify an individual signer.');
}

// Read the original DER without converting the key through a provider. The DCC profiles
// include algorithms outside the COSE.TS X.509 key set. This checks no certification path.
function readChain(chain: readonly Uint8Array[]): { leaf: Uint8Array; subject: Uint8Array } {
    const leaf = chain[0];
    if (!leaf || chain.some(cert => !cert.length)) invalid('Expected non-empty DER certificates in x5chain.');
    try {
        const subject = certificateSpki(leaf, 3).slice();
        for (const cert of chain.slice(1)) certificateSpki(cert, 3);
        return { leaf, subject };
    } catch (cause) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Invalid DER certificate in COSE x5chain.', { cause });
    }
}

/** RFC 9360 binds either the entire ordered chain or the DER of the end-entity certificate. */
export function certificateHeaders(options: DCCMcborSignOptions): {
    protectedEntry?: cbor.CborEntry;
    extra: cbor.CborEntry[];
} {
    const { signingKey: key, certificateDer, certificateBinding, includeSpki = true } = options;
    const extra: cbor.CborEntry[] = [];
    if (certificateDer === undefined) {
        if (certificateBinding !== undefined) invalid('certificateBinding requires certificateDer.');
        if (includeSpki) extra.push([spki, cbor.bytes(key.exportSubjectPublicKeyInfo())]);
        return { extra };
    }
    checkAlgorithm(key.algorithm);
    const input = certificateDer instanceof Uint8Array ? [certificateDer] : certificateDer;
    const chain = input.map(cert => new Uint8Array(cert));
    const { leaf, subject } = readChain(chain);
    if (!bytesEqual(key.exportSubjectPublicKeyInfo(), subject))
        invalid('COSE x5chain leaf does not match the signing key.');
    if (includeSpki) extra.push([spki, cbor.bytes(subject)]);
    const value = chain.length === 1 ? cbor.bytes(leaf) : cbor.array(chain.map(cert => cbor.bytes(cert)));
    const binding: string = certificateBinding ?? 'x5chain';
    if (binding === 'x5chain')
        return { protectedEntry: [x5chain, value], extra };
    if (binding !== 'x5t') invalid('Unsupported COSE certificate binding.');
    const hash = new CoseCertificateHash(CoseAlgorithms.SHA256, digest('sha256', leaf));
    extra.push([x5chain, value]);
    return { protectedEntry: [x5t, hash.toCbor()], extra };
}

function checkThumbprint(value: CborValue, leaf: Uint8Array): void {
    let hash: CoseCertificateHash;
    try {
        hash = CoseCertificateHash.fromCbor(value);
    } catch (cause) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Invalid protected COSE x5t.', { cause });
    }
    const id = hash.algorithm.id;
    const algorithm = id === CoseAlgorithms.SHA256.id ? 'sha256' :
        id === CoseAlgorithms.SHA384.id ? 'sha384' : id === CoseAlgorithms.SHA512.id ? 'sha512' : undefined;
    if (!algorithm || !bytesEqual(hash.value, digest(algorithm, leaf)))
        invalid('Protected COSE x5t must match the x5chain leaf using SHA-256, SHA-384 or SHA-512.');
}

type CertificatePolicy = Pick<DCCMcborVerifyOptions, 'requireProtectedCertificate' | 'allowLegacyUnprotectedCertificate'>;

/** Check the binding before invoking any importer. A bare SPKI is only a key lookup hint. */
export function readCertificate(signature: CoseSignature, algorithm: DCCSignatureAlgorithm | undefined,
                                options: CertificatePolicy = {}): { embedded?: Uint8Array; leafSpki?: Uint8Array } {
    const { protectedHeader: headers, unprotectedHeader: extra } = signature;
    const embedded = extra.get(spki);
    if (embedded && (embedded.type !== 'bytes' || !embedded.value.length))
        invalid('COSE unprotected "spki" header must be a non-empty byte string.');
    const bound = headers.get(x5chain);
    const thumbprint = headers.get(x5t);
    if (extra.has(x5t) || (bound && extra.has(x5chain)))
        invalid('Unprotected x5t or duplicate x5chain in COSE signer headers.');
    const chain = bound ?? extra.get(x5chain);
    if (!chain) {
        if (thumbprint || options.requireProtectedCertificate)
            invalid('Expected a protected certificate binding with an inline x5chain.');
        return embedded ? { embedded: embedded.value } : {};
    }
    checkAlgorithm(algorithm);
    if (!bound && !thumbprint && (options.requireProtectedCertificate || options.allowLegacyUnprotectedCertificate !== true))
        invalid('Unprotected COSE x5chain requires a protected x5t.');
    const certificates = (chain.type === 'array' ? chain.items : [chain]).map(cert => {
        if (cert.type !== 'bytes') invalid('COSE x5chain must contain byte strings.');
        return cert.value;
    });
    const { leaf, subject } = readChain(certificates);
    if (thumbprint) checkThumbprint(thumbprint, leaf);
    if (embedded && !bytesEqual(embedded.value, subject))
        invalid('COSE x5chain leaf public key does not match the spki header.');
    return { embedded: subject, leafSpki: subject };
}
