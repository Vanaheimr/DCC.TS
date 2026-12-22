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

import type { CborValue } from '@vanaheimr/metrological-cbor';
import { DCCAuditError } from '../errors.js';
import { encodeDeterministic } from '../mcbor/cose.js';
import { decodeBounded } from '../mcbor/limits.js';

export const REPORT_LIMIT = 32 * 1024 * 1024;
export const PROOF_LIMIT = 4 * 1024 * 1024;
export const PACKAGE_LIMIT = 64 * 1024 * 1024;

export function invalid(message: string): never {
    throw new DCCAuditError('ERR_AUDIT_INVALID', message);
}

export function bound(size: number, limit: number): void {
    if (!Number.isSafeInteger(limit) || limit < 0 || size > limit)
        throw new DCCAuditError('ERR_AUDIT_LIMIT_EXCEEDED', 'Audit byte or item limit exceeded.');
}

export function equal(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

// Only the fixed envelope is decoded. Nested evidence and COSE protected headers
// are byte strings and are checked against independently reconstructed bytes.
export function envelope(input: Uint8Array, limit: number): CborValue {
    bound(input.length, limit);
    const bytes = new Uint8Array(input);
    let node: CborValue;
    try {
        node = decodeBounded(bytes, { maxInputBytes: limit, limits: {
            maxDepth: 6, maxArrayItems: 32, maxStringBytes: limit, maxItems: 160, maxMapPairs: 0,
        } });
    } catch (cause) {
        if (cause instanceof Error && 'code' in cause && cause.code === 'ERR_MCBOR_LIMIT_EXCEEDED')
            throw new DCCAuditError('ERR_AUDIT_LIMIT_EXCEEDED', 'Audit decoding limit exceeded.', { cause });
        throw new DCCAuditError('ERR_AUDIT_INVALID', 'Malformed audit envelope.', { cause });
    }
    if (!equal(bytes, encodeDeterministic(node))) invalid('Non-canonical audit envelope.');
    return node;
}

export function tuple(node: CborValue | undefined, length: number): readonly CborValue[] {
    if (node?.type !== 'array' || node.items.length !== length) invalid('Unexpected audit tuple.');
    return node.items;
}

export function bytesOf(node: CborValue | undefined): Uint8Array {
    if (node?.type !== 'bytes') invalid('Expected an audit byte string.');
    return node.value;
}

export function emptyMap(node: CborValue | undefined): void {
    if (node?.type !== 'map' || node.entries.length) invalid('Unprotected audit headers are prohibited.');
}
