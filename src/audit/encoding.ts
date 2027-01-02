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

import { cbor, encode, type CborValue } from '@vanaheimr/metrological-cbor';
import { DCCAuditError } from '../errors.js';

export function utf8(text: string): Uint8Array<ArrayBuffer> {
    if (/[\uD800-\uDFFF]/u.test(text)) throw new DCCAuditError('ERR_AUDIT_INVALID', 'Unpaired UTF-16 surrogate.');
    return new TextEncoder().encode(text);
}

export async function sha256(bytes: Uint8Array): Promise<string> {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
    return cbor.bytesToHex(new Uint8Array(hash)).toLowerCase();
}

// Only constructed report fields enter this projection. Never invoke a provider's toJSON.
// Decimal measurements and unbounded integers are strings. Numbers are safe counters.
function project(value: unknown, depth: number): unknown {
    if (depth > 32) throw new DCCAuditError('ERR_AUDIT_LIMIT_EXCEEDED', 'Audit nesting limit exceeded.');
    if (typeof value === 'string') {
        if (/[\uD800-\uDFFF]/u.test(value)) throw new DCCAuditError('ERR_AUDIT_INVALID', 'Invalid Unicode in report.');
        return value;
    }
    if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isSafeInteger(value))) return value;
    if (Array.isArray(value)) return Object.freeze(Array.from(value, item => project(item, depth + 1)));
    if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
        throw new DCCAuditError('ERR_AUDIT_INVALID', 'Expected plain audit data.');
    const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
    return Object.freeze(Object.fromEntries(entries.map(([k, v]) => [k, project(v, depth + 1)])));
}

export function snapshot<T>(value: T): T {
    return project(value, 0) as T;
}

function ast(value: unknown): CborValue {
    if (value === null) return cbor.nullValue;
    if (typeof value === 'boolean') return cbor.bool(value);
    if (typeof value === 'string') return cbor.text(value);
    if (typeof value === 'number' && Number.isSafeInteger(value)) return cbor.int(BigInt(value));
    if (Array.isArray(value)) return cbor.array(value.map(ast));
    if (typeof value === 'object') return cbor.map(Object.entries(value).map(([k, v]) => [cbor.text(k), ast(v)]));
    throw new DCCAuditError('ERR_AUDIT_INVALID', 'Unsupported report value.');
}

export function deterministicCbor(data: unknown): Uint8Array {
    return encode(ast(data), { mapKeys: 'sorted', floats: 'shortest' });
}
