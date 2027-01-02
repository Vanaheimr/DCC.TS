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

import { COSE_SIGN_TAG, CoseAlgorithms as algorithms, CoseHeaders, CoseSignature, DETERMINISTIC, HeaderLabel } from '@vanaheimr/cose';
import { cbor, encode, type CborValue } from '@vanaheimr/metrological-cbor';
import { DCCMcborError } from '../errors.js';
import { DCCSignatureAlgorithm } from '../signatures/profiles.js';
import { signatureLimit } from '../signatures/verification.js';
import { checkBodyCertificates } from './certificates.js';
import { decodeBounded, type DCCMcborLimits } from './limits.js';

/** Media type bound to the protected body of mCBOR-DCC v1. */
export const MCBOR_DCC_MEDIA_TYPE = 'application/vnd.ptb.dcc+cbor';

// DCC v1 keeps the original shared EdDSA identifier and text names for extended profiles.
const integerByProfile: Readonly<Partial<Record<DCCSignatureAlgorithm, number>>> = {
    p256: algorithms.ES256.id, p384: algorithms.ES384.id, p521: algorithms.ES512.id,
    ed25519: algorithms.EdDSA.id, ed448: algorithms.EdDSA.id,
    'rsa-sha256': algorithms.RS256.id, 'rsa-sha384': algorithms.RS384.id, 'rsa-sha512': algorithms.RS512.id,
    'sha256-rsa-MGF1': algorithms.PS256.id, 'sha384-rsa-MGF1': algorithms.PS384.id, 'sha512-rsa-MGF1': algorithms.PS512.id,
    'ml-dsa-44': algorithms.MLDSA44.id, 'ml-dsa-65': algorithms.MLDSA65.id, 'ml-dsa-87': algorithms.MLDSA87.id,
};
const profiles = new Set<string>(Object.values(DCCSignatureAlgorithm));
const candidates = new Map<bigint, DCCSignatureAlgorithm[]>();
for (const name of Object.values(DCCSignatureAlgorithm)) {
    const id = integerByProfile[name];
    if (id !== undefined) candidates.set(BigInt(id), [...(candidates.get(BigInt(id)) ?? []), name]);
}
// Accept the provisional integer on input only. Existing signed bytes use the text name.
candidates.set(BigInt(algorithms.MLDSA44_Ed25519.id), ['mldsa44-ed25519-sha512']);

export function encodeDeterministic(val: CborValue): Uint8Array {
    return encode(val, DETERMINISTIC);
}

export function algorithmToCoseHeaderValue(algorithm: DCCSignatureAlgorithm): CborValue {
    if (!profiles.has(algorithm))
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Unsupported signature algorithm '${algorithm as string}'.`);
    const id = integerByProfile[algorithm];
    return id === undefined ? cbor.text(algorithm) : cbor.int(id);
}

export function signerHeader(algorithm: DCCSignatureAlgorithm, kid?: Uint8Array | string, certificate?: cbor.CborEntry): Uint8Array {
    const entries: cbor.CborEntry[] = [[cbor.int(HeaderLabel.algorithm), algorithmToCoseHeaderValue(algorithm)]];
    if (kid !== undefined)
        entries.push([cbor.int(HeaderLabel.keyIdentifier), cbor.bytes(typeof kid === 'string' ? new TextEncoder().encode(kid) : kid)]);
    if (certificate) entries.push(certificate);
    return encodeDeterministic(new CoseHeaders(entries).toCbor());
}

function profileCandidates(value: CborValue | null): readonly DCCSignatureAlgorithm[] {
    if (value?.type === 'int') {
        const matches = candidates.get(value.value);
        if (matches) return matches;
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Unsupported COSE integer algorithm identifier '${value.value.toString()}'.`);
    }
    if (value?.type === 'text' && profiles.has(value.value)) {
        const name = value.value as DCCSignatureAlgorithm;
        if (integerByProfile[name] === undefined) return [name];
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Algorithm '${name}' must use an integer COSE alg.`);
    }
    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Missing or unsupported protected COSE algorithm.');
}

function checkBuckets(protectedHeaders: CoseHeaders, unprotected: CoseHeaders): void {
    const critical = cbor.int(HeaderLabel.critical);
    if (protectedHeaders.has(critical) || unprotected.has(critical))
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unsupported critical COSE header.');
    if (unprotected.has(cbor.int(HeaderLabel.algorithm)) || unprotected.has(cbor.text('alg')))
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unprotected algorithm in COSE header.');
}

interface DccEnvelope {
    readonly body: Uint8Array;
    readonly unprotected: CoseHeaders;
    readonly payload: Uint8Array;
    readonly slots: readonly CborValue[];
}

// Decode the outer item strictly before this point. Defer individual signer parsing so one
// malformed slot cannot erase the results or evidence of the other signers.
export function readEnvelope(node: CborValue, options?: DCCMcborLimits, mode: 'inspect' | 'verify' = 'verify'): DccEnvelope {
    const inspectOnly = mode === 'inspect';
    const code = inspectOnly ? 'ERR_MCBOR_INVALID' : 'ERR_MCBOR_SIGNATURE';
    if (!cbor.isTagged(node, COSE_SIGN_TAG) || node.value.type !== 'array' || node.value.items.length !== 4)
        throw new DCCMcborError(code, 'Expected a tagged four-element COSE_Sign envelope.');
    const [body, extra, payload, slots] = node.value.items;
    if (body?.type !== 'bytes' || extra?.type !== 'map' || payload?.type !== 'bytes' || slots?.type !== 'array')
        throw new DCCMcborError(code, 'Malformed COSE_Sign structure.');
    signatureLimit(slots.items.length, options?.maxSignatures);
    // Signature verification reports a missing signature itself.
    if (inspectOnly && !slots.items.length) throw new DCCMcborError(code, 'COSE_Sign contains zero signatures.');
    if (!body.value.length) throw new DCCMcborError(code, 'COSE_Sign protected header must not be empty.');
    const decoded = decodeBounded(body.value, options);
    if (inspectOnly) {
        for (const slot of slots.items) {
            const header = slot.type === 'array' ? slot.items[0] : undefined;
            if (header?.type === 'bytes' && header.value.length) decodeBounded(header.value, options);
        }
    }
    try {
        const headers = CoseHeaders.parse(decoded);
        const unprotected = CoseHeaders.parse(extra);
        const type = headers.contentType;
        if (type?.type !== 'text' || type.value !== MCBOR_DCC_MEDIA_TYPE)
            throw new DCCMcborError(code, 'Invalid COSE_Sign content_type for mCBOR-DCC.');
        if (!inspectOnly) {
            checkBuckets(headers, unprotected);
            checkBodyCertificates(headers, unprotected);
            if (headers.has(cbor.int(HeaderLabel.algorithm)))
                throw new DCCMcborError(code, 'COSE_Sign alg must appear in the signer protected header.');
        }
        return { body: body.value, unprotected, payload: payload.value, slots: slots.items };
    } catch (cause) {
        if (cause instanceof DCCMcborError) throw cause;
        throw new DCCMcborError(code, 'Invalid COSE_Sign headers.', { cause });
    }
}

export function readSigner(slot: CborValue, options?: DCCMcborLimits): {
    signature: CoseSignature;
    algorithms: readonly DCCSignatureAlgorithm[];
} {
    // COSE permits non-deterministic protected maps. DCC v1 requires strict CBOR and
    // applies the caller's decoding budgets separately to each protected byte string.
    const header = slot.type === 'array' ? slot.items[0] : undefined;
    if (header?.type === 'bytes' && header.value.length) decodeBounded(header.value, options);
    try {
        const signature = CoseSignature.parse(slot);
        const headers = signature.protectedHeader;
        checkBuckets(headers, signature.unprotectedHeader);
        const kid = headers.get(cbor.int(HeaderLabel.keyIdentifier));
        if (kid && kid.type !== 'bytes')
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Signature kid must be a byte string.');
        return { signature, algorithms: profileCandidates(headers.get(cbor.int(HeaderLabel.algorithm))) };
    } catch (cause) {
        if (cause instanceof DCCMcborError) throw cause;
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Malformed COSE_Signature.', { cause });
    }
}
