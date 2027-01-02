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

import { DCCSignatureError, type DCCErrorCode } from '../errors.js';

export function requireValid(value: unknown, detail = 'Invalid key encoding', code: DCCErrorCode = 'ERR_KEY_INVALID'): asserts value {
    if (!value) throw new DCCSignatureError(code, detail);
}

/** Key material uses at most two DER length octets. Large certificates may need three. */
export class Reader {
    constructor(private bytes: Uint8Array, private readonly lengthOctets = 2) {}
    get tag(): number | undefined { return this.bytes[0]; }
    end(): void { requireValid(!this.bytes.length); }
    take(tag:number, encoded = false): Uint8Array {
        const input = this.bytes;
        const length = input[1];
        requireValid(input[0] === tag && length !== undefined && length !== 128 && length <= 128 + this.lengthOctets);
        const offset = length < 128 ? 2 : length - 126;
        let size = length < 128 ? length : 0;
        for (let i=2;i<offset;i++) size = size * 256 + (input[i] ?? 0);
        requireValid((offset === 2 || (size >= 128 && input[2] !== 0)) && offset + size <= input.length);
        this.bytes = input.subarray(offset + size);
        return input.subarray(encoded ? 0 : offset, offset + size);
    }
    expect(encoded: Uint8Array): void {
        requireValid(encoded.every((b,i) => this.bytes[i] === b));
        this.bytes = this.bytes.subarray(encoded.length);
    }
    sequence(): Reader { return new Reader(this.take(48), this.lengthOctets); }
    static sequence(data: Uint8Array, lengthOctets = 2): Reader {
        const root = new Reader(data, lengthOctets);
        const inner = root.sequence();
        root.end();
        return inner;
    }
}

/** Extract only the leaf SPKI. Callers must establish trust separately. */
export function certificateSpki(derBytes: Uint8Array, lengthOctets = 2): Uint8Array {
    const cert = Reader.sequence(derBytes, lengthOctets);
    const tbs = cert.sequence();
    cert.take(48);
    cert.take(3);
    cert.end();
    if (tbs.tag === 160) tbs.take(160);
    tbs.take(2);
    for (let i=0; i<4; i++) tbs.take(48);
    return tbs.take(48,true);
}
