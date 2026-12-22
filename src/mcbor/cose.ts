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

import { cbor, encode, type CborValue } from '@vanaheimr/metrological-cbor';
import { DCCMcborError } from '../errors.js';
import { DCCSignatureAlgorithm } from '../signatures/profiles.js';

export const INTEGER_ALG_BY_PROFILE: Readonly<Partial<Record<DCCSignatureAlgorithm, number>>> = Object.freeze({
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

export const ALL_ALGORITHMS = new Set<string>(Object.values(DCCSignatureAlgorithm));

export function encodeDeterministic(val: CborValue): Uint8Array {
    return encode(val, { floats: 'shortest', mapKeys: 'sorted' });
}

export function algorithmToCoseHeaderValue(algorithm: DCCSignatureAlgorithm): CborValue {
    if (!ALL_ALGORITHMS.has(algorithm)) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Unsupported signature algorithm '${algorithm as string}'.`);
    }
    const intId = INTEGER_ALG_BY_PROFILE[algorithm];
    if (intId !== undefined) {
        return cbor.int(intId);
    }
    return cbor.text(algorithm);
}

export function buildSigStructureBytes(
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
