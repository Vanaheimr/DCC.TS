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

import { concatBytes, hexToBytes } from '@noble/hashes/utils.js';
import { base64ToBytes, bytesToBase64 } from '../base64.js';
import { DCCSignatureError, type DCCErrorCode } from '../errors.js';
import type { Bytes } from './profiles.js';

export type { Bytes };
export const concat: (...parts: Uint8Array[]) => Bytes = concatBytes;
export function requireValid(value: unknown, detail = 'Invalid key encoding', code: DCCErrorCode = 'ERR_KEY_INVALID'): asserts value {
    if (!value) throw new DCCSignatureError(code, detail);
}

export function der(tag: number, ...parts: Uint8Array[]): Bytes {
    const n = parts.reduce((total,x) => total + x.length,0);
    requireValid(n < 65536);
    return concat(Uint8Array.of(tag,...(n < 128 ? [n] : n < 256 ? [129,n] : [130,n >>> 8,n])),...parts);
}
export function seq(...parts: Uint8Array[]): Bytes { return der(48,...parts); }
export function oid(hex: string): Bytes { return der(6,hexToBytes(hex)); }
export function integer(n: number): Bytes {
    requireValid(Number.isSafeInteger(n) && n >= 0 && n < 0x80000000);
    const bytes = [n & 255];
    while ((n >>>= 8)) bytes.unshift(n & 255);
    if ((bytes[0] ?? 0) >= 128) bytes.unshift(0);
    return der(2,Uint8Array.from(bytes));
}

/** Only short DER values with single-byte tags are used by the supported key formats. */
export class Reader {
    constructor(private bytes: Uint8Array) {}
    get tag(): number | undefined { return this.bytes[0]; }
    end(): void { requireValid(!this.bytes.length); }
    take(tag:number, encoded = false): Uint8Array {
        const input = this.bytes;
        const length = input[1];
        requireValid(input[0] === tag && length !== undefined && length !== 128 && length <= 130);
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
    sequence(): Reader { return new Reader(this.take(48)); }
    static sequence(data: Uint8Array): Reader {
        const root = new Reader(data);
        const inner = root.sequence();
        root.end();
        return inner;
    }
}

export function pkcs8(identifier: Uint8Array, secret: Uint8Array): Bytes {
    return seq(integer(0),identifier,der(4,secret));
}
export function spki(identifier: Uint8Array, publicKey: Uint8Array): Bytes {
    return seq(identifier,der(3,Uint8Array.of(0),publicKey));
}
export function unwrap(data: Uint8Array, identifier: Uint8Array, secret: boolean): Uint8Array {
    const r = Reader.sequence(data);
    if (secret) r.expect(integer(0));
    r.expect(identifier);
    const value = r.take(secret ? 4 : 3);
    r.end();
    requireValid(secret || value[0] === 0);
    return secret ? value : value.subarray(1);
}

export function pem(label:string, data:Uint8Array): string {
    return '-----BEGIN ' + label + '-----\n' + bytesToBase64(data).replace(/.{1,64}/g,'$&\n') + '-----END ' + label + '-----';
}
export function unpem(label:string, input:string): Uint8Array {
    const data = input.trim();
    const start = '-----BEGIN ' + label + '-----';
    const end = '-----END ' + label + '-----';
    requireValid(data.startsWith(start) && data.endsWith(end));
    return base64ToBytes(data.slice(start.length,-end.length));
}

// Extract only the subject key of a certificate that the caller has already authenticated.
export function certificateSpki(derBytes: Uint8Array): Uint8Array {
    const cert = Reader.sequence(derBytes);
    const tbs = cert.sequence();
    cert.take(48);
    cert.take(3);
    cert.end();
    if (tbs.tag === 160) tbs.take(160);
    tbs.take(2);
    for (let i=0; i<4; i++) tbs.take(48);
    return tbs.take(48,true);
}

// PBES2 with PBKDF2-HMAC-SHA256 and AES-256-CBC, matching the .NET PbeParameters profile.
const pbes2 = oid('2a864886f70d01050d');
const pbkdf = oid('2a864886f70d01050c');
const hmac = oid('2a864886f70d0209');
const aes = oid('60864801650304012a');

async function derive(password:string, salt:Uint8Array, iterations:number): Promise<CryptoKey> {
    requireValid(iterations >= 1 && iterations <= 10000000 && salt.length >= 8 && salt.length <= 64);
    const bytes = new TextEncoder().encode(password);
    try {
        const key = await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveKey']);
        return await crypto.subtle.deriveKey({name:'PBKDF2',salt:new Uint8Array(salt),iterations,hash:'SHA-256'},
            key,{name:'AES-CBC',length:256},false,['encrypt','decrypt']);
    } finally { bytes.fill(0); }
}

export async function encrypt(plain:Bytes, password:string, iterations:number): Promise<Bytes> {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const kdf = seq(pbkdf,seq(der(4,salt),integer(iterations),seq(hmac,der(5))));
    const key = await derive(password,salt,iterations);
    const cipher = await crypto.subtle.encrypt({name:'AES-CBC',iv},key,plain);
    return seq(seq(pbes2,seq(kdf,seq(aes,der(4,iv)))),der(4,new Uint8Array(cipher)));
}

export async function decrypt(encrypted:Uint8Array, password:string): Promise<Bytes> {
    const outer = Reader.sequence(encrypted);
    const algorithm = outer.sequence();
    algorithm.expect(pbes2);
    const params = algorithm.sequence();
    algorithm.end();
    const kdf = params.sequence();
    kdf.expect(pbkdf);
    const options = kdf.sequence();
    kdf.end();
    const salt = options.take(4);
    const count = options.take(2);
    requireValid(count.length <= 4 && (count[0] ?? 255) < 128);
    const iterations = count.reduce((n,b) => n*256+b,0);
    if (options.tag === 2) options.expect(integer(32));
    const prf = options.sequence();
    prf.expect(hmac);
    if (prf.tag === 5) prf.expect(der(5));
    prf.end();
    options.end();
    const enc = params.sequence();
    params.end();
    enc.expect(aes);
    const iv = new Uint8Array(enc.take(4));
    enc.end();
    const data = new Uint8Array(outer.take(4));
    outer.end();
    const key = await derive(password,salt,iterations);
    return new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv},key,data));
}
