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

import { decode, type CborValue, type DecodeLimits } from '@vanaheimr/metrological-cbor';
import { DCCMcborError } from '../errors.js';
import type { XmlParseLimits } from '../xml/parser.js';

/** Resource limits shared by certificate decoding and COSE operations. */
export interface DCCMcborLimits {
    /** Decoder bounds per CBOR object, including protected headers and the payload. */
    readonly limits?: Partial<DecodeLimits> | undefined;
    /** Total input byte budget. Defaults to 32 MiB. */
    readonly maxInputBytes?: number;
    /** Maximum signatures per envelope or embedded XML signature list. Defaults to 32. */
    readonly maxSignatures?: number;
    /** XML parser limits for each XML signature carried in the certificate. */
    readonly xmlLimits?: XmlParseLimits;
}

export function checkInput(bytes: Uint8Array, max = 32 * 1024 * 1024): void {
    if (!Number.isSafeInteger(max) || max < 0 || bytes.byteLength > max)
        throw new DCCMcborError('ERR_MCBOR_LIMIT_EXCEEDED', 'Input exceeds the configured byte limit.');
}

export function decodeBounded(bytes: Uint8Array, options?: DCCMcborLimits, strict = true): CborValue {
    checkInput(bytes, options?.maxInputBytes);
    try {
        return decode(bytes, { strict, ...(options?.limits ? { limits: options.limits } : {}) });
    } catch (cause) {
        const limited = cause instanceof RangeError ||
            (cause instanceof Error && 'code' in cause && cause.code === 'ERR_CBOR_LIMIT_EXCEEDED');
        throw new DCCMcborError(limited ? 'ERR_MCBOR_LIMIT_EXCEEDED' : 'ERR_MCBOR_INVALID',
            cause instanceof Error ? cause.message : 'Invalid CBOR input.', { cause });
    }
}
