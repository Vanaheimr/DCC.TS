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

import { DCCModelError } from './errors.js';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const b0  = bytes[i] ?? 0;
        const b1  = bytes[i + 1] ?? 0;
        const b2  = bytes[i + 2] ?? 0;
        const rem = bytes.length - i;

        out += BASE64_ALPHABET[(b0 >> 2) & 0x3F] ?? '';
        out += BASE64_ALPHABET[((b0 & 0x03) << 4) | ((b1 >> 4) & 0x0F)] ?? '';
        out += rem > 1 ? (BASE64_ALPHABET[((b1 & 0x0F) << 2) | ((b2 >> 6) & 0x03)] ?? '') : '=';
        out += rem > 2 ? (BASE64_ALPHABET[b2 & 0x3F] ?? '') : '=';
    }
    return out;
}

export function base64ToBytes(base64Text: string): Uint8Array {
    const clean = base64Text.replace(/[\t\n\r ]+/g, '');
    if (clean.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(clean)) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'Invalid Base64 data inside dcc:dataBase64.');
    }
    if (clean.length === 0) {
        return new Uint8Array(0);
    }
    const pad      = clean.endsWith('==') ? 2 : (clean.endsWith('=') ? 1 : 0);
    const outBytes = new Uint8Array((clean.length / 4) * 3 - pad);
    let outIdx     = 0;

    for (let i = 0; i < clean.length; i += 4) {
        const c0 = BASE64_ALPHABET.indexOf(clean[i] ?? 'A');
        const c1 = BASE64_ALPHABET.indexOf(clean[i + 1] ?? 'A');
        const c2 = clean[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 2] ?? 'A');
        const c3 = clean[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 3] ?? 'A');

        const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
        if (outIdx < outBytes.length) {
            outBytes[outIdx++] = (triple >> 16) & 0xFF;
        }
        if (outIdx < outBytes.length) {
            outBytes[outIdx++] = (triple >> 8) & 0xFF;
        }
        if (outIdx < outBytes.length) {
            outBytes[outIdx++] = triple & 0xFF;
        }
    }
    return outBytes;
}
