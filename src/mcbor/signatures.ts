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

import {
    cbor,
    decode,
    encode,
    type CborValue,
} from '@vanaheimr/metrological-cbor';

type CborArray = cbor.CborArray;
type CborEntry = cbor.CborEntry;
type CborMap   = cbor.CborMap;
import type { DigitalCalibrationCertificate } from '../dcc/certificate.js';
import { DCCMcborError } from '../errors.js';
import {
    DCCSignatureAlgorithm,
    DCCSignaturePolicy,
    family,
    type DCCSigningKey,
    type DCCVerificationKey,
} from '../signatures/profiles.js';
import type { DCCSignatureResult, DCCVerifyOptions } from '../signatures/xml.js';
import {
    COSE_SIGN_TAG,
    MCBOR_DCC_MEDIA_TYPE,
    SELF_DESCRIBED_CBOR_TAG,
    decodeCertificateFromMcbor,
    encodeCertificateToMcbor,
    type EncodeMcborOptions,
} from './codec.js';

/** COSE Header Parameter Labels (RFC 9052 / RFC 9360). */
const COSE_HEADER_ALG          = 1n;
const COSE_HEADER_CRIT         = 2n;
const COSE_HEADER_CONTENT_TYPE = 3n;
const COSE_HEADER_KID          = 4n;
const COSE_HEADER_X5CHAIN      = 33n;
const COSE_HEADER_SPKI         = 'spki';

const INTEGER_ALG_BY_PROFILE: Readonly<Partial<Record<DCCSignatureAlgorithm, number>>> = Object.freeze({
    'p256':            -7,
    'p384':            -35,
    'p521':            -36,
    'ed25519':         -8,
    'ed448':           -8,
    'rsa-sha256':      -257,
    'rsa-sha384':      -258,
    'rsa-sha512':      -259,
    'sha256-rsa-MGF1': -37,
    'sha384-rsa-MGF1': -38,
    'sha512-rsa-MGF1': -39,
    'ml-dsa-44':       -48,
    'ml-dsa-65':       -49,
    'ml-dsa-87':       -50,
});

const PROFILE_CANDIDATES_BY_INTEGER_ALG: ReadonlyMap<bigint, readonly DCCSignatureAlgorithm[]> = new Map<
    bigint,
    readonly DCCSignatureAlgorithm[]
>([
    [-7n,   ['p256']],
    [-35n,  ['p384']],
    [-36n,  ['p521']],
    [-8n,   ['ed25519', 'ed448']],
    [-257n, ['rsa-sha256']],
    [-258n, ['rsa-sha384']],
    [-259n, ['rsa-sha512']],
    [-37n,  ['sha256-rsa-MGF1']],
    [-38n,  ['sha384-rsa-MGF1']],
    [-39n,  ['sha512-rsa-MGF1']],
    [-48n,  ['ml-dsa-44']],
    [-49n,  ['ml-dsa-65']],
    [-50n,  ['ml-dsa-87']],
    // Provisional integer accepted on verify for interoperability (`MCBOR-DCC.md` §6.2):
    [-58n,  ['mldsa44-ed25519-sha512']],
]);

const ALL_ALGORITHMS = new Set<string>(Object.values(DCCSignatureAlgorithm));

/**
 * Options for signing an mCBOR-DCC document via {@link DCCMcborSignature}.sign.
 */
export interface DCCMcborSignOptions extends EncodeMcborOptions {
    /** Private signing key (`DCCKey` or custom {@link DCCSigningKey}). */
    readonly signingKey:      DCCSigningKey;
    /** Must be `true` when appending a co-signature to an already-signed `COSE_Sign` envelope. */
    readonly allowCoSigning?: boolean | undefined;
    /** Optional COSE key identifier (`4: kid`, UTF-8 string or raw bytes) placed in the signer protected header. */
    readonly kid?:            Uint8Array | string | undefined;
    /** Optional DER X.509 certificate or certificate chain (`33: x5chain`) placed in the signer unprotected header. */
    readonly certificateDer?: Uint8Array | readonly Uint8Array[] | undefined;
    /** Optional external additional authenticated data (`external_aad`, defaults to `h''`). */
    readonly externalAad?:    Uint8Array | undefined;
    /** Whether to embed `"spki": signingKey.exportSubjectPublicKeyInfo()` in the unprotected header (default: `true`). */
    readonly includeSpki?:    boolean | undefined;
}

/**
 * Options for {@link DCCMcborSignature}.signMulti.
 */
export type DCCMcborMultiSignOptions = Omit<DCCMcborSignOptions, 'signingKey' | 'kid' | 'certificateDer'> & {
    readonly allowCoSigning?: boolean | undefined;
};

/**
 * Options for verifying a signed mCBOR-DCC `COSE_Sign` document via {@link DCCMcborSignature}.verify.
 */
export interface DCCMcborVerifyOptions extends DCCVerifyOptions {
    /** Optional external additional authenticated data (`external_aad`, defaults to `h''`). */
    readonly externalAad?: Uint8Array | undefined;
}

/**
 * Result of verifying a signed mCBOR-DCC document, extending {@link DCCSignatureResult}
 * with the decoded {@link DigitalCalibrationCertificate} when the payload was well-formed.
 */
export interface DCCMcborSignatureResult extends DCCSignatureResult {
    readonly certificate?: DigitalCalibrationCertificate | undefined;
}

function encodeDeterministic(val: CborValue): Uint8Array {
    return encode(val, { floats: 'shortest', mapKeys: 'sorted' });
}

function algorithmToCoseHeaderValue(algorithm: DCCSignatureAlgorithm): CborValue {
    if (!ALL_ALGORITHMS.has(algorithm)) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Unsupported signature algorithm '${algorithm as string}'.`);
    }
    const intId = INTEGER_ALG_BY_PROFILE[algorithm];
    if (intId !== undefined) {
        return cbor.int(intId);
    }
    return cbor.text(algorithm);
}

function coseHeaderValueToCandidates(algVal: CborValue): readonly DCCSignatureAlgorithm[] {
    if (algVal.type === 'int') {
        const candidates = PROFILE_CANDIDATES_BY_INTEGER_ALG.get(algVal.value);
        if (candidates === undefined) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Unsupported COSE integer algorithm identifier '${algVal.value.toString()}'.`);
        }
        return candidates;
    }
    if (algVal.type === 'text') {
        if (!ALL_ALGORITHMS.has(algVal.value)) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Unsupported COSE text algorithm identifier '${algVal.value}'.`);
        }
        const typedAlg = algVal.value as DCCSignatureAlgorithm;
        if (INTEGER_ALG_BY_PROFILE[typedAlg] !== undefined) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Algorithm '${typedAlg}' must use integer COSE alg '${String(INTEGER_ALG_BY_PROFILE[typedAlg])}', not text.`);
        }
        return [typedAlg];
    }
    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE protected header alg (1) must be an integer or text string.');
}

function assertNoUnprotectedAlg(unprotectedMap: CborMap, where: string): void {
    for (const [k] of unprotectedMap.entries) {
        if ((k.type === 'int' && (k.value === COSE_HEADER_ALG || k.value === COSE_HEADER_CRIT)) ||
            (k.type === 'text' && k.value === 'alg')) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Prohibited critical/alg header parameter in ${where} unprotected header.`);
        }
    }
}

function validateBodyProtectedBytes(bodyProtectedBytes: Uint8Array): void {
    if (bodyProtectedBytes.length === 0) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign body protected header must not be empty.');
    }
    const decoded = decode(bodyProtectedBytes, { strict: true });
    if (decoded.type !== 'map') {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign body protected header must decode to a CBOR map.');
    }
    let contentType: string | undefined;
    for (const [k, v] of decoded.entries) {
        if (k.type === 'int' && k.value === COSE_HEADER_CRIT) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unsupported critical header (2) in COSE_Sign body protected header.');
        }
        if (k.type === 'int' && k.value === COSE_HEADER_ALG) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign alg (1) must appear in COSE_Signature protected header, not body protected header.');
        }
        if (k.type === 'int' && k.value === COSE_HEADER_CONTENT_TYPE) {
            if (v.type !== 'text') {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign content_type (3) must be a text string.');
            }
            contentType = v.value;
        }
    }
    if (contentType !== MCBOR_DCC_MEDIA_TYPE) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Invalid COSE_Sign content_type '${contentType ?? 'missing'}' (expected '${MCBOR_DCC_MEDIA_TYPE}').`);
    }
}

function buildSigStructureBytes(
    bodyProtectedBytes: Uint8Array,
    signProtectedBytes: Uint8Array,
    externalAad: Uint8Array,
    payloadBytes: Uint8Array,
): Uint8Array {
    return encodeDeterministic(
        cbor.array([
            cbor.text('Signature'),
            cbor.bytes(bodyProtectedBytes),
            cbor.bytes(signProtectedBytes),
            cbor.bytes(externalAad),
            cbor.bytes(payloadBytes),
        ]),
    );
}

async function createCoseSignatureTuple(
    bodyProtectedBytes: Uint8Array,
    payloadBytes: Uint8Array,
    options: {
        readonly signingKey:      DCCSigningKey;
        readonly kid?:            Uint8Array | string | undefined;
        readonly certificateDer?: Uint8Array | readonly Uint8Array[] | undefined;
        readonly externalAad?:    Uint8Array | undefined;
        readonly includeSpki?:    boolean | undefined;
    },
): Promise<CborArray> {
    const key = options.signingKey;
    const signProtectedEntries: CborEntry[] = [
        [cbor.int(COSE_HEADER_ALG), algorithmToCoseHeaderValue(key.algorithm)],
    ];
    if (options.kid !== undefined) {
        const kidBytes = typeof options.kid === 'string'
            ? new TextEncoder().encode(options.kid)
            : new Uint8Array(options.kid);
        signProtectedEntries.push([cbor.int(COSE_HEADER_KID), cbor.bytes(kidBytes)]);
    }
    const signProtectedBytes = encodeDeterministic(cbor.map(signProtectedEntries));

    const unprotectedEntries: CborEntry[] = [];
    if (options.includeSpki ?? true) {
        unprotectedEntries.push([
            cbor.text(COSE_HEADER_SPKI),
            cbor.bytes(key.exportSubjectPublicKeyInfo()),
        ]);
    }
    if (options.certificateDer !== undefined) {
        if (key.algorithm.startsWith('hash-ml-dsa-')) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'HashML-DSA is excluded from X.509 / PKIX x5chain per RFC 9881 §8.3.');
        }
        if (options.certificateDer instanceof Uint8Array) {
            unprotectedEntries.push([cbor.int(COSE_HEADER_X5CHAIN), cbor.bytes(options.certificateDer)]);
        } else {
            if (options.certificateDer.length === 0) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'certificateDer x5chain array must not be empty.');
            }
            const firstCert = options.certificateDer[0];
            if (options.certificateDer.length === 1 && firstCert !== undefined) {
                unprotectedEntries.push([cbor.int(COSE_HEADER_X5CHAIN), cbor.bytes(firstCert)]);
            } else {
                unprotectedEntries.push([
                    cbor.int(COSE_HEADER_X5CHAIN),
                    cbor.array(options.certificateDer.map(cert => cbor.bytes(cert))),
                ]);
            }
        }
    }

    const sigStructureBytes = buildSigStructureBytes(
        bodyProtectedBytes,
        signProtectedBytes,
        options.externalAad ?? new Uint8Array(),
        payloadBytes,
    );
    const signatureBytes = await key.sign(sigStructureBytes);

    return cbor.array([
        cbor.bytes(signProtectedBytes),
        cbor.map(unprotectedEntries),
        cbor.bytes(signatureBytes),
    ]);
}

/**
 * Pure zero-dependency ASN.1 DER SubjectPublicKeyInfo extractor for X.509 leaf certificates
 * (`33: x5chain` in COSE unprotected headers), safe in zero-Node-global browser bundles.
 */
function extractCertificateSpki(derBytes: Uint8Array): Uint8Array {
    const readElement = (
        buf: Uint8Array,
        offset: number,
        expectedTag?: number,
    ): { readonly tag: number; readonly contentOffset: number; readonly contentLength: number; readonly nextOffset: number } => {
        const tag = buf[offset];
        const lenByte = buf[offset + 1];
        if (tag === undefined || lenByte === undefined) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Truncated DER X.509 certificate.');
        }
        if (expectedTag !== undefined && tag !== expectedTag) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Unexpected DER tag 0x${tag.toString(16)} in X.509 certificate.`);
        }
        let contentOffset: number;
        let contentLength: number;
        if (lenByte < 128) {
            contentOffset = offset + 2;
            contentLength = lenByte;
        } else {
            const numBytes = lenByte & 0x7f;
            if (numBytes === 0 || numBytes > 3 || offset + 2 + numBytes > buf.length) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Invalid DER length in X.509 certificate.');
            }
            contentLength = 0;
            for (let i = 0; i < numBytes; i++) {
                contentLength = contentLength * 256 + (buf[offset + 2 + i] ?? 0);
            }
            if (contentLength < 128 || buf[offset + 2] === 0) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Non-minimal DER length in X.509 certificate.');
            }
            contentOffset = offset + 2 + numBytes;
        }
        const nextOffset = contentOffset + contentLength;
        if (nextOffset > buf.length) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'DER element exceeds X.509 certificate bounds.');
        }
        return { tag, contentOffset, contentLength, nextOffset };
    };

    const cert = readElement(derBytes, 0, 0x30);
    if (cert.nextOffset !== derBytes.length) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Trailing bytes after DER X.509 certificate.');
    }
    const tbs    = readElement(derBytes, cert.contentOffset, 0x30);
    const sigAlg = readElement(derBytes, tbs.nextOffset, 0x30);
    const sigBit = readElement(derBytes, sigAlg.nextOffset, 0x03);
    if (sigBit.nextOffset !== cert.nextOffset) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unexpected trailing fields in X.509 Certificate sequence.');
    }

    let pos = tbs.contentOffset;
    if (derBytes[pos] === 0xa0) {
        pos = readElement(derBytes, pos, 0xa0).nextOffset; // version [0] EXPLICIT
    }
    pos = readElement(derBytes, pos, 0x02).nextOffset; // serialNumber INTEGER
    pos = readElement(derBytes, pos, 0x30).nextOffset; // signature AlgorithmIdentifier
    pos = readElement(derBytes, pos, 0x30).nextOffset; // issuer Name
    pos = readElement(derBytes, pos, 0x30).nextOffset; // validity Validity
    pos = readElement(derBytes, pos, 0x30).nextOffset; // subject Name
    const spkiEl = readElement(derBytes, pos, 0x30);   // subjectPublicKeyInfo
    if (spkiEl.nextOffset > tbs.nextOffset) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'X.509 SubjectPublicKeyInfo exceeds TBSCertificate bounds.');
    }
    return derBytes.slice(pos, spkiEl.nextOffset);
}

function extractEmbeddedSpki(unprotectedMap: CborMap): Uint8Array | undefined {
    let spkiBytes: Uint8Array | undefined;
    let leafCertBytes: Uint8Array | undefined;

    for (const [k, v] of unprotectedMap.entries) {
        if (k.type === 'text' && k.value === COSE_HEADER_SPKI) {
            if (v.type !== 'bytes' || v.value.length === 0) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected "spki" header must be a non-empty byte string.');
            }
            spkiBytes = v.value;
        } else if (k.type === 'int' && k.value === COSE_HEADER_X5CHAIN) {
            if (v.type === 'bytes') {
                if (v.value.length === 0) {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected x5chain (33) certificate must not be empty.');
                }
                leafCertBytes = v.value;
            } else if (v.type === 'array') {
                const first = v.items[0];
                if (v.items.length === 0 || first?.type !== 'bytes' || v.items.some(i => i.type !== 'bytes' || i.value.length === 0)) {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected x5chain (33) array must contain non-empty byte strings.');
                }
                leafCertBytes = first.value;
            } else {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected x5chain (33) must be bstr or [+ bstr].');
            }
        }
    }

    let certSpkiBytes: Uint8Array | undefined;
    if (leafCertBytes !== undefined) {
        certSpkiBytes = extractCertificateSpki(leafCertBytes);
    }
    if (spkiBytes !== undefined && certSpkiBytes !== undefined && !bytesEqual(spkiBytes, certSpkiBytes)) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected "x5chain" (33) leaf public key does not match unprotected "spki" header.');
    }
    return spkiBytes ?? certSpkiBytes;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false;
        }
    }
    return true;
}

function parseSignProtectedHeader(signProtectedBytes: Uint8Array): readonly DCCSignatureAlgorithm[] {
    if (signProtectedBytes.length === 0) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Signature protected header must not be empty (alg is required).');
    }
    const decoded = decode(signProtectedBytes, { strict: true });
    if (decoded.type !== 'map') {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Signature protected header must decode to a CBOR map.');
    }
    let algVal: CborValue | undefined;
    for (const [k, v] of decoded.entries) {
        if (k.type === 'int' && k.value === COSE_HEADER_CRIT) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unsupported critical header (2) in COSE_Signature protected header.');
        }
        if (k.type === 'int' && k.value === COSE_HEADER_ALG) {
            algVal = v;
        } else if (k.type === 'int' && k.value === COSE_HEADER_KID) {
            if (v.type !== 'bytes') {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Signature kid (4) must be a byte string.');
            }
        }
    }
    if (algVal === undefined) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Missing required alg (1) in COSE_Signature protected header.');
    }
    return coseHeaderValueToCandidates(algVal);
}

function narrowCandidatesForSignature(
    candidates: readonly DCCSignatureAlgorithm[],
    signatureBytes: Uint8Array,
    embeddedSpki: Uint8Array | undefined,
): readonly DCCSignatureAlgorithm[] {
    if (candidates.length === 2 && candidates[0] === 'ed25519' && candidates[1] === 'ed448') {
        if (signatureBytes.length === 64) {
            if (embeddedSpki !== undefined && embeddedSpki.length !== 44) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'EdDSA SPKI length does not match 64-byte Ed25519 signature.');
            }
            return ['ed25519'];
        }
        if (signatureBytes.length === 114) {
            if (embeddedSpki !== undefined && embeddedSpki.length !== 69) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'EdDSA SPKI length does not match 114-byte Ed448 signature.');
            }
            return ['ed448'];
        }
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Invalid EdDSA signature length (${signatureBytes.length}); expected 64 (Ed25519) or 114 (Ed448).`);
    }
    return candidates;
}

interface PreparedSignTarget {
    readonly hasOuterSelfDescribedTag: boolean;
    readonly bodyProtectedBytes:       Uint8Array;
    readonly bodyUnprotectedMap:       CborMap;
    readonly payloadBytes:             Uint8Array;
    readonly existingSignatures:       readonly CborValue[];
}

function prepareSignTarget(
    input: DigitalCalibrationCertificate | Uint8Array,
    allowCoSigning: boolean,
    encodeOptions?: EncodeMcborOptions,
): PreparedSignTarget {
    const defaultBodyProtected = encodeDeterministic(
        cbor.map([[cbor.int(COSE_HEADER_CONTENT_TYPE), cbor.text(MCBOR_DCC_MEDIA_TYPE)]]),
    );

    if (!(input instanceof Uint8Array)) {
        const payloadBytes = encodeCertificateToMcbor(input, encodeOptions);
        return {
            hasOuterSelfDescribedTag: false,
            bodyProtectedBytes:       defaultBodyProtected,
            bodyUnprotectedMap:       cbor.map([]),
            payloadBytes,
            existingSignatures:       [],
        };
    }

    let top: CborValue;
    try {
        top = decode(input, { strict: true });
    } catch (err) {
        throw new DCCMcborError(
            'ERR_MCBOR_INVALID',
            `Input mCBOR bytes are not valid deterministic CBOR: ${err instanceof Error ? err.message : String(err)}`,
            { cause: err },
        );
    }

    // Unsigned #6.55799(DccRootMap)
    if (top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG) &&
        !(top.value.type === 'tag' && top.value.tag === BigInt(COSE_SIGN_TAG))) {
        decodeCertificateFromMcbor(input);
        return {
            hasOuterSelfDescribedTag: false,
            bodyProtectedBytes:       defaultBodyProtected,
            bodyUnprotectedMap:       cbor.map([]),
            payloadBytes:             new Uint8Array(input),
            existingSignatures:       [],
        };
    }

    // Already-signed #6.98(...) or #6.55799(#6.98(...))
    const hasOuterSelfDescribed = top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG);
    const coseNode              = top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG) ? top.value : top;
    if (coseNode.type !== 'tag' || coseNode.tag !== BigInt(COSE_SIGN_TAG)) {
        throw new DCCMcborError(
            'ERR_MCBOR_INVALID',
            'Expected DigitalCalibrationCertificate, unsigned mCBOR-DCC (Tag 55799), or COSE_Sign (Tag 98).',
        );
    }

    if (!allowCoSigning) {
        throw new DCCMcborError(
            'ERR_MCBOR_SIGNATURE',
            'Input is already a signed COSE_Sign (Tag 98) document; pass { allowCoSigning: true } to append a co-signature.',
        );
    }

    if (coseNode.value.type !== 'array' || coseNode.value.items.length !== 4) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign must be a 4-element CBOR array.');
    }
    const [protItem, unprotItem, payloadItem, sigsItem] = coseNode.value.items;
    if (protItem?.type !== 'bytes' || unprotItem?.type !== 'map' || payloadItem?.type !== 'bytes' || sigsItem?.type !== 'array') {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Malformed COSE_Sign envelope fields.');
    }
    if (sigsItem.items.length === 0) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Existing COSE_Sign signatures array must not be empty.');
    }

    try {
        validateBodyProtectedBytes(protItem.value);
        assertNoUnprotectedAlg(unprotItem, 'COSE_Sign body');
        for (const existingSig of sigsItem.items) {
            if (existingSig.type !== 'array' || existingSig.items.length !== 3) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Existing COSE_Signature entry must be a 3-element array.');
            }
            const [sProt, sUnprot, sBytes] = existingSig.items;
            if (sProt?.type !== 'bytes' || sUnprot?.type !== 'map' || sBytes?.type !== 'bytes') {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Existing COSE_Signature entry has invalid element types.');
            }
            assertNoUnprotectedAlg(sUnprot, 'COSE_Signature');
            parseSignProtectedHeader(sProt.value);
        }
    } catch (err) {
        throw new DCCMcborError(
            'ERR_MCBOR_SIGNATURE',
            err instanceof Error ? err.message : 'Invalid existing COSE_Sign envelope.',
            { cause: err },
        );
    }

    decodeCertificateFromMcbor(payloadItem.value);

    return {
        hasOuterSelfDescribedTag: hasOuterSelfDescribed,
        bodyProtectedBytes:       protItem.value,
        bodyUnprotectedMap:       unprotItem,
        payloadBytes:             payloadItem.value,
        existingSignatures:       sigsItem.items,
    };
}

/**
 * RFC 9052 `COSE_Sign` (CBOR Tag `98`) native multi-signature profile for binary `mCBOR-DCC` certificates
 * (`MCBOR-DCC.md` §6), supporting classical, post-quantum (ML-DSA, SLH-DSA), dual-hybrid co-signatures,
 * and atomic RFC 10073 composite ML-DSA signatures.
 */
export const DCCMcborSignature = Object.freeze({

    /**
     * Signs a {@link DigitalCalibrationCertificate}, unsigned mCBOR-DCC `Uint8Array` (Tag `55799`),
     * or existing `COSE_Sign` `Uint8Array` (Tag `98`, when `options.allowCoSigning === true`).
     */
    async sign(
        input: DigitalCalibrationCertificate | Uint8Array,
        options: DCCMcborSignOptions,
    ): Promise<Uint8Array> {
        const target = prepareSignTarget(input, options.allowCoSigning ?? false, options);
        const newSig = await createCoseSignatureTuple(target.bodyProtectedBytes, target.payloadBytes, options);

        const coseSign = cbor.tag(
            COSE_SIGN_TAG,
            cbor.array([
                cbor.bytes(target.bodyProtectedBytes),
                target.bodyUnprotectedMap,
                cbor.bytes(target.payloadBytes),
                cbor.array([...target.existingSignatures, newSig]),
            ]),
        );

        const framed = target.hasOuterSelfDescribedTag
            ? cbor.tag(SELF_DESCRIBED_CBOR_TAG, coseSign)
            : coseSign;

        return encodeDeterministic(framed);
    },

    /**
     * Signs an mCBOR-DCC payload with `1..N` keys in a single `COSE_Sign` (Tag `98`) envelope.
     */
    async signMulti(
        input: DigitalCalibrationCertificate | Uint8Array,
        keys: readonly DCCSigningKey[],
        options?: DCCMcborMultiSignOptions,
    ): Promise<Uint8Array> {
        if (keys.length === 0) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'DCCMcborSignature.signMulti requires at least one signing key.');
        }

        const target = prepareSignTarget(input, options?.allowCoSigning ?? false, options);
        const newSigs: CborValue[] = [];
        for (const key of keys) {
            newSigs.push(
                await createCoseSignatureTuple(target.bodyProtectedBytes, target.payloadBytes, {
                    signingKey:  key,
                    externalAad: options?.externalAad,
                    includeSpki: options?.includeSpki,
                }),
            );
        }

        const coseSign = cbor.tag(
            COSE_SIGN_TAG,
            cbor.array([
                cbor.bytes(target.bodyProtectedBytes),
                target.bodyUnprotectedMap,
                cbor.bytes(target.payloadBytes),
                cbor.array([...target.existingSignatures, ...newSigs]),
            ]),
        );

        const framed = target.hasOuterSelfDescribedTag
            ? cbor.tag(SELF_DESCRIBED_CBOR_TAG, coseSign)
            : coseSign;

        return encodeDeterministic(framed);
    },

    /**
     * Strictly decodes and verifies all `1..N` signatures on a `COSE_Sign` (CBOR Tag `98`) mCBOR-DCC document,
     * enforcing RFC 8949 deterministic CBOR, protected algorithm headers, and the requested {@link DCCSignaturePolicy}.
     */
    async verify(
        mcborBytes: Uint8Array,
        options: DCCMcborVerifyOptions = {},
    ): Promise<DCCMcborSignatureResult> {
        const signatures: DCCSignatureAlgorithm[] = [];
        let certificate: DigitalCalibrationCertificate | undefined;

        try {
            const top      = decode(mcborBytes, { strict: true });
            const coseNode = top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG) ? top.value : top;
            if (coseNode.type !== 'tag' || coseNode.tag !== BigInt(COSE_SIGN_TAG)) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unsigned or non-COSE_Sign mCBOR-DCC (expected CBOR Tag 98).');
            }
            if (coseNode.value.type !== 'array' || coseNode.value.items.length !== 4) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign must be a 4-element CBOR array.');
            }

            const [bodyProtItem, bodyUnprotItem, payloadItem, sigsItem] = coseNode.value.items;
            if (bodyProtItem?.type !== 'bytes' ||
                bodyUnprotItem?.type !== 'map' ||
                payloadItem?.type !== 'bytes' ||
                sigsItem?.type !== 'array') {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Malformed COSE_Sign structure.');
            }

            validateBodyProtectedBytes(bodyProtItem.value);
            assertNoUnprotectedAlg(bodyUnprotItem, 'COSE_Sign body');

            if (sigsItem.items.length === 0) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign contains zero signatures.');
            }

            const policy = options.policy ?? DCCSignaturePolicy.RequireAllPresentValid;
            if (!Object.values(DCCSignaturePolicy).includes(policy)) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unknown signature policy.');
            }

            certificate = decodeCertificateFromMcbor(payloadItem.value);
            if (options.validateSchema === true && !certificate.validate().isValid) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'DCC schema validation failed.');
            }

            const externalAad = options.externalAad ?? new Uint8Array();

            for (const sigEntry of sigsItem.items) {
                if (sigEntry.type !== 'array' || sigEntry.items.length !== 3) {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Each COSE_Signature must be a 3-element CBOR array.');
                }
                const [signProtItem, signUnprotItem, sigBytesItem] = sigEntry.items;
                if (signProtItem?.type !== 'bytes' || signUnprotItem?.type !== 'map' || sigBytesItem?.type !== 'bytes') {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Malformed COSE_Signature tuple.');
                }

                assertNoUnprotectedAlg(signUnprotItem, 'COSE_Signature');
                const rawCandidates = parseSignProtectedHeader(signProtItem.value);
                const hasX5Chain    = signUnprotItem.entries.some(([k]) => k.type === 'int' && k.value === COSE_HEADER_X5CHAIN);
                if (rawCandidates[0]?.startsWith('hash-ml-dsa-') && hasX5Chain) {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'HashML-DSA is excluded from X.509 / PKIX x5chain per RFC 9881 §8.3.');
                }
                const embeddedSpki  = extractEmbeddedSpki(signUnprotItem);
                const candidates    = narrowCandidatesForSignature(rawCandidates, sigBytesItem.value, embeddedSpki);

                const sigStructureBytes = buildSigStructureBytes(
                    bodyProtItem.value,
                    signProtItem.value,
                    externalAad,
                    payloadItem.value,
                );

                let candidateKeys: readonly DCCVerificationKey[] | undefined = options.trustedKeys;
                if (candidateKeys === undefined && options.importEmbeddedKey !== undefined) {
                    const resolvedAlg = candidates[0];
                    if (embeddedSpki === undefined || resolvedAlg === undefined) {
                        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Missing embedded SPKI/x5chain key material in COSE_Signature unprotected header.');
                    }
                    candidateKeys = [await options.importEmbeddedKey(resolvedAlg, embeddedSpki)];
                }

                const matchingAlgKeys = (candidateKeys ?? []).filter(k => candidates.includes(k.algorithm));
                // Prefer keys matching embedded SPKI first to avoid unnecessary PQ verifications when co-signing
                const orderedKeys = embeddedSpki !== undefined
                    ? [
                          ...matchingAlgKeys.filter(k => bytesEqual(k.exportSubjectPublicKeyInfo(), embeddedSpki)),
                          ...matchingAlgKeys.filter(k => !bytesEqual(k.exportSubjectPublicKeyInfo(), embeddedSpki)),
                      ]
                    : matchingAlgKeys;

                let matchedAlg: DCCSignatureAlgorithm | undefined;
                let matchedKey: DCCVerificationKey | undefined;
                for (const key of orderedKeys) {
                    let ok = false;
                    try {
                        ok = await key.verify(sigStructureBytes, sigBytesItem.value);
                    } catch {
                        ok = false;
                    }
                    if (ok) {
                        matchedAlg = key.algorithm;
                        matchedKey = key;
                        break;
                    }
                }

                if (matchedAlg === undefined || matchedKey === undefined) {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'No matching verification key or invalid signature.');
                }
                if (hasX5Chain && embeddedSpki !== undefined && !bytesEqual(matchedKey.exportSubjectPublicKeyInfo(), embeddedSpki)) {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected "x5chain" (33) leaf public key does not match the verified signing key.');
                }
                signatures.push(matchedAlg);
            }

            const pq = signatures.some(id => family(id) !== 'classical');
            const hybrid = signatures.some(id => family(id) === 'composite') ||
                (pq && signatures.some(id => family(id) === 'classical'));

            if ((policy === DCCSignaturePolicy.RequireHybrid && !hybrid) ||
                (policy === DCCSignaturePolicy.RequirePostQuantum && !pq)) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Signature policy not satisfied.');
            }

            return Object.freeze({
                allValid:           true,
                isHybridProtected:  hybrid,
                isQuantumResistant: pq,
                signatures:         Object.freeze([...signatures]),
                errors:             Object.freeze([]),
                certificate,
            });
        } catch (error) {
            return Object.freeze({
                allValid:           false,
                isHybridProtected:  false,
                isQuantumResistant: false,
                signatures:         Object.freeze([...signatures]),
                errors:             Object.freeze([error instanceof Error ? error.message : 'Verification failed']),
                ...(certificate !== undefined ? { certificate } : {}),
            });
        }
    },

});
