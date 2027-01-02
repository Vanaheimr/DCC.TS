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

import { bytesToBase64 } from '../base64.js';
import { DCCAuditError } from '../errors.js';
import type { DCCVerificationKey } from '../signatures/profiles.js';
import { sha256 } from './encoding.js';
import type { DCCByteEvidence, DCCKeyAttempt, DCCSignerEvidence } from './evidence.js';

// An internal symbol keeps the collector out of the public verification options.
// Ordinary verification never allocates a trace or exports additional key material.
export const capture = Symbol('DCC audit');

export class AuditCapture {
    payload?: DCCByteEvidence;
    bodyProtected?: DCCByteEvidence;
    externalAad?: DCCByteEvidence;
    readonly signers: DCCSignerEvidence[] = [];
    private attempts: DCCKeyAttempt[] = [];

    constructor(private readonly full: boolean, private remaining: number) {}

    async bytes(value: Uint8Array): Promise<DCCByteEvidence> {
        if (this.full && (this.remaining -= value.length) < 0)
            throw new DCCAuditError('ERR_AUDIT_LIMIT_EXCEEDED', 'Full evidence exceeds its raw byte budget.');
        return { length: value.length, sha256: await sha256(value), ...(this.full ? { base64: bytesToBase64(value) } : {}) };
    }

    beginSigner(): void {
        this.attempts = [];
        this.signers.push({ attempts: this.attempts });
    }

    async signed(input: Uint8Array, signature: Uint8Array, details: Pick<DCCSignerEvidence, 'signerProtected' | 'xmlReference'>): Promise<void> {
        this.signers[this.signers.length - 1] = {
            ...details, signedInput: await this.bytes(input), signature: await this.bytes(signature), attempts: this.attempts,
        };
    }

    async attempt(key: DCCVerificationKey, outcome: DCCKeyAttempt['outcome']): Promise<void> {
        this.attempts.push({ algorithm: key.algorithm, spkiSha256: await sha256(key.exportSubjectPublicKeyInfo()), outcome });
    }
}
